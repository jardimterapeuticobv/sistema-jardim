// Agenda: visão do dia ou da semana, por terapeuta ou por espaço.
// Rotas: #/agenda (visão), #/agenda/novo (formulário), #/agenda/a-{id} (detalhe).
import { ouvirPeriodo } from '../dados/atendimentos';
import * as store from '../dados/store';
import {
  bloqueioNo, dataCurta, esmaecido, instante, nomeDoDia, rotuloStatus, segundaDaSemana, somarDias, type Atendimento, type Bloqueio,
} from '../dominio/agenda';
import { horaManaus, isoManaus } from '../dominio/horario';
import { h } from '../ui/dom';
import { caixaErro } from '../ui/erros';
import type { Tela } from '../ui/shell';
import { telaAtendimento } from './atendimento';
import { definirRascunho, telaAgendamento } from './agendamento';

// Estado da visão (sobrevive à troca de tela).
const estado = { data: isoManaus(Date.now()), modo: 'dia' as 'dia' | 'semana', filtro: '' };

const nome = (r: store.Registro) => String(r.nome ?? '');

/** Cartão de um atendimento (usado na agenda e no Início). */
export function cartaoAtendimento(a: Atendimento, extra?: HTMLElement | null): HTMLElement {
  const sync = a.sincronizacao === 'ERRO' ? ' · ⚠ Agenda Google com erro' : a.sincronizacao === 'PENDENTE' ? ' · ⟳' : '';
  const cor = /^#[0-9a-f]{6}$/i.test(a.cor ?? '') ? a.cor : '#b5cdb6';
  return h('div', { class: `cartao atendimento${esmaecido(a.status) ? ' esmaecido' : ''}`, attrs: { style: `border-left-color: ${cor}` } },
    h('a', { class: 'link-atendimento', href: `#/agenda/a-${a.id}` },
      h('strong', { text: `${horaManaus(a.inicio)}–${horaManaus(a.fim)} · ${a.pacienteNome}` }),
      h('span', { text: `${a.servicoNome} · ${a.terapeutaNome} · ${a.espacoNome}` }),
      h('span', { class: 'discreto pequeno', text: rotuloStatus(a.status) + (a.serieId ? ' · série' : '') + sync })),
    extra ?? null);
}

