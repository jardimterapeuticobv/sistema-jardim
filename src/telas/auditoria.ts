// Auditoria (só ADMIN): últimas 200 ações, com filtro por tipo de cadastro.
import { collection, getDocs, limit, orderBy, query, type Timestamp } from 'firebase/firestore';
import { db } from '../dados/firebase';
import { dataManaus, horaManaus } from '../dominio/horario';
import { exibir } from '../dominio/schema';
import { SCHEMAS } from '../schemas';
import { h } from '../ui/dom';
import { caixaErro } from '../ui/erros';
import type { Tela } from '../ui/shell';

const ACOES: Record<string, string> = {
  CRIAR: 'criou', EDITAR: 'editou', INATIVAR: 'inativou', REATIVAR: 'reativou', UPLOAD: 'enviou arquivo em', VER: 'abriu documento de',
};
const COLECOES: Record<string, string> = {
  usuarios: 'Usuários', config: 'Configurações', especialidades: 'Especialidades', servicos: 'Serviços',
  espacos: 'Espaços', funcionarios: 'Funcionários', pacientes: 'Pacientes', atendimentos: 'Atendimentos',
  series: 'Séries', frequencias: 'Frequência', orcamentos: 'Orçamentos',
};

/** Valor legível: usa o schema da coleção quando existe (Sim/Não, rótulo da opção, data…). */
function valor(colecao: string, campo: string, v: unknown): string {
  const c = SCHEMAS[colecao]?.campos.find((x) => x.nome === campo);
  if (c) return exibir(c, v);
  return v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : String(v);
}

export const telaAuditoria: Tela = (area, app) => {
  app.titulo('Auditoria');
  const lista = h('div', { class: 'cartoes' }, h('p', { class: 'discreto', text: 'Carregando…' }));
  const filtro = h('select', { attrs: { 'aria-label': 'Filtrar por cadastro' } },
    h('option', { value: '', text: 'Todos os cadastros' }),
    ...Object.entries(COLECOES).map(([v, r]) => h('option', { value: v, text: r })));
  area.append(h('div', { class: 'barra' }, filtro), lista);

  type Linha = { acao: string; colecao: string; resumo: string; autorEmail: string; em?: Timestamp;
    mudancas?: { campo: string; rotulo: string; de: unknown; para: unknown }[] };
  let linhas: Linha[] = [];

  const desenhar = () => {
    const vis = linhas.filter((l) => !filtro.value || l.colecao === filtro.value);
    lista.replaceChildren(...vis.map((l) => {
      const ms = l.em ? l.em.toMillis() : Date.now();
      return h('div', { class: 'cartao' },
        h('span', { class: 'discreto pequeno', text: `${dataManaus(ms)} ${horaManaus(ms)} · ${l.autorEmail}` }),
        h('strong', { text: `${ACOES[l.acao] ?? l.acao} ${COLECOES[l.colecao] ?? l.colecao}: ${l.resumo}` }),
        l.mudancas?.length
          ? h('ul', { class: 'mudancas' }, ...l.mudancas.map((m) => h('li', { text: `${m.rotulo}: ${valor(l.colecao, m.campo, m.de)} → ${valor(l.colecao, m.campo, m.para)}` })))
          : null);
    }));
    if (!vis.length) lista.replaceChildren(h('p', { class: 'discreto', text: 'Nenhum registro.' }));
  };
  filtro.addEventListener('change', desenhar);

  const carregar = () => getDocs(query(collection(db, 'auditoria'), orderBy('em', 'desc'), limit(200)))
    .then((snap) => { linhas = snap.docs.map((d) => d.data() as Linha); desenhar(); })
    .catch((e) => lista.replaceChildren(caixaErro(e, carregar)));
  carregar();
};
