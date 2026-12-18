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
    const acoes = {
      ping: ping_, upload: upload_, ler: ler_, evento: evento_, cota: cota_, backup: backupAgora_,
      sincronizar: sincronizar_, pendentes: pendentesAgora_, gatilhos: gatilhosAgora_,
      previaLembretes: previaLembretes_, orcamentoPdf: orcamentoPdf_,
    };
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

const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'application/pdf'];
const LIMITE_BYTES = 10 * 1024 * 1024;

function exigirPasta_(u, partes) {
  if (!pastaPermitida_(u.perfil, partes)) throw new Error('Seu perfil não pode usar esta pasta.');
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
  if (!pastaPermitida_(u.perfil, caminho))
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

// ---------------- Espelho no Google Agenda ----------------
// O Firestore é a fonte da verdade; o Agenda só espelha.
//  - Série: 1 evento recorrente (RRULE). Ocorrência cancelada/remarcada/pulada vira instância
//    cancelada; ocorrência movida ("só este") vira instância com outro horário.
//  - Atendimento único: 1 evento simples.
// Ao terminar, grava sincronizacao = OK (ou ERRO, com a mensagem) no próprio registro.

const OCUPA = ['AGENDADO', 'PRESENTE'];
const MOSTRA = ['AGENDADO', 'PRESENTE', 'FALTA', 'FALTA_JUSTIFICADA']; // aconteceu ou vai acontecer

function sincronizar_(u, req) {
  if (req.serieId) return sincronizarSerie_(String(req.serieId));
  if (req.atendimentoId) return sincronizarAtendimento_(String(req.atendimentoId));
  throw new Error('Nada para sincronizar.');
}

/** Atendimento único (ou repassa para a série). */
function sincronizarAtendimento_(id) {
  const d = firestoreGet_('atendimentos/' + id);
  if (!d) throw new Error('Atendimento não encontrado.');
  const a = deFirestore_(d.fields);
  if (a.serieId) return sincronizarSerie_(a.serieId);
  try {
    const ativo = a.ativo !== false && MOSTRA.indexOf(a.status) >= 0;
    let eventoId = a.eventoId || null;
    if (!ativo) {
      if (eventoId) removerEvento_(eventoId);
      eventoId = null;
    } else {
      const corpo = corpoEvento_(a, new Date(a.inicio), new Date(a.fim), null);
      eventoId = gravarEvento_(eventoId, corpo);
    }
    marcar_([{ caminho: 'atendimentos/' + id, eventoId: eventoId }], 'OK', '');
    return { eventoId: eventoId };
  } catch (err) {
    marcar_([{ caminho: 'atendimentos/' + id }], 'ERRO', String(err.message || err));
    throw err;
  }
}

function sincronizarSerie_(id) {
  const d = firestoreGet_('series/' + id);
  if (!d) throw new Error('Série não encontrada.');
  const s = deFirestore_(d.fields);
  const lista = consultar_('atendimentos', 'serieId', id).map(function (x) {
    const a = deFirestore_(x.fields);
    a._caminho = 'atendimentos/' + x.name.split('/').pop();
    return a;
  });
  const alvos = [{ caminho: 'series/' + id }].concat(lista.map(function (a) { return { caminho: a._caminho }; }));
  try {
    let eventoId = s.eventoId || null;
    if (s.ativo === false) {
      if (eventoId) removerEvento_(eventoId);
      eventoId = null;
    } else {
      const inicio = instante_(s.dataInicio, s.horaInicio);
      const fim = instante_(s.dataInicio, s.horaFim);
      const rrule = 'RRULE:FREQ=WEEKLY;INTERVAL=' + (s.tipo === 'QUINZENAL' ? 2 : 1) +
        ';UNTIL=' + Utilities.formatDate(new Date(instante_(s.dataFim, '23:59').getTime() + 59000), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
      eventoId = gravarEvento_(eventoId, corpoEvento_(s, inicio, fim, [rrule]));
      ajustarInstancias_(eventoId, lista);
    }
    alvos[0].eventoId = eventoId;
    marcar_(alvos, 'OK', '');
    return { eventoId: eventoId, ocorrencias: lista.length };
  } catch (err) {
    marcar_(alvos, 'ERRO', String(err.message || err));
    throw err;
  }
}

/** Cancela, restaura ou move cada instância conforme o atendimento correspondente. */
function ajustarInstancias_(eventoId, lista) {
  const porOrigem = {};
  lista.forEach(function (a) { if (a.inicioSerie) porOrigem[a.inicioSerie] = a; });
  let token = null;
  do {
    const r = Calendar.Events.instances(calendarioId_(), eventoId, { showDeleted: true, maxResults: 250, pageToken: token });
    (r.items || []).forEach(function (inst) {
      const origem = new Date(inst.originalStartTime.dateTime).getTime();
      const a = porOrigem[origem];
      const deveMostrar = !!a && a.ativo !== false && MOSTRA.indexOf(a.status) >= 0;
      if (!deveMostrar) {
        if (inst.status !== 'cancelled') Calendar.Events.patch({ status: 'cancelled' }, calendarioId_(), inst.id, { sendUpdates: 'all' });
        return;
      }
      const ini = new Date(a.inicio).getTime(), fim = new Date(a.fim).getTime();
      const mudou = inst.status === 'cancelled'
        || new Date(inst.start.dateTime).getTime() !== ini || new Date(inst.end.dateTime).getTime() !== fim
        || (inst.location || '') !== (a.espacoNome || '');
      if (mudou) {
        const corpo = corpoEvento_(a, new Date(ini), new Date(fim), null);
        corpo.status = 'confirmed';
        Calendar.Events.patch(corpo, calendarioId_(), inst.id, { sendUpdates: 'all' });
      }
    });
    token = r.nextPageToken;
  } while (token);
}

/** Título "Serviço – Paciente", local = espaço, convite ao terapeuta (e responsáveis, se pedido). */
function corpoEvento_(a, inicio, fim, recorrencia) {
  const convidados = [];
  const ficha = firestoreGet_('funcionarios/' + a.terapeutaId + '/privado/ficha');
  const emailTerapeuta = ficha && ficha.fields && ficha.fields.email && ficha.fields.email.stringValue;
  if (emailTerapeuta) convidados.push(emailTerapeuta);
  if (a.convidarResponsaveis) {
    const p = firestoreGet_('pacientes/' + a.pacienteId);
    const contatos = p ? (deFirestore_(p.fields).contatos || []) : [];
    contatos.forEach(function (c) { if (c.responsavel && c.email && convidados.indexOf(c.email) < 0) convidados.push(c.email); });
  }
  const corpo = {
    summary: a.servicoNome + ' – ' + a.pacienteNome,
    location: a.espacoNome || '',
    description: 'Terapeuta: ' + a.terapeutaNome + '\nAgendado pelo sistema da clínica.',
    start: { dateTime: inicio.toISOString(), timeZone: FUSO },
    end: { dateTime: fim.toISOString(), timeZone: FUSO },
    attendees: convidados.map(function (e) { return { email: e }; }),
    guestsCanModify: false,
    guestsCanInviteOthers: false,
  };
  if (recorrencia) corpo.recurrence = recorrencia;
  return corpo;
}

/** Atualiza o evento (se ainda existir) ou cria outro. Devolve o id. */
function gravarEvento_(eventoId, corpo) {
  if (eventoId) {
    try {
      const atual = Calendar.Events.get(calendarioId_(), eventoId);
      if (atual.status !== 'cancelled') {
        Calendar.Events.patch(corpo, calendarioId_(), eventoId, { sendUpdates: 'all' });
        return eventoId;
      }
    } catch (e) { /* apagado à mão no Agenda: cria de novo */ }
  }
  return Calendar.Events.insert(corpo, calendarioId_(), { sendUpdates: 'all' }).id;
}

function removerEvento_(eventoId) {
  try { Calendar.Events.remove(calendarioId_(), eventoId, { sendUpdates: 'all' }); } catch (e) { /* já não existe */ }
}

/** "2027-03-10" + "14:00" no fuso de Manaus → Date. */
function instante_(data, hora) {
  return new Date(data + 'T' + hora + ':00-04:00');
}

/** Pendentes: chamado pelo gatilho a cada 30 min e pelo botão "sincronizar pendentes". */
function sincronizarPendentes() {
  const feitas = {};
  let ok = 0, erro = 0;
  ['series', 'atendimentos'].forEach(function (col) {
    ['PENDENTE', 'ERRO'].forEach(function (st) {
      consultar_(col, 'sincronizacao', st).slice(0, 40).forEach(function (d) {
        const id = d.name.split('/').pop();
        const f = deFirestore_(d.fields);
        const chave = col === 'series' ? 's:' + id : (f.serieId ? 's:' + f.serieId : 'a:' + id);
        if (feitas[chave]) return;
        feitas[chave] = true;
        try {
          if (chave.indexOf('s:') === 0) sincronizarSerie_(chave.slice(2)); else sincronizarAtendimento_(id);
          ok++;
        } catch (e) { erro++; console.error(chave, e); }
      });
    });
  });
  console.log('pendentes: ' + ok + ' ok, ' + erro + ' com erro');
  return { ok: ok, erro: erro };
}

function pendentesAgora_() { return sincronizarPendentes(); }

function gatilhosAgora_(u) {
  if (u.perfil !== 'ADMIN') throw new Error('Somente ADMIN.');
  instalarGatilhos();
  return ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
}

// ---------------- Firestore REST (credencial da clínica) ----------------

/** Documentos de uma coleção com campo == valor (texto). */
function consultar_(colecao, campo, valor) {
  return consultarFiltro_(colecao, { fieldFilter: { field: { fieldPath: campo }, op: 'EQUAL', value: { stringValue: valor } } });
}

function consultarFiltro_(colecao, filtro) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + P.getProperty('FIREBASE_PROJECT_ID') +
    '/databases/(default)/documents:runQuery';
  const r = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', headers: cabecalhos_(), muteHttpExceptions: true,
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: colecao }],
      where: filtro,
    } }),
  });
  if (r.getResponseCode() !== 200) throw new Error('Falha ao consultar o banco (' + r.getResponseCode() + ').');
  return JSON.parse(r.getContentText()).filter(function (x) { return x.document; }).map(function (x) { return x.document; });
}

