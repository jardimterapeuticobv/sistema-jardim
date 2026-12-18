// Formulário gerado a partir do schema. Nenhum formulário é escrito à mão.
// O estado fica em "valores"; ao incluir/remover itens de lista, o corpo é redesenhado.
import { visivel, type Arquivo, type Campo, type Dados, type Erros, type Opcao, type Schema } from '../dominio/schema';
import { formatarCnpj, formatarCpf } from '../dominio/documentos';
import { ErroValidacao } from '../dados/repositorio';
import { h } from './dom';
import { aviso, mensagemDeErro } from './erros';

export interface OpcoesFormulario {
  criando: boolean;
  aoSalvar: (dados: Dados) => Promise<void>;
  aoCancelar?: () => void;
  /** Botões extras no rodapé (ex.: Inativar). */
  extras?: HTMLElement[];
  /** Só visualizar (ex.: SECRETARIA vendo um cadastro-base). */
  somenteLeitura?: boolean;
  /** Mostrar campos privados (só ADMIN). */
  mostrarPrivados?: boolean;
  /** Opções de um campo referência (registros ativos da coleção). */
  opcoesDe?: (colecao: string) => Opcao[];
  /** Envia o arquivo escolhido e devolve o que gravar no campo. "registro" = dados do formulário todo. */
  enviar?: (campo: Campo, arquivo: File, registro: Dados) => Promise<Arquivo>;
  /** Chamado a cada mudança (dados = item da lista ou o formulário). Devolva true para redesenhar. */
  aoMudar?: (campo: Campo, dados: Dados) => boolean | void;
  /** Conteúdo calculado abaixo dos campos (ex.: total do orçamento). */
  rodape?: (valores: Dados) => HTMLElement;
  /** Abre um arquivo já enviado. */
  abrir?: (a: Arquivo) => Promise<void>;
}

interface Linha { campo: Campo; dados: Dados; caixa: HTMLElement; erro: HTMLElement; foco: () => HTMLElement | null }

