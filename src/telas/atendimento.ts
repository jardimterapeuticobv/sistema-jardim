// Detalhe de um atendimento: status, remarcar, alterar (com escopo na série), cancelar,
// desfazer e situação no Google Agenda.
import { ouvirAtendimento } from '../dados/atendimentos';
import { enviarSincronizacao } from '../dados/ponte';
import { editarSerie, mudarStatus } from '../agenda/operacoes';
import { ConflitoAgenda } from '../agenda/transacao';
import { dataCurta, nomeDoDia, rotuloStatus, type Atendimento, type Status } from '../dominio/agenda';
import { dataManaus, horaManaus, isoManaus } from '../dominio/horario';
import { h } from '../ui/dom';
import { aviso, caixaErro, mensagemDeErro } from '../ui/erros';
import type { App } from '../ui/shell';
import { formAgendamento } from './agendamento';

/** Botões de status (também usados no quadro do Início). */
export function botoesStatus(app: App, a: Atendimento): HTMLElement {
  const executar = (status: Status, pergunta?: string) => async (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (pergunta && !confirm(pergunta)) return;
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try { await mudarStatus(app.ctx, a, status); aviso(`${a.pacienteNome}: ${rotuloStatus(status).toLowerCase()}.`); }
    catch (e) { aviso(e instanceof ConflitoAgenda ? e.problemas.join(' ') : mensagemDeErro(e)); b.disabled = false; }
  };
  const botao = (texto: string, status: Status, classe = 'botao secundario', pergunta?: string) =>
    h('button', { class: classe, type: 'button', text: texto, on: { click: executar(status, pergunta) } });
  if (a.ativo === false) return h('span', { class: 'discreto', text: 'Removido da agenda.' });
  if (a.status === 'AGENDADO') return h('div', { class: 'acoes' },
    botao('Presente', 'PRESENTE', 'botao'), botao('Falta', 'FALTA'), botao('Falta justificada', 'FALTA_JUSTIFICADA'));
  if (a.status === 'REMARCADO') return h('span', { class: 'discreto', text: 'Remarcado (veja o novo horário na agenda).' });
  return h('div', { class: 'acoes' }, botao('Desfazer', 'AGENDADO', 'botao-link'));
}

