// Telas genéricas de cadastro (lista + formulário), dirigidas pelo schema.
import { definirAtivo, lerPrivado, novoId, registrar, salvar } from '../dados/repositorio';
import { enviarArquivo, lerArquivo } from '../dados/ponte';
import * as store from '../dados/store';
import { exibir, temPrivados, type Arquivo, type Campo, type Dados, type Schema } from '../dominio/schema';
import { SCHEMAS } from '../schemas';
import { h } from '../ui/dom';
import { aviso, caixaErro, mensagemDeErro } from '../ui/erros';
import { formulario } from '../ui/formulario';
import { prepararArquivo, reduzirFoto, urlDeBase64 } from '../ui/imagem';
import type { App, Tela } from '../ui/shell';
import { definirRascunho } from './agendamento';

/** Quem pode gravar neste cadastro. */
export const podeEscrever = (s: Schema, app: App) => app.usuario.perfil === 'ADMIN' || s.escrita === 'EQUIPE';

/** Nome de um registro de outra coleção (para referências). */
function nomeDe(colecao: string, id: string): string {
  const r = store.obter(colecao, id);
  const sc = SCHEMAS[colecao];
  return r && sc ? sc.rotulo(r) + (r.ativo === false ? ' (inativo)' : '') : '—';
}

/** Valor para listas: troca ids de referência pelo nome. */
export function textoDoCampo(c: Campo, v: unknown): string {
  if (c.tipo === 'referencia' && typeof v === 'string' && v) return nomeDe(c.colecao!, v);
  if (c.tipo === 'referencias' && Array.isArray(v)) return v.map((id) => nomeDe(c.colecao!, String(id))).join(', ') || '—';
  return exibir(c, v);
}

/** Opções para campos referência: registros ativos da coleção, em ordem alfabética. */
export const opcoesDe = (colecao: string) => {
  const sc = SCHEMAS[colecao];
  return store.lista(colecao, (r) => (sc ? sc.rotulo(r) : r.id)).map((r) => ({ valor: r.id, rotulo: sc ? sc.rotulo(r) : r.id }));
};

