// Formulário de agendamento: paciente → serviço → terapeuta (só quem atende o serviço) → espaço
// → data/hora/recorrência. Mostra na hora se o horário está livre e sugere horários.
// O mesmo formulário serve para remarcar e para editar (só este / este e os próximos / toda a série).
import { lerPeriodo } from '../dados/atendimentos';
import { salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { ConflitoAgenda } from '../agenda/transacao';
import {
  afetados, agendar, editarSerie, editarUm, lerSerie, preValidar, remarcar, type Base, type Escopo, type ProblemaData, type Resultado,
} from '../agenda/operacoes';
import {
  conflitos, dataCurta, instante, ocorrencias, problemaSerie, RECORRENCIAS, situacaoTerapeuta, somarDias, somarMeses, sugerirHorarios,
  type Atendimento, type Bloqueio, type Recorrencia, type Recursos,
} from '../dominio/agenda';
import type { Bloco } from '../dominio/cadastros';
import { terapeutasDoServico } from '../dominio/cadastros';
import { horaManaus, isoManaus, minutosDe, PASSO_MIN } from '../dominio/horario';
import { schemaPaciente } from '../schemas/paciente';
import { h } from '../ui/dom';
import { aviso, mensagemDeErro } from '../ui/erros';
import type { App, Tela } from '../ui/shell';

export type Modo =
  | { tipo: 'novo' }
  | { tipo: 'remarcar'; a: Atendimento }
  | { tipo: 'editar'; a: Atendimento }
  | { tipo: 'serie'; a: Atendimento; escopo: Exclude<Escopo, 'UM'> };

interface Rascunho { data?: string; terapeutaId?: string; espacoId?: string; pacienteId?: string }
let rascunho: Rascunho = {};
/** Pré-preenche o próximo "novo agendamento" (data e terapeuta/espaço vindos da agenda). */
export const definirRascunho = (r: Rascunho) => { rascunho = r; };

const nome = (r: store.Registro) => String(r.nome ?? '');
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export const telaAgendamento: Tela = (area, app) => formAgendamento(area, app, { tipo: 'novo' });

export function formAgendamento(area: HTMLElement, app: App, modo: Modo): void {
  const a = modo.tipo === 'novo' ? null : modo.a;
  const admin = app.usuario.perfil === 'ADMIN';
  app.titulo({ novo: 'Novo agendamento', remarcar: 'Remarcar', editar: 'Alterar este atendimento',
    serie: modo.tipo === 'serie' && modo.escopo === 'TODA' ? 'Alterar toda a série' : 'Alterar este e os próximos' }[modo.tipo]);
  const r0 = modo.tipo === 'novo' ? rascunho : {};
  rascunho = {};

  // ---------- Campos ----------
  const campo = (rotulo: string, controle: HTMLElement, ajuda?: HTMLElement | null) =>
    h('label', { class: 'campo' }, h('span', { class: 'rotulo', text: rotulo }), controle, ajuda ?? null);
  const sel = () => h('select', {});
  const paciente = sel(), servico = sel(), terapeuta = sel(), espaco = sel(), recorrencia = sel();
  const data = h('input', { type: 'date' });
  const horaIni = h('input', { type: 'time', step: String(PASSO_MIN * 60) });
  const horaFim = h('input', { type: 'time', step: String(PASSO_MIN * 60) });
  const dataFim = h('input', { type: 'date' });
  const convidar = h('input', { type: 'checkbox' });
  const forcar = h('input', { type: 'checkbox' });
  const justificativa = h('input', { type: 'text', placeholder: 'Por que fora da disponibilidade?' });
  const indicador = h('div', { class: 'indicador', attrs: { 'aria-live': 'polite' } });
  const erro = h('p', { class: 'erro', attrs: { role: 'alert' } });
  const salvarBtn = h('button', { class: 'botao', type: 'submit', text: modo.tipo === 'novo' ? 'Agendar' : 'Salvar' });

  const opcoes = (s: HTMLSelectElement, lista: { valor: string; rotulo: string }[], vazio?: string) => {
    const atual = s.value;
    s.replaceChildren(...(vazio ? [h('option', { value: '', text: vazio })] : []),
      ...lista.map((o) => h('option', { value: o.valor, text: o.rotulo })));
    if (lista.some((o) => o.valor === atual)) s.value = atual;
  };

  opcoes(paciente, store.lista('pacientes', nome).map((p) => ({ valor: p.id, rotulo: nome(p) })), 'Escolha o paciente');
  opcoes(espaco, store.lista('espacos', nome).map((e) => ({ valor: e.id, rotulo: `${nome(e)} (cap. ${e.capacidade})` })), 'Escolha o espaço');
  opcoes(recorrencia, RECORRENCIAS);

  const preencherServicos = () => {
    const p = store.obter('pacientes', paciente.value);
    const doPaciente = new Set((p?.servicos as string[] | undefined) ?? []);
    const todos = store.lista('servicos', nome);
    opcoes(servico, [...todos.filter((s) => doPaciente.has(s.id)), ...todos.filter((s) => !doPaciente.has(s.id))]
      .map((s) => ({ valor: s.id, rotulo: nome(s) + (p && !doPaciente.has(s.id) ? ' (fora do cadastro do paciente)' : '') })), 'Escolha o serviço');
  };

  // Valores iniciais.
  const hoje = isoManaus(Date.now());
  if (a) {
    paciente.value = a.pacienteId;
    preencherServicos();
    servico.value = a.servicoId;
    espaco.value = a.espacoId;
    data.value = isoManaus(a.inicio);
    horaIni.value = horaManaus(a.inicio);
    horaFim.value = horaManaus(a.fim);
    convidar.checked = !!a.convidarResponsaveis;
    paciente.disabled = true;
    servico.disabled = true;
  } else {
    if (r0.pacienteId) paciente.value = r0.pacienteId;
    preencherServicos();
    data.value = r0.data && r0.data >= hoje ? r0.data : hoje;
    if (r0.espacoId) espaco.value = r0.espacoId;
  }
  recorrencia.value = 'UNICA';
  dataFim.value = somarMeses(data.value, 3);
  if (modo.tipo === 'serie') data.disabled = true; // a série nova começa nesta ocorrência

  // ---------- Dependências ----------
  let doDia: Atendimento[] = [];
  let diaCarregado = '';
  const ignorar = new Set<string>(a ? [a.id] : []);
  let serieVelhos: Atendimento[] = [];

  const duracaoServico = () => Number(store.obter('servicos', servico.value)?.duracao ?? 60);
  const ajustarFim = () => {
    if (!horaIni.value) return;
    horaFim.value = hhmm(Math.min(minutosDe(horaIni.value) + duracaoServico(), 24 * 60 - PASSO_MIN));
  };

  const recursos = (): Recursos | null => {
    const t = store.obter('funcionarios', terapeuta.value);
    const e = store.obter('espacos', espaco.value);
    if (!t || !e) return null;
    return {
      terapeuta: { nome: nome(t), disponibilidade: t.disponibilidade as Bloco[], bloqueios: t.bloqueios as Bloqueio[] },
      espaco: { nome: nome(e), capacidade: Number(e.capacidade ?? 1), bloqueios: e.bloqueios as Bloqueio[] },
    };
  };

  const base = (): Base | null => {
    const p = store.obter('pacientes', paciente.value);
    const s = store.obter('servicos', servico.value);
    const t = store.obter('funcionarios', terapeuta.value);
    const e = store.obter('espacos', espaco.value);
    if (!p || !s || !t || !e) return null;
    return {
      pacienteId: p.id, pacienteNome: nome(p), servicoId: s.id, servicoNome: nome(s), cor: String(s.cor ?? '#7a9e7e'),
      terapeutaId: t.id, terapeutaNome: nome(t), espacoId: e.id, espacoNome: nome(e),
      convidarResponsaveis: convidar.checked,
      forcado: admin && forcar.checked ? { justificativa: justificativa.value.trim() } : (a?.forcado ?? null),
      serieId: null, inicioSerie: null, remarcadoDe: null,
    };
  };

  const horarioValido = () => !!data.value && !!horaIni.value && !!horaFim.value
    && minutosDe(horaIni.value) % PASSO_MIN === 0 && minutosDe(horaFim.value) % PASSO_MIN === 0
    && minutosDe(horaFim.value) > minutosDe(horaIni.value);

  const preencherTerapeutas = () => {
    const lista = terapeutasDoServico(store.lista('funcionarios', nome), servico.value);
    const intervalo = horarioValido() ? { inicio: instante(data.value, horaIni.value), fim: instante(data.value, horaFim.value) } : null;
    opcoes(terapeuta, lista.map((t) => {
      const sit = intervalo ? situacaoTerapeuta({ id: t.id, nome: nome(t), disponibilidade: t.disponibilidade as Bloco[],
        bloqueios: t.bloqueios as Bloqueio[] }, intervalo, doDia, ignorar) : null;
      return { valor: t.id, rotulo: nome(t) + (sit ? ` — ${sit.motivo}` : '') };
    }), lista.length ? 'Escolha o terapeuta' : 'Ninguém atende este serviço');
  };

  async function atualizar() {
    erro.textContent = '';
    if (data.value && data.value !== diaCarregado) {
      try { doDia = await lerPeriodo(app.ctx.db, instante(data.value, '00:00'), instante(somarDias(data.value, 1), '00:00')); diaCarregado = data.value; }
      catch (e) { indicador.replaceChildren(h('p', { class: 'erro', text: mensagemDeErro(e) })); }
    }
    preencherTerapeutas();
    const b = base();
    const r = recursos();
    if (!b || !r || !horarioValido()) {
      indicador.replaceChildren(h('p', { class: 'discreto', text: horarioValido() || !horaIni.value ? 'Preencha os campos para ver se o horário está livre.' : 'Horário inválido: use a grade de 15 minutos e fim depois do início.' }));
      return;
    }
    const pedido = { ...b, inicio: instante(data.value, horaIni.value), fim: instante(data.value, horaFim.value) };
    const problemas = conflitos(pedido, r, doDia, ignorar, !!b.forcado);
    if (!problemas.length) {
      indicador.replaceChildren(h('p', { class: 'livre', text: `✓ Livre em ${dataCurta(data.value)} das ${horaIni.value} às ${horaFim.value}.` }));
      return;
    }
    const sugestoes = sugerirHorarios(pedido, r, doDia, ignorar);
    indicador.replaceChildren(
      h('ul', { class: 'problemas' }, ...problemas.map((p) => h('li', { text: p }))),
      sugestoes.length ? h('div', { class: 'barra' }, h('span', { class: 'discreto', text: 'Livres neste dia:' }),
        ...sugestoes.map((s) => h('button', { class: 'botao secundario', type: 'button', text: s, on: { click: () => {
          horaIni.value = s; ajustarFim(); atualizar();
        } } }))) : h('p', { class: 'discreto', text: 'Sem horário livre para este terapeuta neste dia.' }),
    );
  }

  paciente.addEventListener('change', () => { preencherServicos(); atualizar(); });
  servico.addEventListener('change', () => { ajustarFim(); atualizar(); });
  horaIni.addEventListener('change', () => { ajustarFim(); atualizar(); });
  for (const c of [terapeuta, espaco, data, horaFim, forcar, convidar]) c.addEventListener('change', () => atualizar());
  recorrencia.addEventListener('change', () => { linhaSerie.hidden = recorrencia.value === 'UNICA'; });
  forcar.addEventListener('change', () => { justificativa.hidden = !forcar.checked; });
  justificativa.hidden = true;

  // ---------- Montagem ----------
  const linhaSerie = campo('Repetir até', dataFim, h('span', { class: 'discreto pequeno', text: 'No máximo 12 meses.' }));
  linhaSerie.hidden = true;
  const serieNova = modo.tipo === 'novo';
  const form = h('form', { class: 'formulario' },
    h('fieldset', {}, h('legend', { text: 'Quem' }),
      campo('Paciente', paciente), campo('Serviço', servico), campo('Terapeuta', terapeuta)),
    h('fieldset', {}, h('legend', { text: 'Onde e quando' }),
      campo('Espaço', espaco), campo('Data', data),
      h('div', { class: 'barra' }, campo('Início', horaIni), campo('Fim', horaFim)),
      serieNova ? campo('Recorrência', recorrencia) : null,
      serieNova ? linhaSerie : null,
      modo.tipo === 'serie' ? campo('Repetir até', dataFim) : null,
      h('label', { class: 'campo-check' }, convidar, h('span', { text: 'Convidar responsáveis no Google Agenda' })),
      admin ? h('label', { class: 'campo-check' }, forcar, h('span', { text: 'Agendar fora da disponibilidade (ADMIN)' })) : null,
      admin ? justificativa : null),
    indicador,
    erro,
    h('div', { class: 'acoes' }, salvarBtn,
      h('button', { class: 'botao secundario', type: 'button', text: 'Cancelar',
        on: { click: () => app.ir(a ? `agenda/a-${a.id}` : 'agenda') } })),
  );
  area.replaceChildren(form);

  // ---------- Série: carrega o que será trocado ----------
  if (modo.tipo === 'serie' && a?.serieId) {
    salvarBtn.disabled = true;
    lerSerie(app.ctx, a.serieId).then(({ serie, atendimentos }) => {
      salvarBtn.disabled = false;
      serieVelhos = afetados(atendimentos, modo.escopo, isoManaus(a.inicio));
      serieVelhos.forEach((x) => ignorar.add(x.id));
      dataFim.value = serie.dataFim;
      recorrencia.value = serie.tipo;
      if (modo.escopo === 'TODA' && serieVelhos[0]) data.value = isoManaus(serieVelhos[0].inicio);
      atualizar();
    }).catch((e) => { erro.textContent = mensagemDeErro(e); });
  }

  // Primeiro desenho.
  if (!a) ajustarFim();
  atualizar().then(() => {
    if (a) terapeuta.value = a.terapeutaId;
    else if (r0.terapeutaId) terapeuta.value = r0.terapeutaId;
    atualizar();
  });

  // ---------- Salvar ----------
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erro.textContent = '';
    const b = base();
    const r = recursos();
    if (!b || !r) { erro.textContent = 'Preencha paciente, serviço, terapeuta e espaço.'; return; }
    if (!horarioValido()) { erro.textContent = 'Horário inválido: use a grade de 15 minutos e fim depois do início.'; return; }
    if (admin && forcar.checked && justificativa.value.trim().length < 5) { erro.textContent = 'Escreva a justificativa (mínimo 5 letras).'; return; }
    const tipo = (modo.tipo === 'novo' || modo.tipo === 'serie' ? recorrencia.value : 'UNICA') as Recorrencia;
    const fimSerie = tipo === 'UNICA' ? null : dataFim.value;
    const ps = problemaSerie(tipo, data.value, fimSerie);
    if (ps) { erro.textContent = ps; return; }

    salvarBtn.disabled = true;
    salvarBtn.textContent = 'Conferindo…';
    try {
      // Serviço fora do cadastro do paciente: confirma e acrescenta.
      if (modo.tipo === 'novo') {
        const p = store.obter('pacientes', b.pacienteId)!;
        const lista = (p.servicos as string[] | undefined) ?? [];
        if (!lista.includes(b.servicoId)) {
          if (!confirm(`${b.servicoNome} não está no cadastro de ${b.pacienteNome}. Acrescentar e continuar?`)) return;
          await salvar(app.ctx, schemaPaciente, p.id, { ...p, servicos: [...lista, b.servicoId] }, p);
        }
      }

      const lista = ocorrencias(tipo, data.value, fimSerie, horaIni.value, horaFim.value);
      const problemas = await preValidar(app.ctx, b, lista, r, ignorar);
      let pular = new Set<string>();
      if (problemas.length) {
        if (problemas.length === lista.length) { mostrarProblemas(problemas, null); return; }
        const ok = await new Promise<boolean>((res) => mostrarProblemas(problemas, res));
        if (!ok) return;
        pular = new Set(problemas.map((p) => p.data));
      }

      salvarBtn.textContent = 'Gravando…';
      const progresso = (f: number, t: number) => { salvarBtn.textContent = `Gravando ${f} de ${t}…`; };
      if (modo.tipo === 'novo') {
        const res = await agendar(app.ctx, b, tipo, data.value, fimSerie, horaIni.value, horaFim.value, pular, progresso);
        concluir(res, res.ids[0]);
      } else if (modo.tipo === 'remarcar') {
        const id = await remarcar(app.ctx, a!, { ...b, inicio: lista[0].inicio, fim: lista[0].fim });
        aviso('Remarcado.');
        app.ir(`agenda/a-${id}`);
      } else if (modo.tipo === 'editar') {
        await editarUm(app.ctx, a!, { ...b, serieId: a!.serieId, inicioSerie: a!.inicioSerie, remarcadoDe: a!.remarcadoDe ?? null,
          inicio: lista[0].inicio, fim: lista[0].fim });
        aviso('Alterado.');
        app.ir(`agenda/a-${a!.id}`);
      } else {
        const res = await editarSerie(app.ctx, a!.serieId!, modo.escopo, isoManaus(a!.inicio),
          { base: b, horaInicio: horaIni.value, horaFim: horaFim.value, dataFim: dataFim.value }, pular, progresso);
        concluir(res, res.ids[0]);
      }
    } catch (e) {
      erro.textContent = e instanceof ConflitoAgenda ? e.problemas.join(' ') : mensagemDeErro(e);
    } finally {
      salvarBtn.disabled = false;
      salvarBtn.textContent = modo.tipo === 'novo' ? 'Agendar' : 'Salvar';
    }
  });

  /** Lista as datas com problema. Com "responder": oferece pular essas datas ou voltar e ajustar. */
  function mostrarProblemas(lista: ProblemaData[], responder: ((ok: boolean) => void) | null) {
    const caixa = h('div', { class: 'caixa-conflitos', attrs: { role: 'alert' } },
      h('strong', { text: responder ? `${lista.length} data(s) com problema:` : 'Nenhuma data está livre:' }),
      h('ul', {}, ...lista.slice(0, 30).map((p) => h('li', { text: `${dataCurta(p.data)} — ${p.problemas.join(' ')}` }))),
      lista.length > 30 ? h('p', { class: 'discreto', text: `… e mais ${lista.length - 30}.` }) : null);
    const fechar = (ok: boolean) => { caixa.remove(); responder?.(ok); };
    caixa.append(h('div', { class: 'acoes' },
      responder ? h('button', { class: 'botao', type: 'button', text: `Agendar pulando estas ${lista.length} data(s)`, on: { click: () => fechar(true) } }) : null,
      h('button', { class: 'botao secundario', type: 'button', text: 'Voltar e ajustar', on: { click: () => fechar(false) } })));
    erro.after(caixa);
    caixa.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function concluir(res: Resultado, primeiro?: string) {
    if (res.falhas.length) {
      // Alguém ocupou o horário entre a conferência e a gravação: avisa o que ficou de fora.
      alert(`${res.criados} agendado(s). Não foi possível agendar:\n` +
        res.falhas.map((f) => `• ${dataCurta(f.data)}: ${f.motivo}`).join('\n'));
    } else aviso(res.criados === 1 ? 'Agendado.' : `${res.criados} atendimentos agendados.`);
    app.ir(primeiro ? `agenda/a-${primeiro}` : 'agenda');
  }
}