const telaVisao: Tela = (area, app) => {
  app.titulo('Agenda');
  const filtro = h('select', { attrs: { 'aria-label': 'Ver agenda de' } });
  const preencherFiltro = () => {
    const grupo = (rotulo: string, prefixo: string, colecao: string) => h('optgroup', { attrs: { label: rotulo } },
      ...store.lista(colecao, nome).map((r) => h('option', { value: `${prefixo}:${r.id}`, text: nome(r) })));
    filtro.replaceChildren(h('option', { value: '', text: 'Todos' }), grupo('Terapeuta', 't', 'funcionarios'), grupo('Espaço', 'e', 'espacos'));
    filtro.value = estado.filtro;
  };
  preencherFiltro();
  filtro.addEventListener('change', () => { estado.filtro = filtro.value; ouvir(); });

  const data = h('input', { type: 'date', value: estado.data, attrs: { 'aria-label': 'Data' } });
  data.addEventListener('change', () => { if (data.value) { estado.data = data.value; ouvir(); } });
  const mover = (n: number) => { estado.data = somarDias(estado.data, estado.modo === 'dia' ? n : 7 * n); data.value = estado.data; ouvir(); };
  const modo = h('select', { attrs: { 'aria-label': 'Visão' } },
    h('option', { value: 'dia', text: 'Dia' }), h('option', { value: 'semana', text: 'Semana' }));
  modo.value = estado.modo;
  modo.addEventListener('change', () => { estado.modo = modo.value as 'dia' | 'semana'; ouvir(); });

  // Com um espaço no filtro, o ADMIN vai direto ao cadastro dele para bloquear um período.
  const bloquear = h('a', { class: 'botao secundario', text: 'Bloquear espaço' });
  const mostrarBloquear = () => {
    bloquear.hidden = app.usuario.perfil !== 'ADMIN' || !estado.filtro.startsWith('e:');
    bloquear.href = `#/espacos/${estado.filtro.slice(2)}`;
  };
  mostrarBloquear();
  filtro.addEventListener('change', mostrarBloquear);

  const corpo = h('div', {}, h('p', { class: 'discreto', text: 'Carregando…' }));
  area.append(
    h('div', { class: 'barra nao-imprimir' },
      h('button', { class: 'botao secundario', type: 'button', text: '‹', title: 'Anterior', on: { click: () => mover(-1) } }),
      data,
      h('button', { class: 'botao secundario', type: 'button', text: '›', title: 'Próximo', on: { click: () => mover(1) } }),
      h('button', { class: 'botao-link', type: 'button', text: 'Hoje', on: { click: () => { estado.data = isoManaus(Date.now()); data.value = estado.data; ouvir(); } } }),
      modo, filtro, bloquear,
      h('button', { class: 'botao', type: 'button', text: '+ Agendar', on: { click: () => {
        definirRascunho({ data: estado.data, terapeutaId: estado.filtro.startsWith('t:') ? estado.filtro.slice(2) : undefined,
          espacoId: estado.filtro.startsWith('e:') ? estado.filtro.slice(2) : undefined });
        app.ir('agenda/novo');
      } } })),
    corpo,
  );

  let parar: (() => void) | undefined;
  function ouvir() {
    parar?.();
    const ini = estado.modo === 'dia' ? estado.data : segundaDaSemana(estado.data);
    const dias = estado.modo === 'dia' ? 1 : 7;
    parar = ouvirPeriodo(app.ctx.db, instante(ini, '00:00'), instante(somarDias(ini, dias), '00:00'),
      (lista) => desenhar(ini, dias, lista), (e) => corpo.replaceChildren(caixaErro(e, ouvir)));
  }

  function desenhar(ini: string, dias: number, todos: Atendimento[]) {
    const [tipo, id] = estado.filtro.split(':');
    const lista = todos.filter((a) => a.ativo !== false && (!tipo || (tipo === 't' ? a.terapeutaId === id : a.espacoId === id)));
    const bloqueios = (tipo ? (store.obter(tipo === 't' ? 'funcionarios' : 'espacos', id)?.bloqueios ?? []) : []) as Bloqueio[];
    const colunas = [];
    for (let i = 0; i < dias; i++) {
      const d = somarDias(ini, i);
      const doDia = lista.filter((a) => isoManaus(a.inicio) === d);
      if (dias === 7 && i >= 5 && doDia.length === 0) continue; // fim de semana vazio some
      const bloq = bloqueioNo(bloqueios, { inicio: instante(d, '00:00'), fim: instante(d, '23:45') });
      const ativos = doDia.filter((a) => !esmaecido(a.status)).length;
      colunas.push(h('section', { class: 'dia' },
        h('h2', { text: `${nomeDoDia(d)} ${dataCurta(d)}`, title: `${ativos} atendimento(s)` },
          h('span', { class: 'discreto pequeno', text: ` · ${ativos}` })),
        bloq ? h('p', { class: 'bloqueio', text: `Bloqueado: ${String(bloq.tipo ?? '').toLowerCase()}${bloq.observacao ? ` (${bloq.observacao})` : ''}` }) : null,
        doDia.length ? h('div', { class: 'cartoes' }, ...doDia.map((a) => cartaoAtendimento(a)))
          : h('p', { class: 'discreto', text: 'Nenhum atendimento.' })));
    }
    corpo.replaceChildren(h('div', { class: dias === 7 ? 'semana' : '' }, ...colunas));
  }

  ouvir();
  app.aoMudar(preencherFiltro);
  return () => parar?.();
};

export const telaAgenda: Tela = (area, app, param) => {
  if (param === 'novo') return telaAgendamento(area, app);
  if (param?.startsWith('a-')) return telaAtendimento(area, app, param.slice(2));
  return telaVisao(area, app);
};
