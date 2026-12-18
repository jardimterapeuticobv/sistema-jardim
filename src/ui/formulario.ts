// Formulário gerado a partir do schema. Nenhum formulário é escrito à mão.
import { visivel, type Campo, type Dados, type Erros, type Schema } from '../dominio/schema';
import { formatarCnpj, formatarCpf } from '../dominio/documentos';
import { ErroValidacao } from '../dados/repositorio';
import { h } from './dom';
import { mensagemDeErro } from './erros';

export interface OpcoesFormulario {
  criando: boolean;
  aoSalvar: (dados: Dados) => Promise<void>;
  aoCancelar?: () => void;
  /** Botões extras no rodapé (ex.: Inativar). */
  extras?: HTMLElement[];
}

export function formulario(s: Schema, inicial: Dados, op: OpcoesFormulario): HTMLFormElement {
  const valores: Dados = { ...inicial };
  const linhas = new Map<string, { caixa: HTMLElement; erro: HTMLElement }>();
  const erroGeral = h('p', { class: 'erro' });

  const atualizarVisiveis = () => {
    for (const c of s.campos) linhas.get(c.nome)!.caixa.hidden = !visivel(c, valores);
  };
  const mostrarErros = (erros: Erros) => {
    for (const [nome, l] of linhas) l.erro.textContent = erros[nome] ?? '';
    const primeiro = s.campos.find((c) => erros[c.nome]);
    if (primeiro) linhas.get(primeiro.nome)!.caixa.querySelector<HTMLElement>('input,select,textarea')?.focus();
  };

  // Campos, agrupados em fieldsets quando o schema define grupos.
  const corpo = h('div', { class: 'campos' });
  let grupoAtual: string | undefined;
  let destino: HTMLElement = corpo;
  for (const c of s.campos) {
    if (c.grupo !== grupoAtual) {
      grupoAtual = c.grupo;
      destino = c.grupo ? h('fieldset', {}, h('legend', { text: c.grupo })) : corpo;
      if (c.grupo) corpo.append(destino);
    }
    const erro = h('span', { class: 'erro-campo', attrs: { 'aria-live': 'polite' } });
    const bloqueado = !op.criando && !!c.fixoAposCriar;
    const entrada = criarEntrada(c, valores[c.nome], bloqueado, (v) => {
      valores[c.nome] = v;
      erro.textContent = '';
      atualizarVisiveis();
    });
    const rotulo = c.rotulo + (c.obrigatorio ? ' *' : '');
    const caixa = c.tipo === 'booleano'
      ? h('label', { class: 'campo campo-check' }, entrada, h('span', { text: rotulo }), erro)
      : h('label', { class: 'campo' }, h('span', { class: 'rotulo', text: rotulo }), entrada,
          c.ajuda ? h('small', { class: 'discreto', text: c.ajuda }) : null, erro);
    linhas.set(c.nome, { caixa, erro });
    destino.append(caixa);
  }
  atualizarVisiveis();

  const salvar = h('button', { class: 'botao', type: 'submit', text: 'Salvar' });
  const form = h('form', { class: 'formulario', noValidate: true,
    on: {
      submit: async (e) => {
        e.preventDefault();
        erroGeral.textContent = '';
        salvar.disabled = true;
        salvar.textContent = 'Salvando…';
        try {
          await op.aoSalvar(valores);
        } catch (err) {
          if (err instanceof ErroValidacao) mostrarErros(err.erros);
          erroGeral.textContent = mensagemDeErro(err);
        } finally {
          salvar.disabled = false;
          salvar.textContent = 'Salvar';
        }
      },
    } },
    corpo,
    erroGeral,
    h('div', { class: 'acoes' },
      salvar,
      op.aoCancelar ? h('button', { class: 'botao secundario', type: 'button', text: 'Cancelar', on: { click: op.aoCancelar } }) : null,
      ...(op.extras ?? []),
    ),
  );
  return form;
}

function criarEntrada(c: Campo, valor: unknown, bloqueado: boolean, mudou: (v: unknown) => void): HTMLElement {
  const texto = (tipo: string, extra: Record<string, unknown> = {}) => {
    const i = h('input', { type: tipo, name: c.nome, value: valor == null ? '' : String(valor), disabled: bloqueado, ...extra });
    i.addEventListener('input', () => mudou(i.value));
    return i;
  };
  switch (c.tipo) {
    case 'textoLongo': {
      const t = h('textarea', { name: c.nome, rows: 3, value: valor == null ? '' : String(valor), disabled: bloqueado });
      t.addEventListener('input', () => mudou(t.value));
      return t;
    }
    case 'numero': return texto('number', { step: 'any', min: c.min, max: c.max, inputMode: 'decimal' });
    case 'data': return texto('date');
    case 'hora': return texto('time', { step: 900 });
    case 'email': return texto('email', { autocomplete: 'off' });
    case 'telefone': return texto('tel', { inputMode: 'tel' });
    case 'cor': return texto('color', { value: valor == null ? '#7a9e7e' : String(valor) });
    case 'cpf': {
      const i = texto('text', { inputMode: 'numeric', value: valor ? formatarCpf(String(valor)) : '' });
      i.addEventListener('blur', () => { i.value = formatarCpf(i.value); });
      return i;
    }
    case 'cnpj': {
      const i = texto('text', { inputMode: 'numeric', value: valor ? formatarCnpj(String(valor)) : '' });
      i.addEventListener('blur', () => { i.value = formatarCnpj(i.value); });
      return i;
    }
    case 'booleano': {
      const i = h('input', { type: 'checkbox', name: c.nome, checked: valor === true, disabled: bloqueado });
      i.addEventListener('change', () => mudou(i.checked));
      return i;
    }
    case 'selecao': {
      const sel = h('select', { name: c.nome, disabled: bloqueado },
        h('option', { value: '', text: 'Selecione…' }),
        ...(c.opcoes ?? []).map((o) => h('option', { value: o.valor, text: o.rotulo, selected: o.valor === valor })),
      );
      sel.addEventListener('change', () => mudou(sel.value));
      return sel;
    }
    case 'multipla': {
      const marcados = new Set(Array.isArray(valor) ? (valor as string[]) : []);
      return h('div', { class: 'multipla' }, ...(c.opcoes ?? []).map((o) => {
        const i = h('input', { type: 'checkbox', value: o.valor, checked: marcados.has(o.valor), disabled: bloqueado });
        i.addEventListener('change', () => {
          if (i.checked) marcados.add(o.valor); else marcados.delete(o.valor);
          mudou([...marcados]);
        });
        return h('label', { class: 'campo-check' }, i, h('span', { text: o.rotulo }));
      }));
    }
    default: return texto('text');
  }
}
