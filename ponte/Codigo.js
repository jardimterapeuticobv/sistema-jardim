/**
 * Ponte Google (Apps Script) — roda COMO A CONTA DA CLÍNICA.
 * Sem plano Blaze não há Cloud Functions; esta ponte faz só o que o navegador
 * não pode fazer em nome da clínica: gravar no Drive, no Agenda e mandar e-mail.
 * Também roda as tarefas agendadas (lembrete diário e backup semanal).
 *
 * Segurança: toda chamada traz o ID token do Firebase. A ponte valida o token
 * no Google e confere usuarios/{uid} no Firestore (ativo + perfil) antes de agir.
 *
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   FIREBASE_API_KEY, FIREBASE_PROJECT_ID, PASTA_RAIZ_ID (opcional), CALENDARIO_ID (opcional)
 */

const P = PropertiesService.getScriptProperties();
const FUSO = 'America/Manaus';

/**
 * Rodar uma vez, à mão, no editor do projeto DEV (Executar > configurarDev).
 * A chave da API web do Firebase é pública (vai no front-end); não é segredo.
 */
function configurarDev() {
  P.setProperties({ FIREBASE_API_KEY: 'AIzaSyBdE_jhpfUZWegm5kpudwVu3HlFKI6o5pE', FIREBASE_PROJECT_ID: 'sistema-jardim-dev' });
  instalarGatilhos();
  return 'ok';
}

// ---------------- Entrada HTTP ----------------

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const usuario = autenticar_(req.idToken);
    const acoes = { ping: ping_, upload: upload_, ler: ler_, evento: evento_, cota: cota_, backup: backupAgora_ };
    const fn = acoes[req.acao];
    if (!fn) throw new Error('Ação desconhecida.');
    return json_({ ok: true, dados: fn(usuario, req) });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, erro: String(err && err.message ? err.message : err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- Autenticação ----------------

function autenticar_(idToken) {
  if (!idToken) throw new Error('Não autenticado.');
  // 1. O Google valida o token e devolve o usuário.
  const r = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + P.getProperty('FIREBASE_API_KEY'),
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true },
  );
  if (r.getResponseCode() !== 200) throw new Error('Sessão inválida. Entre de novo.');
  const conta = JSON.parse(r.getContentText()).users[0];
  if (!conta.email || conta.emailVerified !== true) throw new Error('Acesso não liberado.');
  const email = conta.email.toLowerCase();

  // 2. Perfil no Firestore (usuarios/{e-mail}), lido com a credencial da própria clínica.
  const doc = firestoreGet_('usuarios/' + encodeURIComponent(email));
  if (!doc || !doc.fields || !doc.fields.ativo || doc.fields.ativo.booleanValue !== true)
    throw new Error('Acesso não liberado.');
  return { uid: conta.localId, email: email, perfil: doc.fields.perfil.stringValue };
}

function firestoreUrl_(caminho) {
  return 'https://firestore.googleapis.com/v1/projects/' + P.getProperty('FIREBASE_PROJECT_ID') +
    '/databases/(default)/documents/' + caminho;
}

function cabecalhos_() {
  return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': P.getProperty('FIREBASE_PROJECT_ID') };
}

function firestoreGet_(caminho) {
  const r = UrlFetchApp.fetch(firestoreUrl_(caminho), {
    headers: cabecalhos_(),
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() !== 200) throw new Error('Falha ao ler o banco (' + r.getResponseCode() + ').');
  return JSON.parse(r.getContentText());
}

// ---------------- Ações ----------------

function ping_(u) {
  return { conta: Session.getEffectiveUser().getEmail(), uid: u.uid, email: u.email, perfil: u.perfil };
}

// Pastas de topo que a equipe pode usar; as demais (Backups, Orcamentos, _ADMIN) só o ADMIN.
const PASTAS_EQUIPE = ['Pacientes', 'Funcionarios'];
const PASTAS_ADMIN = ['_ADMIN', 'Backups', 'Orcamentos'];
const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'application/pdf'];
const LIMITE_BYTES = 10 * 1024 * 1024;

