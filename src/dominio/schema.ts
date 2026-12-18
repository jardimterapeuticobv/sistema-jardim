// Motor de schema: cada entidade é descrita uma vez (campos, tipos, obrigatórios,
// opções, grupos, campos condicionais, listas). Daqui saem formulário, lista,
// validação e auditoria. Tudo aqui é puro (sem Firebase, sem DOM) e testado.

import { cnpjValido, cpfValido, somenteDigitos } from './documentos';

export type Dados = Record<string, unknown>;

export type TipoCampo =
  | 'texto' | 'textoLongo' | 'numero' | 'data' | 'hora' | 'email' | 'telefone'
  | 'cpf' | 'cnpj' | 'selecao' | 'multipla' | 'booleano' | 'cor'
  /** Um registro de outra coleção (guarda o id). */
  | 'referencia'
  /** Vários registros de outra coleção (guarda lista de ids). */
  | 'referencias'
  /** Lista de itens com os próprios campos (contatos, blocos de horário...). */
  | 'lista'
  /** Arquivo no Drive da clínica: guarda { fileId, nome, mime }. */
  | 'arquivo'
  /** Foto: como arquivo, mas reduzida no aparelho antes do envio. */
  | 'foto';

export interface Opcao { valor: string; rotulo: string }

export interface Arquivo { fileId: string; nome: string; mime: string }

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
  /** Mostrar na lista. */
  naLista?: boolean;
  /** Não pode mudar depois de criado (ex.: e-mail do usuário, que é o id). */
  fixoAposCriar?: boolean;
  /** Fica em {colecao}/{id}/privado/ficha (só ADMIN lê). */
  privado?: boolean;
  ajuda?: string;
  min?: number;
  max?: number;
  /** Número precisa ser múltiplo disto (ex.: duração em passos de 15 min). */
  multiplo?: number;
  /** referencia/referencias: coleção de origem. */
  colecao?: string;
  /** lista: campos de cada item, limites e nome do item ("Contato"). */
  itens?: Campo[];
  minItens?: number;
  maxItens?: number;
  rotuloItem?: string;
  /** arquivo/foto: subpasta dentro da pasta do registro (ex.: "Autorizados"). */
  subpasta?: string;
}

/** Informações de fora dos dados que as regras precisam (data de hoje em Manaus). */
export interface ContextoValidacao { hoje: string }

export interface Schema {
  colecao: string;
  titulo: string;
  tituloPlural: string;
  campos: Campo[];
  /** Nome curto do registro, para listas e auditoria. */
  rotulo: (d: Dados) => string;
  /** Id escolhido a partir dos dados (ex.: e-mail). Sem isto, o Firestore gera. */
  idDe?: (d: Dados) => string;
  /** Quem cria/edita: só ADMIN (padrão) ou a equipe toda. */
  escrita?: 'ADMIN' | 'EQUIPE';
  /** Regras que envolvem vários campos. Devolve { caminho: mensagem }. */
  regras?: (d: Dados, ctx: ContextoValidacao) => Erros;
  /** Campos públicos calculados ao salvar (ex.: dia e mês do aniversário, vindos da ficha privada). */
  derivados?: (d: Dados) => Dados;
  /** Pasta do registro no Drive, a partir da raiz (ex.: "Pacientes/Ana - ab12cd"). */
  pastaDrive?: (d: Dados, id: string) => string;
}

export type Erros = Record<string, string>;

export const visivel = (c: Campo, d: Dados): boolean => !c.visivelSe || c.visivelSe(d);

const vazio = (v: unknown): boolean =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

function normalizarValor(c: Campo, bruto: unknown): unknown {
  let v = typeof bruto === 'string' ? bruto.trim() : bruto;
  switch (c.tipo) {
    case 'cpf': case 'cnpj': case 'telefone':
      v = typeof v === 'string' ? somenteDigitos(v) : v; break;
    case 'email':
      v = typeof v === 'string' ? v.toLowerCase() : v; break;
    case 'numero':
      v = v === '' || v === undefined || v === null ? null : Number(String(v).replace(',', '.')); break;
    case 'booleano':
      return v === true;
    case 'multipla': case 'referencias':
      return Array.isArray(v) ? v.filter((x) => x !== '' && x !== null) : [];
    case 'lista':
      return Array.isArray(v) ? v.map((item) => normalizarCampos(c.itens ?? [], (item ?? {}) as Dados)) : [];
    case 'arquivo': case 'foto':
      return v && typeof v === 'object' && (v as Arquivo).fileId ? v : null;
  }
  return vazio(v) ? null : v;
}

function normalizarCampos(campos: Campo[], entrada: Dados): Dados {
  const saida: Dados = {};
  for (const c of campos) saida[c.nome] = visivel(c, entrada) ? normalizarValor(c, entrada[c.nome]) : null;
  return saida;
}

/** Limpa os dados conforme o schema: tira espaços, guarda só dígitos em CPF/CNPJ/telefone,
 *  converte números, e zera campos ocultos (condição falsa) para não gravar lixo. */
export const normalizar = (s: Schema, entrada: Dados): Dados => normalizarCampos(s.campos, entrada);

