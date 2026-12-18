// Resumo semanal do paciente (para a família): grade de segunda a sexta (sábado/domingo
// só se houver), serviços em andamento e botão de imprimir.
import { ouvirPeriodo, seriesDoPaciente } from '../dados/atendimentos';
import * as store from '../dados/store';
import {
  dataCurta, esmaecido, instante, nomeDoDia, resumoSemanal, rotuloStatus, segundaDaSemana, somarDias,
} from '../dominio/agenda';
import { horaManaus, isoManaus } from '../dominio/horario';
import { h } from '../ui/dom';
import { caixaErro } from '../ui/erros';
import type { Tela } from '../ui/shell';

export const telaResumo: Tela = (area, app, pacienteId) => {
  const p = pacienteId ? store.obter('pacientes', pacienteId) : undefined;
  if (!p) { app.titulo('Resumo semanal'); area.append(h('p', { text: 'Paciente não encontrado.' })); return; }
  const nomePaciente = String(p.nome ?? '');
  app.titulo(`Resumo semanal – ${nomePaciente}`);

  let segunda = segundaDaSemana(isoManaus(Date.now()));
  const familia = h('input', { type: 'checkbox', checked: true });
  const titulo = h('h2', {});
  const grade = h('div', { class: 'resumo' });
  const andamento = h('div', {});

  area.append(
    h('div', { class: 'barra nao-imprimir' },
      h('button', { class: 'botao secundario', type: 'button', text: '‹ Semana anterior', on: { click: () => mover(-7) } }),
      h('button', { class: 'botao secundario', type: 'button', text: 'Próxima semana ›', on: { click: () => mover(7) } }),
      h('label', { class: 'campo-check' }, familia, h('span', { text: 'Versão para a família (só sessões ativas)' })),
      h('button', { class: 'botao', type: 'button', text: 'Imprimir', on: { click: () => window.print() } })),
    h('h1', { class: 'so-imprimir', text: `${nomePaciente}` }),
    titulo, grade, andamento,
    h('p', { class: 'nao-imprimir' }, h('a', { href: `#/pacientes/${p.id}`, text: '← Cadastro do paciente' })),
  );

  let ultimo: Parameters<typeof resumoSemanal>[0] = [];
  const desenhar = () => {
    const r = resumoSemanal(ultimo, segunda, familia.checked);
    titulo.textContent = `Semana de ${dataCurta(segunda)} a ${dataCurta(somarDias(segunda, 6))} · ${r.total} sessão(ões)`;
    grade.replaceChildren(...r.dias.map((d) => h('section', { class: 'dia' },
      h('h3', { text: d.rotulo }),
      d.itens.length ? h('ul', { class: 'lista-resumo' }, ...d.itens.map((a) => h('li', { class: esmaecido(a.status) ? 'esmaecido' : '' },
        h('strong', { text: `${horaManaus(a.inicio)}–${horaManaus(a.fim)} ` }),
        `${a.servicoNome} · ${a.terapeutaNome} · ${a.espacoNome}`,
        familia.checked && a.status === 'AGENDADO' ? null : h('span', { class: 'discreto', text: ` (${rotuloStatus(a.status)})` }))))
        : h('p', { class: 'discreto', text: '—' }))));
  };
  familia.addEventListener('change', desenhar);

  let parar: (() => void) | undefined;
  function mover(n: number) { segunda = somarDias(segunda, n); ouvir(); }
  function ouvir() {
    parar?.();
    parar = ouvirPeriodo(app.ctx.db, instante(segunda, '00:00'), instante(somarDias(segunda, 7), '00:00'), (lista) => {
      ultimo = lista.filter((a) => a.pacienteId === p!.id);
      desenhar();
    }, (e) => grade.replaceChildren(caixaErro(e, ouvir)));
  }
  ouvir();

  // Serviços em andamento (séries ativas): serviço, terapeuta atual, dia e horário.
  seriesDoPaciente(app.ctx.db, p.id).then((series) => {
    const hoje = isoManaus(Date.now());
    const vigentes = series.filter((s) => s.dataFim >= hoje).sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
    andamento.replaceChildren(h('h2', { text: 'Serviços em andamento' }),
      vigentes.length ? h('ul', { class: 'lista-resumo' }, ...vigentes.map((s) => h('li', {
        text: `${s.servicoNome} com ${s.terapeutaNome} · ${s.tipo === 'QUINZENAL' ? 'a cada 14 dias' : 'toda semana'}, ` +
          `${nomeDoDia(s.dataInicio).toLowerCase()} ${s.horaInicio}–${s.horaFim} · até ${dataCurta(s.dataFim)}`,
      }))) : h('p', { class: 'discreto', text: 'Nenhuma série ativa.' }));
  }).catch((e) => andamento.replaceChildren(caixaErro(e)));

  return () => parar?.();
};