function exigirPasta_(u, partes) {
  const restrita = partes.some(function (p) { return PASTAS_ADMIN.indexOf(p) >= 0; });
  if (restrita && u.perfil !== 'ADMIN') throw new Error('Somente a administração pode usar esta pasta.');
  if (!restrita && PASTAS_EQUIPE.indexOf(partes[0]) < 0) throw new Error('Pasta não permitida.');
}

/** Cria (sob demanda) a pasta pelo caminho e grava o arquivo. Retorna fileId e dono. */
function upload_(u, req) {
  const partes = String(req.caminho || '').split('/').filter(String);
  exigirPasta_(u, partes);
  if (TIPOS_ACEITOS.indexOf(req.mime) < 0) throw new Error('Tipo de arquivo não aceito (use PDF, JPG ou PNG).');
  const bytes = Utilities.base64Decode(req.base64);
  if (bytes.length > LIMITE_BYTES) throw new Error('Arquivo maior que 10 MB.');
  const pasta = pastaPorCaminho_(partes.join('/'));
  const f = pasta.createFile(Utilities.newBlob(bytes, req.mime, String(req.nome || 'arquivo').slice(0, 120)));
  return { fileId: f.getId(), nome: f.getName(), mime: req.mime, dono: f.getOwner().getEmail() };
}