export function telaAtendimento(area: HTMLElement, app: App, id: string): () => void {
  app.titulo('Atendimento');
  area.replaceChildren(h('p', { class: 'discreto', text: 'Carregando…' }));
  let editando = false;

  const parar = ouvirAtendimento(app.ctx.db, id, (a) => {
    if (editando) return;
    if (!a) { area.replaceChildren(h('p', { text: 'Atendimento não encontrado.' }), h('a', { href: '#/agenda', text: 'Voltar à agenda' })); return; }
    desenhar(a);
  }, (e) => area.replaceChildren(caixaErro(e, () => app.ir(`agenda/a-${id}`))));

  function editar(f: () => void) { editando = true; f(); }

  function desenhar(a: Atendimento) {
    app.titulo(`${a.servicoNome} – ${a.pacienteNome}`);
    const data = isoManaus(a.inicio);
    const linha = (rotulo: string, valor: string) => h('p', {}, h('span', { class: 'discreto', text: `${rotulo}: ` }), valor);
    const podeMexer = a.ativo !== false && a.status === 'AGENDADO';

    const sync = a.sincronizacao === 'OK' ? 'Sincronizado'
      : a.sincronizacao === 'ERRO' ? `Erro${(a as { erroSincronizacao?: string }).erroSincronizacao ? `: ${(a as { erroSincronizacao?: string }).erroSincronizacao}` : ''}`
        : 'Pendente (vai sozinho em até 30 min)';
    const botaoSync = h('button', { class: 'botao-link', type: 'button', text: 'Sincronizar de novo', on: { click: async (ev) => {
      const b = ev.currentTarget as HTMLButtonElement;
      b.disabled = true; b.textContent = 'Sincronizando…';
      try { await enviarSincronizacao(a.serieId ? { serieId: a.serieId } : { atendimentoId: a.id }); aviso('Google Agenda atualizado.'); }
      catch (e) { aviso(mensagemDeErro(e)); }
      finally { b.disabled = false; b.textContent = 'Sincronizar de novo'; }
    } } });

    const cancelar = async (serie: boolean) => {
      if (serie) {
        if (!confirm(`Cancelar todas as sessões de ${dataCurta(data)} em diante desta série?`)) return;
        try {
          const r = await editarSerie(app.ctx, a.serieId!, 'PROXIMOS', data, null, new Set());
          aviso(r.falhas.length ? `Alguns não foram cancelados: ${r.falhas.map((f) => dataCurta(f.data)).join(', ')}` : 'Série encerrada.');
          app.ir('agenda');
        } catch (e) { aviso(mensagemDeErro(e)); }
        return;
      }
      if (!confirm('Cancelar este atendimento? O horário fica livre.')) return;
      try { await mudarStatus(app.ctx, a, 'CANCELADO'); aviso('Cancelado.'); } catch (e) { aviso(mensagemDeErro(e)); }
    };

    area.replaceChildren(h('div', { class: 'detalhe' },
      h('div', { class: 'cartao' },
        linha('Quando', `${nomeDoDia(data)}, ${dataManaus(a.inicio)} · ${horaManaus(a.inicio)}–${horaManaus(a.fim)}`),
        linha('Paciente', a.pacienteNome),
        linha('Serviço', a.servicoNome),
        linha('Terapeuta', a.terapeutaNome),
        linha('Espaço', a.espacoNome),
        linha('Status', rotuloStatus(a.status) + (a.ativo === false ? ' (removido)' : '')),
        a.serieId ? linha('Série', 'Repete; alterações podem valer só para este ou para os próximos.') : null,
        a.forcado ? linha('Fora da disponibilidade', a.forcado.justificativa) : null,
        a.remarcadoDe ? h('p', {}, h('a', { href: `#/agenda/a-${a.remarcadoDe}`, text: 'Ver horário original' })) : null,
        h('p', { class: 'pequeno' }, h('span', { class: 'discreto', text: 'Google Agenda: ' }), sync, ' ', botaoSync),
      ),
      h('h2', { text: 'Presença' }),
      botoesStatus(app, a),
      podeMexer ? h('h2', { text: 'Mudar' }) : null,
      podeMexer ? h('div', { class: 'acoes' },
        h('button', { class: 'botao secundario', type: 'button', text: 'Remarcar',
          on: { click: () => editar(() => formAgendamento(area, app, { tipo: 'remarcar', a })) } }),
        h('button', { class: 'botao secundario', type: 'button', text: a.serieId ? 'Alterar só este' : 'Alterar',
          on: { click: () => editar(() => formAgendamento(area, app, { tipo: 'editar', a })) } }),
        a.serieId ? h('button', { class: 'botao secundario', type: 'button', text: 'Alterar este e os próximos',
          on: { click: () => editar(() => formAgendamento(area, app, { tipo: 'serie', a, escopo: 'PROXIMOS' })) } }) : null,
        a.serieId ? h('button', { class: 'botao secundario', type: 'button', text: 'Alterar toda a série',
          on: { click: () => editar(() => formAgendamento(area, app, { tipo: 'serie', a, escopo: 'TODA' })) } }) : null,
        h('button', { class: 'botao perigo', type: 'button', text: 'Cancelar este', on: { click: () => cancelar(false) } }),
        a.serieId ? h('button', { class: 'botao perigo', type: 'button', text: 'Encerrar série daqui em diante',
          on: { click: () => cancelar(true) } }) : null,
      ) : null,
      h('p', {}, h('a', { href: `#/resumo/${a.pacienteId}`, text: `Resumo semanal de ${a.pacienteNome}` })),
      h('p', {}, h('a', { href: '#/agenda', text: '← Agenda' })),
    ));
  }

  return parar;
}