function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function validarCampos(campos: Campo[], d: Dados, prefixo: string, erros: Erros): void {
  for (const c of campos) {
    if (!visivel(c, d)) continue;
    const chave = prefixo + c.nome;
    const v = d[c.nome];
    if (c.tipo === 'lista') {
      const itens = (Array.isArray(v) ? v : []) as Dados[];
      if (c.obrigatorio && itens.length === 0) erros[chave] = 'Inclua pelo menos um item.';
      else if (c.minItens !== undefined && itens.length < c.minItens) erros[chave] = `Inclua pelo menos ${c.minItens}.`;
      else if (c.maxItens !== undefined && itens.length > c.maxItens) erros[chave] = `No máximo ${c.maxItens}.`;
      itens.forEach((item, i) => validarCampos(c.itens ?? [], item, `${chave}.${i}.`, erros));
      continue;
    }
    if (vazio(v)) {
      if (c.obrigatorio) erros[chave] = c.tipo === 'arquivo' || c.tipo === 'foto' ? 'Envie o arquivo.' : 'Preencha este campo.';
      continue;
    }
    const txt = String(v);
    switch (c.tipo) {
      case 'cpf': if (!cpfValido(txt)) erros[chave] = 'CPF inválido.'; break;
      case 'cnpj': if (!cnpjValido(txt)) erros[chave] = 'CNPJ inválido.'; break;
      case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt)) erros[chave] = 'E-mail inválido.'; break;
      case 'telefone': if (txt.length < 10 || txt.length > 11) erros[chave] = 'Telefone com DDD (10 ou 11 dígitos).'; break;
      case 'data': if (!dataValida(txt)) erros[chave] = 'Data inválida.'; break;
      case 'hora': if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(txt)) erros[chave] = 'Hora inválida.'; break;
      case 'cor': if (!/^#[0-9a-f]{6}$/i.test(txt)) erros[chave] = 'Cor inválida.'; break;
      case 'numero': {
        const n = Number(v);
        if (!Number.isFinite(n)) erros[chave] = 'Número inválido.';
        else if (c.min !== undefined && n < c.min) erros[chave] = `Mínimo: ${c.min}.`;
        else if (c.max !== undefined && n > c.max) erros[chave] = `Máximo: ${c.max}.`;
        else if (c.multiplo && n % c.multiplo !== 0) erros[chave] = `Use múltiplos de ${c.multiplo}.`;
        break;
      }
      case 'selecao':
        if (c.opcoes && !c.opcoes.some((o) => o.valor === txt)) erros[chave] = 'Opção inválida.';
        break;
      case 'multipla':
        if (c.opcoes && !(v as unknown[]).every((x) => c.opcoes!.some((o) => o.valor === x))) erros[chave] = 'Opção inválida.';
        break;
    }
  }
}

/** Valida dados JÁ normalizados. Devolve { campo: mensagem }; vazio = tudo certo.
 *  Erros dentro de listas usam o caminho "contatos.0.nome". */
export function validar(s: Schema, d: Dados, ctx: ContextoValidacao = { hoje: '1970-01-01' }): Erros {
  const erros: Erros = {};
  validarCampos(s.campos, d, '', erros);
  if (s.regras) for (const [k, m] of Object.entries(s.regras(d, ctx))) if (!erros[k]) erros[k] = m;
  return erros;
}

export interface Mudanca { campo: string; rotulo: string; de: unknown; para: unknown }

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Diferenças entre duas versões, para a auditoria. Campos sensíveis viram "(alterado)";
 *  listas aparecem resumidas pela quantidade de itens; arquivos, pelo nome. */
export function diferencas(s: Schema, antes: Dados | null, depois: Dados): Mudanca[] {
  const lista: Mudanca[] = [];
  for (const c of s.campos) {
    const de = antes ? antes[c.nome] ?? null : null;
    const para = depois[c.nome] ?? null;
    if (igual(de, para)) continue;
    if (c.sensivel) {
      lista.push({ campo: c.nome, rotulo: c.rotulo, de: de === null ? null : '(oculto)', para: para === null ? null : '(alterado)' });
    } else if (c.tipo === 'lista') {
      const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
      lista.push({ campo: c.nome, rotulo: c.rotulo, de: `${n(de)} item(ns)`, para: `${n(para)} item(ns) (alterado)` });
    } else if (c.tipo === 'arquivo' || c.tipo === 'foto') {
      lista.push({ campo: c.nome, rotulo: c.rotulo, de: (de as Arquivo | null)?.nome ?? null, para: (para as Arquivo | null)?.nome ?? null });
    } else {
      lista.push({ campo: c.nome, rotulo: c.rotulo, de, para });
    }
  }
  return lista;
}

/** Texto de exibição de um valor (listas e auditoria). Referências mostram o id;
 *  a tela troca pelo nome usando o cache. */
export function exibir(c: Campo, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (c.tipo === 'booleano') return v === true || v === 'true' ? 'Sim' : 'Não';
  if (c.tipo === 'selecao') return c.opcoes?.find((o) => o.valor === v)?.rotulo ?? String(v);
  if (c.tipo === 'multipla' && Array.isArray(v))
    return v.map((x) => c.opcoes?.find((o) => o.valor === x)?.rotulo ?? String(x)).join(', ') || '—';
  if (c.tipo === 'data' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [a, m, d] = v.split('-');
    return `${d}/${m}/${a}`;
  }
  if (c.tipo === 'lista' && Array.isArray(v)) return `${v.length} item(ns)`;
  if ((c.tipo === 'arquivo' || c.tipo === 'foto') && typeof v === 'object') return (v as Arquivo).nome ?? 'arquivo';
  if (c.tipo === 'numero' && c.nome.toLowerCase().includes('valor') && typeof v === 'number')
    return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return String(v);
}

/** Separa os campos privados (ficha só do ADMIN) dos públicos. */
export function separarPrivados(s: Schema, d: Dados): { publico: Dados; privado: Dados } {
  const publico: Dados = {};
  const privado: Dados = {};
  for (const c of s.campos) (c.privado ? privado : publico)[c.nome] = d[c.nome] ?? null;
  return { publico, privado };
}

export const temPrivados = (s: Schema): boolean => s.campos.some((c) => c.privado);
