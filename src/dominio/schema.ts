// Motor de schema: cada entidade é descrita uma vez (campos, tipos, obrigatórios,
// opções, grupos, campos condicionais). Daqui saem formulário, lista, validação e
// auditoria. Tudo aqui é puro (sem Firebase, sem DOM) e testado.

import { cnpjValido, cpfValido, somenteDigitos } from './documentos';

export type Dados = Record<string, unknown>;

export type TipoCampo =
  | 'texto' | 'textoLongo' | 'numero' | 'data' | 'hora' | 'email' | 'telefone'
  | 'cpf' | 'cnpj' | 'selecao' | 'multipla' | 'booleano' | 'cor';

export interface Opcao { valor: string; rotulo: string }

export interface Campo {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  opcoes?: Opcao[];
  grupo?: string;
  /** Campo condicional: só aparece (e só é validado/gravado) se retornar true. */
  visivelSe?: (dados: Dados) => boolean;
  /** Valor não aparece na auditoria (ex.: CPF). */
  sensivel?: boolean;
  /** Mostrar como coluna na lista. */
  naLista?: boolean;
  /** Não pode mudar depois de criado (ex.: e-mail do usuário, que é o id). */
  fixoAposCriar?: boolean;
  ajuda?: string;
  min?: number;
  max?: number;
}

export interface Schema {
  colecao: string;
  titulo: string;
  tituloPlural: string;
  campos: Campo[];
  /** Nome curto do registro, para listas e auditoria. */
  rotulo: (d: Dados) => string;
  /** Id escolhido a partir dos dados (ex.: e-mail). Sem isto, o Firestore gera. */
  idDe?: (d: Dados) => string;
}

export type Erros = Record<string, string>;

export const visivel = (c: Campo, d: Dados): boolean => !c.visivelSe || c.visivelSe(d);

const vazio = (v: unknown): boolean =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Limpa os dados conforme o schema: tira espaços, guarda só dígitos em CPF/CNPJ/telefone,
 *  converte números, e zera campos ocultos (condição falsa) para não gravar lixo. */
export function normalizar(s: Schema, entrada: Dados): Dados {
  const saida: Dados = {};
  for (const c of s.campos) {
    let v = entrada[c.nome];
    if (!visivel(c, entrada)) { saida[c.nome] = null; continue; }
    if (typeof v === 'string') v = v.trim();
    switch (c.tipo) {
      case 'cpf': case 'cnpj': case 'telefone':
        v = typeof v === 'string' ? somenteDigitos(v) : v; break;
      case 'email':
        v = typeof v === 'string' ? v.toLowerCase() : v; break;
      case 'numero':
        v = v === '' || v === undefined || v === null ? null : Number(String(v).replace(',', '.')); break;
      case 'booleano':
        v = v === true; break;
      case 'multipla':
        v = Array.isArray(v) ? v : []; break;
    }
    saida[c.nome] = vazio(v) && c.tipo !== 'booleano' && c.tipo !== 'multipla' ? null : v;
  }
  return saida;
}

function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Valida dados JÁ normalizados. Devolve { campo: mensagem }; vazio = tudo certo. */
export function validar(s: Schema, d: Dados): Erros {
  const erros: Erros = {};
  for (const c of s.campos) {
    if (!visivel(c, d)) continue;
    const v = d[c.nome];
    if (vazio(v)) {
      if (c.obrigatorio) erros[c.nome] = 'Preencha este campo.';
      continue;
    }
    const txt = String(v);
    switch (c.tipo) {
      case 'cpf': if (!cpfValido(txt)) erros[c.nome] = 'CPF inválido.'; break;
      case 'cnpj': if (!cnpjValido(txt)) erros[c.nome] = 'CNPJ inválido.'; break;
      case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt)) erros[c.nome] = 'E-mail inválido.'; break;
      case 'telefone': if (txt.length < 10 || txt.length > 11) erros[c.nome] = 'Telefone com DDD (10 ou 11 dígitos).'; break;
      case 'data': if (!dataValida(txt)) erros[c.nome] = 'Data inválida.'; break;
      case 'hora': if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(txt)) erros[c.nome] = 'Hora inválida.'; break;
      case 'cor': if (!/^#[0-9a-f]{6}$/i.test(txt)) erros[c.nome] = 'Cor inválida.'; break;
      case 'numero': {
        const n = Number(v);
        if (!Number.isFinite(n)) erros[c.nome] = 'Número inválido.';
        else if (c.min !== undefined && n < c.min) erros[c.nome] = `Mínimo: ${c.min}.`;
        else if (c.max !== undefined && n > c.max) erros[c.nome] = `Máximo: ${c.max}.`;
        break;
      }
      case 'selecao':
        if (c.opcoes && !c.opcoes.some((o) => o.valor === txt)) erros[c.nome] = 'Opção inválida.';
        break;
      case 'multipla':
        if (c.opcoes && !(v as unknown[]).every((x) => c.opcoes!.some((o) => o.valor === x))) erros[c.nome] = 'Opção inválida.';
        break;
    }
  }
  return erros;
}

export interface Mudanca { campo: string; rotulo: string; de: unknown; para: unknown }

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Diferenças entre duas versões, para a auditoria. Campos sensíveis viram "(alterado)". */
export function diferencas(s: Schema, antes: Dados | null, depois: Dados): Mudanca[] {
  const lista: Mudanca[] = [];
  for (const c of s.campos) {
    const de = antes ? antes[c.nome] ?? null : null;
    const para = depois[c.nome] ?? null;
    if (igual(de, para)) continue;
    lista.push(c.sensivel
      ? { campo: c.nome, rotulo: c.rotulo, de: de === null ? null : '(oculto)', para: para === null ? null : '(alterado)' }
      : { campo: c.nome, rotulo: c.rotulo, de, para });
  }
  return lista;
}

/** Texto de exibição de um valor (listas e auditoria). */
export function exibir(c: Campo, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (c.tipo === 'booleano') return v ? 'Sim' : 'Não';
  if (c.tipo === 'selecao') return c.opcoes?.find((o) => o.valor === v)?.rotulo ?? String(v);
  if (c.tipo === 'multipla' && Array.isArray(v))
    return v.map((x) => c.opcoes?.find((o) => o.valor === x)?.rotulo ?? String(x)).join(', ') || '—';
  if (c.tipo === 'data' && typeof v === 'string') {
    const [a, m, d] = v.split('-');
    return `${d}/${m}/${a}`;
  }
  return String(v);
}
