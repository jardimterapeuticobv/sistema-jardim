// Orçamentos (só ADMIN). Rotas: #/orcamentos, #/orcamentos/novo, #/orcamentos/ORC-AAAA-NNN.
// Só o rascunho é editável; enviado, aprovado e recusado só mudam de status.
import { criarOrcamento } from '../dados/orcamentos';
import { gerarPdfOrcamento } from '../dados/ponte';
import { definirAtivo, salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { somarDias } from '../dominio/agenda';
import { isoManaus } from '../dominio/horario';
import { reais, statusEfetivo, totais, type ItemOrcamento } from '../dominio/orcamento';
import type { Arquivo, Dados, Schema } from '../dominio/schema';
import { schemaOrcamento, STATUS_ORCAMENTO } from '../schemas/orcamento';
import { h } from '../ui/dom';
import { aviso, mensagemDeErro } from '../ui/erros';
import { formulario } from '../ui/formulario';
import type { App, Tela } from '../ui/shell';
import { abrirArquivo } from './arquivo';
import { opcoesDe } from './cadastro';

// Número, status e PDF são controlados pela tela, não digitados.
const CONTROLADOS = ['numero', 'status', 'pdf'];
const schemaFormulario: Schema = { ...schemaOrcamento, campos: schemaOrcamento.campos.filter((c) => !CONTROLADOS.includes(c.nome)) };

const rotuloStatus = (s: string) => STATUS_ORCAMENTO.find((x) => x.valor === s)?.rotulo ?? s;
const cliente = (o: Dados) => String((o.paciente ? store.obter('pacientes', String(o.paciente))?.nome : o.interessado) ?? '—');
const br = (iso: unknown) => String(iso ?? '').split('-').reverse().join('/');
const statusDe = (o: Dados) => statusEfetivo(String(o.status), String(o.validade), isoManaus(Date.now()));

const lista: Tela = (area, app) => {
  app.titulo('Orçamentos');
  let busca = '';
  const filtro = h('select', { attrs: { 'aria-label': 'Status' } },
    h('option', { value: '', text: 'Todos os status' }), ...STATUS_ORCAMENTO.map((s) => h('option', { value: s.valor, text: s.rotulo })));
  const corpo = h('div', { class: 'cartoes' });
  const desenhar = () => {
    const itens = store.lista('orcamentos', (r) => r.id).reverse()
      .filter((o) => (!filtro.value || statusDe(o) === filtro.value) && `${o.id} ${cliente(o)}`.toLowerCase().includes(busca));
    corpo.replaceChildren(...itens.map((o) => h('a', { class: 'cartao', href: `#/orcamentos/${o.id}` },
      h('strong', { text: `${o.id} · ${cliente(o)}` }),
      h('span', { text: reais(totais((o.itens ?? []) as ItemOrcamento[], o.desconto).total) }),
      h('span', { class: 'discreto', text: `${rotuloStatus(statusDe(o))} · válido até ${br(o.validade)}` }))));
    if (!itens.length) corpo.replaceChildren(h('p', { class: 'discreto', text: 'Nenhum orçamento.' }));
  };
  filtro.addEventListener('change', desenhar);
  area.append(h('div', { class: 'barra' },
    h('input', { type: 'search', placeholder: 'Buscar por número ou nome…', attrs: { 'aria-label': 'Buscar' },
      on: { input: (e) => { busca = (e.target as HTMLInputElement).value.toLowerCase(); desenhar(); } } }),
    filtro, h('a', { class: 'botao', href: '#/orcamentos/novo', text: 'Novo' })), corpo);
  desenhar();
  app.aoMudar(desenhar);
};

function edicao(area: HTMLElement, app: App, param: string) {
  const criando = param === 'novo';
  const atual = criando ? null : store.obter('orcamentos', param) ?? null;
  if (!criando && !atual) {
    app.titulo('Orçamento');
    area.append(h('p', { text: 'Orçamento não encontrado.' }), h('a', { href: '#/orcamentos', text: 'Voltar' }));
    return;
  }
  app.titulo(criando ? 'Novo orçamento' : param);
  const status = atual ? statusDe(atual) : 'RASCUNHO';
  const rascunho = status === 'RASCUNHO';
  let alterado = false;

  const acao = (texto: string, classe: string, fn: () => Promise<void>) => h('button', { type: 'button', class: classe, text: texto,
    on: { click: async (e) => {
      if (alterado) return aviso('Salve as alterações antes.');
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try { await fn(); } catch (err) { aviso(mensagemDeErro(err)); } finally { b.disabled = false; }
    } } });
  const mudar = (novo: string, texto: string, classe = 'botao secundario') => acao(texto, classe, async () => {
    await salvar(app.ctx, schemaOrcamento, param, { ...atual!, status: novo }, atual);
    aviso(`Orçamento: ${rotuloStatus(novo).toLowerCase()}.`);
    app.ir(`orcamentos/${param}`);
  });

  if (atual) {
    area.append(h('div', { class: 'cartao' },
      h('strong', { text: `${rotuloStatus(status)} · ${cliente(atual)}` }),
      status === 'EXPIRADO' ? h('span', { class: 'discreto', text: `A validade terminou em ${br(atual.validade)}.` }) : null,
      h('div', { class: 'acoes' },
        atual.pdf ? acao('Abrir PDF', 'botao secundario', () => abrirArquivo(app, 'orcamentos', param, atual.pdf as Arquivo)) : null,
        rascunho || !atual.pdf ? acao(atual.pdf ? 'Gerar PDF de novo' : 'Gerar PDF', 'botao secundario', async () => {
          aviso('Gerando PDF…');
          const pdf = await gerarPdfOrcamento(param);
          await salvar(app.ctx, schemaOrcamento, param, { ...atual, pdf }, atual);
          aviso('PDF salvo no Drive.');
          app.ir(`orcamentos/${param}`);
        }) : null,
        rascunho ? mudar('ENVIADO', 'Marcar como enviado') : null,
        status === 'ENVIADO' ? mudar('APROVADO', 'Aprovado', 'botao') : null,
        status === 'ENVIADO' ? mudar('RECUSADO', 'Recusado') : null,
        rascunho ? null : mudar('RASCUNHO', 'Voltar para rascunho'))));
  }

  area.append(formulario(schemaFormulario, atual ?? { validade: somarDias(isoManaus(Date.now()), 30), itens: [{ quantidade: 1 }] }, {
    criando,
    somenteLeitura: !rascunho,
    opcoesDe,
    aoMudar: (c, dados) => {
      alterado = true;
      if (c.nome !== 'servico') return false;
      // Escolheu o serviço: traz o valor padrão, que continua editável.
      const valor = store.obter('servicos', String(dados.servico))?.valor;
      if (valor == null) return false;
      dados.valor = valor;
      return true;
    },
    rodape: (v) => {
      const t = totais((v.itens ?? []) as ItemOrcamento[], v.desconto);
      return h('p', { class: 'total', text: (t.desconto ? `${reais(t.subtotal)} − ${reais(t.desconto)} = ` : 'Total: ') + reais(t.total) });
    },
    aoCancelar: () => app.ir('orcamentos'),
    extras: atual ? [h('button', { type: 'button', class: 'botao perigo', text: 'Inativar', on: { click: async () => {
      if (!confirm(`Inativar ${param}? Ele sai da lista e o número não é reaproveitado.`)) return;
      try { await definirAtivo(app.ctx, schemaOrcamento, param, atual, false); aviso('Inativado.'); app.ir('orcamentos'); }
      catch (e) { aviso(mensagemDeErro(e)); }
    } } })] : [],
    aoSalvar: async (dados) => {
      let id = param;
      if (criando) {
        const numeros = store.lista('orcamentos', (r) => r.id, true).map((r) => r.id);
        id = await criarOrcamento(app.ctx, dados, numeros, isoManaus(Date.now()).slice(0, 4));
      } else {
        // Conteúdo mudou: o PDF antigo não vale mais.
        await salvar(app.ctx, schemaOrcamento, id, { ...dados, numero: id, status: atual!.status, pdf: alterado ? null : atual!.pdf }, atual);
      }
      aviso('Salvo.');
      app.ir(`orcamentos/${id}`);
    },
  }));
}

export const telaOrcamentos: Tela = (area, app, param) => (param ? edicao(area, app, param) : lista(area, app));