/** Grava o resultado da sincronização (só estes campos) em vários documentos de uma vez. */
function marcar_(alvos, status, erro) {
  const base = 'projects/' + P.getProperty('FIREBASE_PROJECT_ID') + '/databases/(default)/documents/';
  const writes = alvos.map(function (a) {
    const fields = {
      sincronizacao: { stringValue: status },
      erroSincronizacao: { stringValue: erro.slice(0, 300) },
      sincronizadoEm: { timestampValue: new Date().toISOString() },
    };
    const mask = ['sincronizacao', 'erroSincronizacao', 'sincronizadoEm'];
    if (a.hasOwnProperty('eventoId')) {
      fields.eventoId = a.eventoId ? { stringValue: a.eventoId } : { nullValue: null };
      mask.push('eventoId');
    }
    return { update: { name: base + a.caminho, fields: fields }, updateMask: { fieldPaths: mask }, currentDocument: { exists: true } };
  });
  for (let i = 0; i < writes.length; i += 400) {
    const r = UrlFetchApp.fetch(firestoreUrl_('').replace(/\/$/, '') + ':commit', {
      method: 'post', contentType: 'application/json', headers: cabecalhos_(), muteHttpExceptions: true,
      payload: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (r.getResponseCode() !== 200) console.error('marcar_: ' + r.getContentText());
  }
}

/** Documento como objeto comum; null se não existir. */
function lerDoc_(caminho) {
  const d = firestoreGet_(caminho);
  return d ? deFirestore_(d.fields) : null;
}

/** Objeto comum → campos do Firestore REST (texto, número inteiro, booleano, data e listas de texto). */
function paraFirestore_(o) {
  const conv = function (v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(conv) } };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return { integerValue: String(v) };
    return { stringValue: String(v) };
  };
  const f = {};
  Object.keys(o).forEach(function (k) { f[k] = conv(o[k]); });
  return { fields: f };
}