/** Lista com busca, "mostrar inativos" e botão Novo. Rota: #/{rota} */
export function telaLista(s: Schema, rota: string): Tela {
  return (area, app) => {
    app.titulo(s.tituloPlural);
    const colunas = s.campos.filter((c) => c.naLista && !c.privado);
    let busca = '';
    let inativos = false;

    const corpo = h('div', { class: 'cartoes' });
    const desenhar = () => {
      const termo = busca.toLowerCase();
      const itens = store.lista(s.colecao, s.rotulo, inativos)
        .filter((r) => !termo || colunas.some((c) => textoDoCampo(c, r[c.nome]).toLowerCase().includes(termo)));
      corpo.replaceChildren(...itens.map((r) =>
        h('a', { class: 'cartao' + (r.ativo === false ? ' inativo' : ''), href: `#/${rota}/${encodeURIComponent(r.id)}` },
          h('strong', { text: s.rotulo(r) }),
          ...colunas.filter((c) => textoDoCampo(c, r[c.nome]) !== s.rotulo(r))
            .map((c) => h('span', { class: 'discreto', text: `${c.rotulo}: ${textoDoCampo(c, r[c.nome])}` })),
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
        podeEscrever(s, app) ? h('a', { class: 'botao', href: `#/${rota}/novo`, text: 'Novo' }) : null,
      ),
      corpo,
    );
    desenhar();
    app.aoMudar(desenhar);
  };
}

/** Formulário de criação (#/{rota}/novo) ou edição (#/{rota}/{id}). */
export function telaEdicao(s: Schema, rota: string): Tela {
  return (area, app, param) => {
    const criando = !param || param === 'novo';
    const publico = criando ? null : store.obter(s.colecao, param!);
    if (!criando && !publico) {
      app.titulo(s.titulo);
      area.append(h('p', { text: 'Registro não encontrado.' }), h('a', { href: `#/${rota}`, text: 'Voltar' }));
      return;
    }
    // Na criação o id já nasce aqui, para as fotos irem para a pasta certa antes de salvar.
    const id = criando ? (s.idDe ? null : novoId(app.ctx.db, s.colecao)) : publico!.id;
    const admin = app.usuario.perfil === 'ADMIN';
    const escreve = podeEscrever(s, app);
    app.titulo(criando ? `Novo: ${s.titulo.toLowerCase()}` : s.rotulo(publico!));

    const montar = (atual: Dados | null, privadoExiste: boolean) => {
      const extras: HTMLElement[] = [];
      if (s.colecao === 'pacientes' && publico) {
        extras.push(h('a', { class: 'botao secundario', href: `#/resumo/${publico.id}`, text: 'Resumo semanal' }));
        extras.push(h('button', { class: 'botao secundario', type: 'button', text: 'Agendar', on: { click: () => {
          definirRascunho({ pacienteId: publico.id });
          app.ir('agenda/novo');
        } } }));
      }
      // Ninguém inativa o próprio usuário (as Rules também barram).
      const euMesmo = s.colecao === 'usuarios' && publico?.id === app.usuario.email;
      if (publico && escreve && !euMesmo) {
        const ativo = publico.ativo !== false;
        extras.push(h('button', {
          class: 'botao perigo', type: 'button', text: ativo ? 'Inativar' : 'Reativar',
          on: { click: async () => {
            if (ativo && !confirm(`Inativar "${s.rotulo(publico)}"? Dá para reativar depois.`)) return;
            try {
              await definirAtivo(app.ctx, s, publico.id, publico, !ativo);
              aviso(ativo ? 'Inativado.' : 'Reativado.');
              app.ir(rota);
            } catch (e) { aviso(mensagemDeErro(e)); }
          } },
        }));
      }

      area.replaceChildren(formulario(s, atual ?? {}, {
        criando,
        extras,
        somenteLeitura: !escreve,
        mostrarPrivados: admin,
        opcoesDe,
        aoCancelar: () => app.ir(rota),
        enviar: s.pastaDrive && id ? async (c, arquivo, registro) => {
          if (!String(registro.nome ?? '').trim()) throw new Error('Preencha o nome antes de enviar arquivos.');
          const pronto = c.tipo === 'foto' ? await reduzirFoto(arquivo) : await prepararArquivo(arquivo);
          const pasta = s.pastaDrive!(registro, id) + (c.subpasta ? `/${c.subpasta}` : '');
          const r = await enviarArquivo(pasta, pronto.nome, pronto.mime, pronto.base64);
          await registrar(app.ctx, 'UPLOAD', s.colecao, id, `${c.rotulo}: ${r.nome}`).catch(() => undefined);
          aviso('Arquivo enviado. Lembre de salvar.');
          return { fileId: r.fileId, nome: r.nome, mime: r.mime };
        } : undefined,
        abrir: async (a: Arquivo) => {
          // A janela abre já no clique (senão o navegador bloqueia) e recebe o arquivo depois.
          const janela = window.open('', '_blank');
          aviso('Abrindo…');
          try {
            const r = await lerArquivo(a.fileId);
            if (id) registrar(app.ctx, 'VER', s.colecao, id, r.nome).catch(() => undefined);
            const url = urlDeBase64(r.base64, r.mime);
            if (janela) janela.location.href = url; else window.location.href = url;
          } catch (e) {
            janela?.close();
            throw e;
          }
        },
        aoSalvar: async (dados) => {
          if (criando && s.idDe && store.obter(s.colecao, s.idDe(dados).toLowerCase()))
            throw new Error(`Já existe um cadastro com este ${s.campos.find((c) => c.fixoAposCriar)?.rotulo ?? 'identificador'}.`);
          await salvar(app.ctx, s, id, dados, atual, { privadoExiste });
          aviso('Salvo.');
          app.ir(rota);
        },
      }));
    };

    if (criando) return montar(null, false);
    if (!admin || !temPrivados(s)) return montar(publico!, false);

    // ADMIN: junta a ficha privada (CPF, RG, endereço...) antes de abrir o formulário.
    area.append(h('p', { class: 'discreto', text: 'Carregando ficha…' }));
    const carregar = () => lerPrivado(app.ctx.db, s.colecao, publico!.id)
      .then((priv) => montar({ ...publico!, ...(priv ?? {}) }, !!priv))
      .catch((e) => area.replaceChildren(caixaErro(e, carregar)));
    carregar();
  };
}

/** Cadastro completo (lista + edição) numa rota só. */
export function telaCadastro(s: Schema, rota: string): Tela {
  const lista = telaLista(s, rota);
  const edicao = telaEdicao(s, rota);
  return (area, app, id) => (id ? edicao(area, app, id) : lista(area, app));
}
