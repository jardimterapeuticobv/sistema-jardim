// Telas genéricas de cadastro (lista + formulário), dirigidas pelo schema.
import { definirAtivo, salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { exibir, type Schema } from '../dominio/schema';
import { h } from '../ui/dom';
import { aviso, mensagemDeErro } from '../ui/erros';
import { formulario } from '../ui/formulario';
import type { Tela } from '../ui/shell';

/** Lista com busca, "mostrar inativos" e botão Novo. Rota: #/{rota} */
export function telaLista(s: Schema, rota: string): Tela {
  return (area, app) => {
    app.titulo(s.tituloPlural);
    const colunas = s.campos.filter((c) => c.naLista);
    let busca = '';
    let inativos = false;

    const corpo = h('div', { class: 'cartoes' });
    const desenhar = () => {
      const termo = busca.toLowerCase();
      const itens = store.lista(s.colecao, s.rotulo, inativos)
        .filter((r) => !termo || colunas.some((c) => exibir(c, r[c.nome]).toLowerCase().includes(termo)));
      corpo.replaceChildren(...itens.map((r) =>
        h('a', { class: 'cartao' + (r.ativo === false ? ' inativo' : ''), href: `#/${rota}/${encodeURIComponent(r.id)}` },
          h('strong', { text: s.rotulo(r) }),
          ...colunas.filter((c) => exibir(c, r[c.nome]) !== s.rotulo(r))
            .map((c) => h('span', { class: 'discreto', text: exibir(c, r[c.nome]) })),
          r.ativo === false ? h('span', { class: 'etiqueta', text: 'Inativo' }) : null,
        )));
      if (!itens.length) corpo.replaceChildren(h('p', { class: 'discreto', text: 'Nada encontrado.' }));
    };

    area.append(
      h('div', { class: 'barra' },
        h('input', { type: 'search', placeholder: 'Buscar…', attrs: { 'aria-label': 'Buscar' },
          on: { input: (e) => { busca = (e.target as HTMLInputElement).value; desenhar(); } } }),
        h('label', { class: 'campo-check' },
          h('input', { type: 'checkbox', on: { change: (e) => { inativos = (e.target as HTMLInputElement).checked; desenhar(); } } }),
          h('span', { text: 'Mostrar inativos' })),
        h('a', { class: 'botao', href: `#/${rota}/novo`, text: 'Novo' }),
      ),
      corpo,
    );
    desenhar();
    app.aoMudar(desenhar);
  };
}

/** Formulário de criação (#/{rota}/novo) ou edição (#/{rota}/{id}). */
export function telaEdicao(s: Schema, rota: string): Tela {
  return (area, app, id) => {
    const criando = !id || id === 'novo';
    const atual = criando ? null : store.obter(s.colecao, id!);
    if (!criando && !atual) {
      app.titulo(s.titulo);
      area.append(h('p', { text: 'Registro não encontrado.' }), h('a', { href: `#/${rota}`, text: 'Voltar' }));
      return;
    }
    app.titulo(criando ? `Novo: ${s.titulo.toLowerCase()}` : s.rotulo(atual!));

    const extras: HTMLElement[] = [];
    if (atual) {
      const ativo = atual.ativo !== false;
      extras.push(h('button', {
        class: 'botao perigo', type: 'button', text: ativo ? 'Inativar' : 'Reativar',
        on: { click: async () => {
          if (ativo && !confirm(`Inativar "${s.rotulo(atual)}"? Dá para reativar depois.`)) return;
          try {
            await definirAtivo(app.ctx, s, atual.id, atual, !ativo);
            aviso(ativo ? 'Inativado.' : 'Reativado.');
            app.ir(rota);
          } catch (e) { aviso(mensagemDeErro(e)); }
        } },
      }));
    }

    area.append(formulario(s, atual ?? {}, {
      criando,
      extras,
      aoCancelar: () => app.ir(rota),
      aoSalvar: async (dados) => {
        if (criando && s.idDe && store.obter(s.colecao, s.idDe(dados).toLowerCase()))
          throw new Error(`Já existe um cadastro com este ${s.campos.find((c) => c.fixoAposCriar)?.rotulo ?? 'identificador'}.`);
        await salvar(app.ctx, s, criando ? null : atual!.id, dados, atual ?? null);
        aviso('Salvo.');
        app.ir(rota);
      },
    }));
  };
}