/** Cria o documento; devolve false se já existia (garantia contra lembrete duplicado). */
function criarDoc_(colecao, id, dados) {
  const r = UrlFetchApp.fetch(firestoreUrl_(colecao) + '?documentId=' + encodeURIComponent(id), {
    method: 'post', contentType: 'application/json', headers: cabecalhos_(), muteHttpExceptions: true,
    payload: JSON.stringify(paraFirestore_(dados)),
  });
  if (r.getResponseCode() === 409) return false;
  if (r.getResponseCode() !== 200) throw new Error('Falha ao gravar no banco (' + r.getResponseCode() + ').');
  return true;
}

/** Grava só os campos informados (cria o documento se não existir). */
function gravarDoc_(caminho, dados) {
  const mascara = Object.keys(dados).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
  const r = UrlFetchApp.fetch(firestoreUrl_(caminho) + '?' + mascara, {
    method: 'patch', contentType: 'application/json', headers: cabecalhos_(), muteHttpExceptions: true,
    payload: JSON.stringify(paraFirestore_(dados)),
  });
  if (r.getResponseCode() !== 200) throw new Error('Falha ao gravar no banco (' + r.getResponseCode() + ').');
}

/** Converte campos do Firestore REST em objeto comum. */
function deFirestore_(fields) {
  const o = {};
  Object.keys(fields || {}).forEach(function (k) { o[k] = valor_(fields[k]); });
  return o;
}
function valor_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return deFirestore_(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor_);
  return null;
}