/** Devolve o conteúdo (base64) de um arquivo do sistema, respeitando as pastas restritas. */
function ler_(u, req) {
  const f = DriveApp.getFileById(req.fileId);
  const caminho = caminhoDoArquivo_(f);
  if (!caminho) throw new Error('Arquivo fora da pasta do sistema.');
  if (u.perfil !== 'ADMIN' && caminho.some(function (p) { return PASTAS_ADMIN.indexOf(p) >= 0; }))
    throw new Error('Somente a administração pode abrir este arquivo.');
  if (f.getSize() > LIMITE_BYTES) throw new Error('Arquivo grande demais para abrir aqui.');
  const blob = f.getBlob();
  return { nome: f.getName(), mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

/** Nomes das pastas da raiz do sistema até o arquivo; null se o arquivo não estiver dentro dela. */
function caminhoDoArquivo_(f) {
  const raiz = pastaRaiz_().getId();
  const nomes = [];
  let pais = f.getParents();
  for (let i = 0; i < 10 && pais.hasNext(); i++) {
    const p = pais.next();
    if (p.getId() === raiz) return nomes;
    nomes.unshift(p.getName());
    pais = p.getParents();
  }
  return null;
}

function pastaRaiz_() {
  const id = P.getProperty('PASTA_RAIZ_ID');
  if (id) return DriveApp.getFolderById(id);
  const nova = DriveApp.createFolder('Jardim Terapêutico – Sistema (dev)');
  P.setProperty('PASTA_RAIZ_ID', nova.getId());
  return nova;
}

/**
 * Acha (ou cria) as pastas do caminho. Pastas de registro terminam em " - {id curto}"
 * ("Ana Souza - ab12cd"): se o nome da pessoa mudou, a pasta é achada pelo id e renomeada.
 */
function pastaPorCaminho_(caminho) {
  return caminho.split('/').filter(String).reduce(function (pai, nome) {
    const it = pai.getFoldersByName(nome);
    if (it.hasNext()) return it.next();
    const m = /^(.*) - ([A-Za-z0-9]{6})$/.exec(nome);
    if (m) {
      const todas = pai.getFolders();
      while (todas.hasNext()) {
        const p = todas.next();
        if (/ - ([A-Za-z0-9]{6})$/.exec(p.getName()) && p.getName().slice(-6) === m[2]) {
          p.setName(nome);
          return p;
        }
      }
    }
    return pai.createFolder(nome);
  }, pastaRaiz_());
}

/** Evento recorrente (RRULE) no calendário dedicado, com convite ao terapeuta. */
function evento_(u, req) {
  const ev = Calendar.Events.insert({
    summary: req.titulo,
    location: req.local,
    description: 'Agendado pelo sistema da clínica.',
    start: { dateTime: req.inicio, timeZone: FUSO },
    end: { dateTime: req.fim, timeZone: FUSO },
    recurrence: req.rrule ? ['RRULE:' + req.rrule] : undefined,
    attendees: (req.convidados || []).map(function (e) { return { email: e }; }),
  }, calendarioId_(), { sendUpdates: 'all' });
  return { eventId: ev.id, link: ev.htmlLink };
}

function calendarioId_() {
  let id = P.getProperty('CALENDARIO_ID');
  if (!id) {
    id = CalendarApp.createCalendar('Jardim Terapêutico – Atendimentos (dev)', { timeZone: FUSO }).getId();
    P.setProperty('CALENDARIO_ID', id);
  }
  return id;
}

function cota_() {
  return { emailsRestantesHoje: MailApp.getRemainingDailyQuota() };
}

// ---------------- Tarefas agendadas ----------------

/** Lembrete diário (gatilho por horário). No spike só registra a cota e manda 1 e-mail à própria clínica. */
function lembreteDiario() {
  const restante = MailApp.getRemainingDailyQuota();
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[spike] Lembrete diário', 'Cota restante: ' + restante);
  console.log('lembrete ok, cota restante ' + restante);
}

/** Backup semanal: exporta coleções em JSON para Backups/ e guarda só as 8 últimas cópias. */
function backupSemanal() {
  const colecoes = ['usuarios', 'config', 'especialidades', 'servicos', 'espacos', 'funcionarios', 'pacientes', 'atendimentos'];
  const dump = {};
  colecoes.forEach(function (c) { dump[c] = listarTudo_(c); });
  // Fichas privadas dos funcionários (subcoleção).
  dump['funcionarios/privado'] = [];
  dump.funcionarios.forEach(function (f) {
    const id = f.name.split('/').pop();
    listarTudo_('funcionarios/' + id + '/privado').forEach(function (d) { dump['funcionarios/privado'].push(d); });
  });
  const pasta = pastaPorCaminho_('Backups');
  const nome = 'backup-' + Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd-HHmmss') + '.json';
  pasta.createFile(nome, JSON.stringify(dump), 'application/json');

  const arquivos = [];
  const it = pasta.getFiles();
  while (it.hasNext()) arquivos.push(it.next());
  arquivos.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  arquivos.slice(8).forEach(function (f) { f.setTrashed(true); });
  const r = { arquivo: nome, mantidas: Math.min(arquivos.length, 8), paraLixeira: Math.max(arquivos.length - 8, 0) };
  console.log(JSON.stringify(r));
  return r;
}

/** Backup sob demanda (botão do ADMIN). */
function backupAgora_(u) {
  if (u.perfil !== 'ADMIN') throw new Error('Somente ADMIN.');
  return backupSemanal();
}

function listarTudo_(colecao) {
  const docs = [];
  let token = '';
  do {
    const r = UrlFetchApp.fetch(firestoreUrl_(colecao) + '?pageSize=300' + (token ? '&pageToken=' + token : ''), {
      headers: cabecalhos_(),
    });
    const j = JSON.parse(r.getContentText());
    (j.documents || []).forEach(function (d) { docs.push(d); });
    token = j.nextPageToken || '';
  } while (token);
  return docs;
}

/** Rodar uma vez, à mão, para criar os gatilhos. */
function instalarGatilhos() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('lembreteDiario').timeBased().atHour(18).everyDays(1).inTimezone(FUSO).create();
  ScriptApp.newTrigger('backupSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).inTimezone(FUSO).create();
}