export function formulario(s: Schema, inicial: Dados, op: OpcoesFormulario): HTMLFormElement {
  const valores: Dados = structuredClone(inicial);
  let erros: Erros = {};
  let linhas = new Map<string, Linha>();
  const corpo = h('div', { class: 'campos' });
  const erroGeral = h('p', { class: 'erro', attrs: { role: 'alert' } });
  const ro = !!op.somenteLeitura;
  const rodape = h('div', {});
  const atualizarRodape = () => { if (op.rodape) rodape.replaceChildren(op.rodape(valores)); };

  const atualizarVisiveis = () => { for (const l of linhas.values()) l.caixa.hidden = !visivel(l.campo, l.dados); };

  const desenhar = () => {
    linhas = new Map();
    corpo.replaceChildren(...blocos(s.campos.filter((c) => op.mostrarPrivados || !c.privado), valores, ''));
    for (const [k, l] of linhas) l.erro.textContent = erros[k] ?? '';
    atualizarVisiveis();
    atualizarRodape();
  };

  /** Monta os campos; agrupa em fieldsets quando há "grupo". */
  function blocos(campos: Campo[], dados: Dados, prefixo: string): HTMLElement[] {
    const saida: HTMLElement[] = [];
    let grupoAtual: string | undefined;
    let destino: HTMLElement | null = null;
    for (const c of campos) {
      if (c.grupo !== grupoAtual || !destino) {
        grupoAtual = c.grupo;
        destino = c.grupo ? h('fieldset', {}, h('legend', { text: c.grupo })) : h('div', { class: 'campos' });
        saida.push(destino);
      }
      destino.append(linha(c, dados, prefixo + c.nome));
    }
    return saida;
  }

  function linha(c: Campo, dados: Dados, chave: string): HTMLElement {
    const erro = h('span', { class: 'erro-campo', attrs: { 'aria-live': 'polite' } });
    const rotulo = c.rotulo + (c.obrigatorio && !ro ? ' *' : '');
    const mudou = (v: unknown) => { dados[c.nome] = v; delete erros[chave]; erro.textContent = ''; atualizarVisiveis();
      if (op.aoMudar?.(c, dados)) desenhar(); else atualizarRodape(); };
    const bloqueado = ro || (!op.criando && !!c.fixoAposCriar);
    const ajuda = c.ajuda && !ro ? h('small', { class: 'discreto', text: c.ajuda }) : null;

    let caixa: HTMLElement;
    if (c.tipo === 'booleano') {
      const i = h('input', { type: 'checkbox', name: chave, checked: dados[c.nome] === true, disabled: bloqueado });
      i.addEventListener('change', () => mudou(i.checked));
      caixa = h('label', { class: 'campo campo-check' }, i, h('span', { text: rotulo }), ajuda, erro);
    } else if (c.tipo === 'lista') {
      caixa = h('div', { class: 'campo' }, h('span', { class: 'rotulo', text: rotulo }), ajuda, listaDeItens(c, dados, chave), erro);
    } else if (c.tipo === 'referencias' || c.tipo === 'multipla') {
      caixa = h('div', { class: 'campo', attrs: { role: 'group', 'aria-label': c.rotulo } },
        h('span', { class: 'rotulo', text: rotulo }), marcadores(c, dados, bloqueado, mudou), ajuda, erro);
    } else if (c.tipo === 'arquivo' || c.tipo === 'foto') {
      caixa = h('div', { class: 'campo' }, h('span', { class: 'rotulo', text: rotulo }), campoArquivo(c, dados, bloqueado, mudou), ajuda, erro);
    } else {
      caixa = h('label', { class: 'campo' }, h('span', { class: 'rotulo', text: rotulo }), entrada(c, dados[c.nome], bloqueado, mudou), ajuda, erro);
    }
    linhas.set(chave, { campo: c, dados, caixa, erro, foco: () => caixa.querySelector('input,select,textarea,button') });
    return caixa;
  }

  function listaDeItens(c: Campo, dados: Dados, chave: string): HTMLElement {
    if (!Array.isArray(dados[c.nome])) dados[c.nome] = [];
    const itens = dados[c.nome] as Dados[];
    const nomeItem = c.rotuloItem ?? 'Item';
    return h('div', { class: 'lista-itens' },
      ...itens.map((item, i) => h('div', { class: 'item' },
        h('div', { class: 'item-topo' },
          h('strong', { text: `${nomeItem} ${i + 1}` }),
          ro ? null : h('button', { type: 'button', class: 'botao-link', text: 'Remover',
            on: { click: () => { itens.splice(i, 1); erros = {}; desenhar(); } } })),
        ...blocos(c.itens ?? [], item, `${chave}.${i}.`))),
      itens.length === 0 ? h('p', { class: 'discreto', text: 'Nenhum.' }) : null,
      ro || (c.maxItens !== undefined && itens.length >= c.maxItens) ? null
        : h('button', { type: 'button', class: 'botao secundario', text: `+ ${nomeItem}`,
          on: { click: () => { itens.push({}); desenhar(); } } }),
    );
  }

  function marcadores(c: Campo, dados: Dados, bloqueado: boolean, mudou: (v: unknown) => void): HTMLElement {
    const marcados = new Set(Array.isArray(dados[c.nome]) ? (dados[c.nome] as string[]) : []);
    const opcoes = c.tipo === 'referencias' ? comAtuais(op.opcoesDe?.(c.colecao!) ?? [], [...marcados]) : c.opcoes ?? [];
    if (!opcoes.length) return h('p', { class: 'discreto', text: 'Nenhuma opção cadastrada ainda.' });
    return h('div', { class: 'multipla' }, ...opcoes.map((o) => {
      const i = h('input', { type: 'checkbox', value: o.valor, checked: marcados.has(o.valor), disabled: bloqueado });
      i.addEventListener('change', () => {
        if (i.checked) marcados.add(o.valor); else marcados.delete(o.valor);
        mudou([...marcados]);
      });
      return h('label', { class: 'campo-check' }, i, h('span', { text: o.rotulo }));
    }));
  }

  function campoArquivo(c: Campo, dados: Dados, bloqueado: boolean, mudou: (v: unknown) => void): HTMLElement {
    const atual = dados[c.nome] as Arquivo | null | undefined;
    const status = h('span', { class: 'discreto', text: atual ? atual.nome : 'Nenhum arquivo.' });
    const escolher = h('input', {
      type: 'file', hidden: true,
      accept: c.tipo === 'foto' ? 'image/*' : 'application/pdf,image/jpeg,image/png',
    });
    escolher.addEventListener('change', async () => {
      const f = escolher.files?.[0];
      if (!f || !op.enviar) return;
      status.textContent = 'Enviando…';
      try {
        mudou(await op.enviar(c, f, valores));
        desenhar();
      } catch (e) {
        status.textContent = mensagemDeErro(e);
      }
    });
    return h('div', { class: 'arquivo' },
      status,
      atual && op.abrir ? h('button', { type: 'button', class: 'botao-link', text: 'Abrir',
        on: { click: () => op.abrir!(atual).catch((e) => aviso(mensagemDeErro(e))) } }) : null,
      bloqueado || !op.enviar ? null : h('button', { type: 'button', class: 'botao secundario',
        text: atual ? 'Trocar' : c.tipo === 'foto' ? 'Tirar/enviar foto' : 'Enviar arquivo', on: { click: () => escolher.click() } }),
      bloqueado || !atual ? null : h('button', { type: 'button', class: 'botao-link', text: 'Remover',
        on: { click: () => { mudou(null); desenhar(); } } }),
      escolher,
    );
  }

  function entrada(c: Campo, valor: unknown, bloqueado: boolean, mudou: (v: unknown) => void): HTMLElement {
    const texto = (tipo: string, extra: Record<string, unknown> = {}) => {
      const i = h('input', { type: tipo, value: valor == null ? '' : String(valor), disabled: bloqueado, ...extra });
      i.addEventListener('input', () => mudou(i.value));
      return i;
    };
    switch (c.tipo) {
      case 'textoLongo': {
        const t = h('textarea', { rows: 3, value: valor == null ? '' : String(valor), disabled: bloqueado });
        t.addEventListener('input', () => mudou(t.value));
        return t;
      }
      case 'numero': return texto('number', { step: c.multiplo ?? 'any', min: c.min, max: c.max, inputMode: 'decimal' });
      case 'data': return texto('date');
      case 'hora': return texto('time', { step: 900 });
      case 'email': return texto('email', { autocomplete: 'off' });
      case 'telefone': return texto('tel', { inputMode: 'tel' });
      case 'cor': {
        if (valor == null) mudou('#7a9e7e');
        return texto('color', { value: valor == null ? '#7a9e7e' : String(valor) });
      }
      case 'cpf': case 'cnpj': {
        const fmt = c.tipo === 'cpf' ? formatarCpf : formatarCnpj;
        const i = texto('text', { inputMode: 'numeric', value: valor ? fmt(String(valor)) : '' });
        i.addEventListener('blur', () => { i.value = fmt(i.value); });
        return i;
      }
      case 'selecao': case 'referencia': {
        const opcoes = c.tipo === 'referencia'
          ? comAtuais(op.opcoesDe?.(c.colecao!) ?? [], valor ? [String(valor)] : [])
          : c.opcoes ?? [];
        const sel = h('select', { disabled: bloqueado },
          h('option', { value: '', text: 'Selecione…' }),
          ...opcoes.map((o) => h('option', { value: o.valor, text: o.rotulo, selected: o.valor === valor })));
        sel.addEventListener('change', () => mudou(sel.value));
        return sel;
      }
      default: return texto('text');
    }
  }

  /** Mantém na lista um valor já gravado que não está mais ativo. */
  function comAtuais(opcoes: Opcao[], atuais: string[]): Opcao[] {
    const faltando = atuais.filter((v) => !opcoes.some((o) => o.valor === v));
    return [...opcoes, ...faltando.map((v) => ({ valor: v, rotulo: `${op.opcoesDe ? '(inativo)' : v}` }))];
  }

  desenhar();

  const salvar = h('button', { class: 'botao', type: 'submit', text: 'Salvar' });
  return h('form', { class: 'formulario', noValidate: true,
    on: {
      submit: async (e) => {
        e.preventDefault();
        if (ro) return;
        erroGeral.textContent = '';
        salvar.disabled = true;
        salvar.textContent = 'Salvando…';
        try {
          await op.aoSalvar(valores);
        } catch (err) {
          if (err instanceof ErroValidacao) {
            erros = err.erros;
            desenhar();
            // Erro de lista sem campo próprio (ex.: "contatos") também aparece.
            const primeiro = Object.keys(erros).map((k) => linhas.get(k)).find(Boolean);
            primeiro?.foco()?.focus();
          }
          erroGeral.textContent = mensagemDeErro(err);
        } finally {
          salvar.disabled = false;
          salvar.textContent = 'Salvar';
        }
      },
    } },
    corpo,
    rodape,
    erroGeral,
    h('div', { class: 'acoes' },
      ro ? null : salvar,
      op.aoCancelar ? h('button', { class: 'botao secundario', type: 'button', text: ro ? 'Voltar' : 'Cancelar', on: { click: op.aoCancelar } }) : null,
      ...(op.extras ?? []),
    ),
  );
}