// ---------------- Tarefas agendadas ----------------

/** Monta os lembretes de amanhã (sem enviar). */
function prepararLembretes_() {
  const config = lerDoc_('config/clinica') || {};
  const amanha = Utilities.formatDate(new Date(Date.now() + 86400000), FUSO, 'yyyy-MM-dd');
  const inicio = instante_(amanha, '00:00').getTime();
  const limite = function (op, ms) { return { fieldFilter: { field: { fieldPath: 'inicio' }, op: op, value: { integerValue: String(ms) } } }; };
  const atendimentos = consultarFiltro_('atendimentos', { compositeFilter: { op: 'AND', filters: [
    limite('GREATER_THAN_OR_EQUAL', inicio), limite('LESS_THAN', inicio + 86400000)] } })
    .map(function (d) { return deFirestore_(d.fields); });
  const pacientes = {};
  atendimentos.forEach(function (a) {
    if (!pacientes[a.pacienteId]) pacientes[a.pacienteId] = lerDoc_('pacientes/' + a.pacienteId) || { ativo: false };
  });
  const hora = function (ms) { return Utilities.formatDate(new Date(ms), FUSO, 'HH:mm'); };
  const lembretes = agruparLembretes_(atendimentos, pacientes);
  lembretes.forEach(function (l) { l.texto = textoLembrete_(config.lembreteTexto, l, dataBr_(amanha), config.nome || 'Clínica', hora); });
  return { config: config, amanha: amanha, lembretes: lembretes };
}

/** O que sairia para amanhã, sem enviar (tela Lembretes). */
function previaLembretes_(u) {
  if (u.perfil !== 'ADMIN') throw new Error('Somente ADMIN.');
  const p = prepararLembretes_();
  return {
    data: p.amanha, ativo: p.config.lembreteAtivo === true, hora: p.config.lembreteHora || '18:00', cota: MailApp.getRemainingDailyQuota(),
    lembretes: p.lembretes.map(function (l) { return { email: l.email, responsavel: l.responsavel, texto: l.texto }; }),
  };
}

/**
 * Lembretes de amanhã (gatilho a cada 15 min). Só envia depois do horário configurado.
 * Nunca duplica: antes de cada e-mail cria lembretes/{data}_{e-mail embaralhado}; se já existe, pula.
 * Se parar no meio, o registro fica "ENVIANDO" e não é repetido (aparece como falha).
 * Sem cota: não registra aquele e-mail, tenta de novo até o fim do dia e avisa o ADMIN.
 */
function lembreteDiario() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(1000)) return null;
  try {
    const agora = Utilities.formatDate(new Date(), FUSO, 'HH:mm');
    if (!horaDoLembrete_(lerDoc_('config/clinica'), agora)) return null;
    const amanha = Utilities.formatDate(new Date(Date.now() + 86400000), FUSO, 'yyyy-MM-dd');
    const anterior = lerDoc_('lembretes/resumo_' + amanha);
    if (anterior && anterior.concluido) return null;
    return enviarLembretes_(prepararLembretes_(), !!anterior);
  } finally {
    trava.releaseLock();
  }
}

