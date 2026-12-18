/**
 * Regras puras da ponte (sem chamar serviços do Google), para poderem ser testadas
 * no computador: tests/unit/fase4.test.ts carrega este arquivo.
 */

const TEXTO_LEMBRETE =
  'Olá, {responsavel}!\n\nLembramos dos atendimentos de {data}:\n\n{sessoes}\n\n' +
  'Se não puder comparecer, avise a clínica.\n\n{clinica}';

/** Já passou do horário configurado? (agora e hora = "HH:MM") */
function horaDoLembrete_(config, agora) {
  return !!config && config.lembreteAtivo === true && agora >= (config.lembreteHora || '18:00');
}

/**
 * Um lembrete por e-mail, juntando todas as sessões (inclusive de irmãos).
 * pacientes: { id: {nome, ativo, contatos} }. Só sessões AGENDADO e ativas.
 */
function agruparLembretes_(atendimentos, pacientes) {
  const porEmail = {};
  atendimentos
    .filter(function (a) { return a.ativo !== false && a.status === 'AGENDADO'; })
    .sort(function (a, b) { return a.inicio - b.inicio; })
    .forEach(function (a) {
      const p = pacientes[a.pacienteId];
      if (!p || p.ativo === false) return;
      const jaNesta = {};
      (p.contatos || []).forEach(function (c) {
        const email = String(c.email || '').trim().toLowerCase();
        if (!c.recebeLembrete || !email || jaNesta[email]) return;
        jaNesta[email] = true;
        if (!porEmail[email]) porEmail[email] = { email: email, responsavel: c.nome, sessoes: [] };
        porEmail[email].sessoes.push(a);
      });
    });
  return Object.keys(porEmail).map(function (e) { return porEmail[e]; });
}

/** Preenche o texto configurado. "hora" formata o horário (ms → "14:00"). */
function textoLembrete_(modelo, lembrete, data, clinica, hora) {
  const sessoes = lembrete.sessoes.map(function (a) {
    return '• ' + hora(a.inicio) + ' às ' + hora(a.fim) + ' – ' + a.pacienteNome + ': ' + a.servicoNome + ' com ' + a.terapeutaNome;
  }).join('\n');
  const valores = { responsavel: lembrete.responsavel, data: data, clinica: clinica, sessoes: sessoes };
  let base = String(modelo || '').trim() || TEXTO_LEMBRETE;
  if (base.indexOf('{sessoes}') < 0) base += '\n\n{sessoes}'; // o lembrete nunca sai sem os horários
  return base.replace(/\{(responsavel|data|clinica|sessoes)\}/g, function (_, k) { return valores[k] || ''; });
}

// ---------------- Orçamento em PDF ----------------

function escapar_(t) {
  return String(t === null || t === undefined ? '' : t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>');
}

function reais_(centavos) {
  const s = String(Math.abs(centavos)).padStart(3, '0');
  return (centavos < 0 ? '-' : '') + 'R$ ' + s.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + s.slice(-2);
}

/** Mesma conta de src/dominio/orcamento.ts (o teste compara as duas). Em centavos. */
function totaisOrcamento_(o) {
  const linhas = (o.itens || []).map(function (i) { return Math.round((Number(i.quantidade) || 0) * Math.round((Number(i.valor) || 0) * 100)); });
  const subtotal = linhas.reduce(function (n, x) { return n + x; }, 0);
  const desconto = Math.round((Number(o.desconto) || 0) * 100);
  return { linhas: linhas, subtotal: subtotal, desconto: desconto, total: subtotal - desconto };
}

function dataBr_(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; }

/** o: orçamento; c: config/clinica; cliente: nome; servicos: {id: nome}; emissao: AAAA-MM-DD */
function htmlOrcamento_(o, c, cliente, servicos, emissao) {
  const t = totaisOrcamento_(o);
  const cnpj = String(c.cnpj || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  const contato = [cnpj && 'CNPJ ' + cnpj, c.endereco, c.telefone, c.email].filter(Boolean).map(escapar_).join(' · ');
  const linhas = (o.itens || []).map(function (i, n) {
    const nome = [servicos[i.servico], i.descricao].filter(Boolean).map(escapar_).join(' – ');
    return '<tr><td>' + nome + '</td><td class="n">' + escapar_(String(i.quantidade).replace('.', ',')) + '</td><td class="n">' +
      reais_(Math.round(i.valor * 100)) + '</td><td class="n">' + reais_(t.linhas[n]) + '</td></tr>';
  }).join('');
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;color:#2f3a30;font-size:12px;margin:32px}h1{color:#4f6f53;font-size:22px;margin:0}' +
    'h2{color:#4f6f53;font-size:16px;margin:24px 0 8px}table{width:100%;border-collapse:collapse}' +
    'th{background:#e8f0e8;text-align:left}th,td{padding:8px;border-bottom:1px solid #b5cdb6;font-size:12px}.n{text-align:right}' +
    '.d{color:#6b7a6c}.t td{font-weight:bold;font-size:14px}</style></head><body>' +
    (c.logoUri ? '<img src="' + escapar_(c.logoUri) + '" style="max-height:70px;max-width:240px"><br>' : '') +
    '<h1>' + escapar_(c.nome || 'Clínica') + '</h1><p class="d">' + contato + '</p>' +
    '<h2>Proposta ' + escapar_(o.numero) + '</h2>' +
    '<p><b>Para:</b> ' + escapar_(cliente) + '<br><b>Emissão:</b> ' + dataBr_(emissao) + '<br><b>Válida até:</b> ' + dataBr_(o.validade) + '</p>' +
    '<table><tr><th>Serviço</th><th class="n">Qtd.</th><th class="n">Valor</th><th class="n">Total</th></tr>' + linhas +
    (t.desconto ? '<tr><td colspan="3" class="n">Subtotal</td><td class="n">' + reais_(t.subtotal) + '</td></tr>' +
      '<tr><td colspan="3" class="n">Desconto</td><td class="n">- ' + reais_(t.desconto) + '</td></tr>' : '') +
    '<tr class="t"><td colspan="3" class="n">Total</td><td class="n">' + reais_(t.total) + '</td></tr></table>' +
    (o.observacoes ? '<h2>Observações</h2><p>' + escapar_(o.observacoes) + '</p>' : '') + '</body></html>';
}

// ---------------- Pastas do Drive ----------------

/** Quem pode usar a pasta (nomes a partir da raiz). Dos funcionários, a SECRETARIA só usa Frequencia. */
function pastaPermitida_(perfil, partes) {
  if (perfil === 'ADMIN') return ['Pacientes', 'Funcionarios', 'Orcamentos', 'Backups', 'Clinica'].indexOf(partes[0]) >= 0;
  if (perfil !== 'SECRETARIA') return false;
  if (partes[0] === 'Pacientes') return true;
  return partes[0] === 'Funcionarios' && partes[1] !== '_ADMIN' && partes[2] === 'Frequencia';
}