function enviarLembretes_(p, jaAvisou) {
  const clinica = p.config.nome || 'Clínica';
  let enviados = 0, falhas = 0;
  const semCota = [];
  p.lembretes.forEach(function (l) {
    const id = p.amanha + '_' + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, l.email)
      .slice(0, 12).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
    const antes = lerDoc_('lembretes/' + id);
    if (antes) { if (antes.status === 'ENVIADO') enviados++; else falhas++; return; }
    if (MailApp.getRemainingDailyQuota() <= 1) { semCota.push(l.responsavel); return; } // o último fica para avisar o ADMIN
    if (!criarDoc_('lembretes', id, { tipo: 'EMAIL', data: p.amanha, email: l.email, responsavel: l.responsavel, status: 'ENVIANDO', em: new Date() })) return;
    let status = 'ENVIADO', erro = '';
    try {
      const opcoes = { to: l.email, subject: 'Lembrete: atendimentos de ' + dataBr_(p.amanha) + ' – ' + clinica, body: l.texto, name: clinica };
      if (p.config.email) opcoes.replyTo = p.config.email;
      MailApp.sendEmail(opcoes);
      enviados++;
    } catch (e) {
      status = 'ERRO'; erro = String(e.message || e).slice(0, 200); falhas++;
    }
    gravarDoc_('lembretes/' + id, { status: status, erro: erro });
  });
  const resumo = { tipo: 'RESUMO', data: p.amanha, enviados: enviados, falhas: falhas, semCota: semCota, concluido: semCota.length === 0, em: new Date() };
  gravarDoc_('lembretes/resumo_' + p.amanha, resumo);
  if (semCota.length && !jaAvisou && MailApp.getRemainingDailyQuota() > 0) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Lembretes: a cota de e-mails acabou',
      'Ficaram sem lembrete para ' + dataBr_(p.amanha) + ':\n\n' + semCota.join('\n') + '\n\nO sistema tenta de novo até o fim do dia.');
  }
  console.log(JSON.stringify(resumo));
  return resumo;
}

/** PDF do orçamento (já salvo no banco), gravado em Orcamentos/. */
function orcamentoPdf_(u, req) {
  if (u.perfil !== 'ADMIN') throw new Error('Somente ADMIN.');
  const id = String(req.id || '');
  if (!/^ORC-\d{4}-\d{3,}$/.test(id)) throw new Error('Orçamento inválido.');
  const o = lerDoc_('orcamentos/' + id);
  if (!o) throw new Error('Orçamento não encontrado.');
  const c = lerDoc_('config/clinica') || {};
  if (c.logo && c.logo.fileId) {
    const b = DriveApp.getFileById(c.logo.fileId).getBlob();
    c.logoUri = 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
  }
  const paciente = o.paciente ? lerDoc_('pacientes/' + o.paciente) : null;
  const servicos = {};
  (o.itens || []).forEach(function (i) {
    if (i.servico && !servicos[i.servico]) servicos[i.servico] = (lerDoc_('servicos/' + i.servico) || {}).nome || '';
  });
  const hoje = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  const html = htmlOrcamento_(o, c, paciente ? paciente.nome : o.interessado, servicos, hoje);
  const pdf = Utilities.newBlob(html, 'text/html', id + '.html').getAs('application/pdf').setName(id + '.pdf');
  const f = pastaPorCaminho_('Orcamentos').createFile(pdf);
  return { fileId: f.getId(), nome: f.getName(), mime: 'application/pdf' };
}

/** Backup semanal: exporta coleções em JSON para Backups/ e guarda só as 8 últimas cópias. */
function backupSemanal() {
  const colecoes = ['usuarios', 'config', 'especialidades', 'servicos', 'espacos', 'funcionarios', 'pacientes', 'atendimentos', 'series',
    'frequencias', 'orcamentos', 'lembretes'];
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
  // A cada 15 min: a função só envia depois do horário configurado e uma vez por dia.
  ScriptApp.newTrigger('lembreteDiario').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('backupSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).inTimezone(FUSO).create();
  ScriptApp.newTrigger('sincronizarPendentes').timeBased().everyMinutes(30).create();
}
