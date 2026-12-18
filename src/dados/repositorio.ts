// Gravação de cadastros com auditoria obrigatória.
// Cada gravação vai num único lote (batch): o registro (+ ficha privada, se houver)
// + a linha de auditoria. As Rules exigem a linha (campo ultimaAuditoria); sem ela, recusam.

import {
  collection, doc, getDoc, serverTimestamp, writeBatch, type Firestore,
} from 'firebase/firestore';
import { isoManaus } from '../dominio/horario';
import {
  diferencas, normalizar, separarPrivados, temPrivados, validar, type Dados, type Erros, type Schema,
} from '../dominio/schema';

export interface Contexto { db: Firestore; uid: string; email: string }

export type Acao = 'CRIAR' | 'EDITAR' | 'INATIVAR' | 'REATIVAR' | 'UPLOAD' | 'VER';

export class ErroValidacao extends Error {
  constructor(public erros: Erros) { super('Confira os campos destacados.'); }
}

/** Ficha privada fica sempre neste documento. */
export const caminhoPrivado = (colecao: string, id: string) => `${colecao}/${id}/privado/ficha`;

/** Novo id gerado no aparelho (permite enviar foto antes de salvar o cadastro). */
export const novoId = (db: Firestore, colecao: string): string => doc(collection(db, colecao)).id;

/** Lê a ficha privada (só ADMIN). Devolve null se não existir. */
export async function lerPrivado(db: Firestore, colecao: string, id: string): Promise<Dados | null> {
  const s = await getDoc(doc(db, caminhoPrivado(colecao, id)));
  return s.exists() ? s.data() : null;
}

export interface OpcoesSalvar {
  /** A ficha privada já existe? (edição de funcionário) */
  privadoExiste?: boolean;
}

/** Cria (atual = null) ou edita um registro. Retorna o id. */
export async function salvar(
  ctx: Contexto, s: Schema, id: string | null, entrada: Dados, atual: Dados | null, op: OpcoesSalvar = {},
): Promise<string> {
  const dados = normalizar(s, entrada);
  const erros = validar(s, dados, { hoje: isoManaus(Date.now()) });
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  // Campos fixos (ex.: e-mail do usuário) não mudam depois de criados.
  if (atual) for (const c of s.campos) if (c.fixoAposCriar) dados[c.nome] = atual[c.nome] ?? null;

  const ref = id ? doc(ctx.db, s.colecao, id)
    : s.idDe ? doc(ctx.db, s.colecao, s.idDe(dados))
    : doc(collection(ctx.db, s.colecao));
  const mudancas = diferencas(s, atual, dados);
  const derivados = s.derivados?.(dados) ?? {};
  if (atual && mudancas.length === 0 && Object.entries(derivados).every(([k, v]) => atual[k] === v)) return ref.id;

  const lote = writeBatch(ctx.db);
  const aud = doc(collection(ctx.db, 'auditoria'));
  lote.set(aud, linhaAuditoria(ctx, atual ? 'EDITAR' : 'CRIAR', s.colecao, ref.id, s.rotulo(dados), mudancas));
  const carimbo = { atualizadoEm: serverTimestamp(), atualizadoPor: ctx.uid, ultimaAuditoria: aud.id };
  const criacao = { ativo: true, criadoEm: serverTimestamp(), criadoPor: ctx.uid };

  const { publico, privado } = temPrivados(s) ? separarPrivados(s, dados) : { publico: dados, privado: null };
  if (atual) lote.update(ref, { ...publico, ...derivados, ...carimbo });
  else lote.set(ref, { ...publico, ...derivados, ...carimbo, ...criacao });

  if (privado) {
    const refPriv = doc(ctx.db, caminhoPrivado(s.colecao, ref.id));
    if (atual && op.privadoExiste) lote.update(refPriv, { ...privado, ...carimbo });
    else lote.set(refPriv, { ...privado, ...carimbo, ...criacao });
  }
  await lote.commit();
  return ref.id;
}

/** Exclusão lógica (ativo = false) ou reativação. */
export async function definirAtivo(ctx: Contexto, s: Schema, id: string, atual: Dados, ativo: boolean): Promise<void> {
  const lote = writeBatch(ctx.db);
  const aud = doc(collection(ctx.db, 'auditoria'));
  lote.set(aud, linhaAuditoria(ctx, ativo ? 'REATIVAR' : 'INATIVAR', s.colecao, id, s.rotulo(atual), []));
  lote.update(doc(ctx.db, s.colecao, id), {
    ativo, atualizadoEm: serverTimestamp(), atualizadoPor: ctx.uid, ultimaAuditoria: aud.id,
  });
  await lote.commit();
}

/** Registro avulso (upload, visualização de documento). */
export async function registrar(ctx: Contexto, acao: Acao, colecao: string, docId: string, resumo: string): Promise<void> {
  const lote = writeBatch(ctx.db);
  lote.set(doc(collection(ctx.db, 'auditoria')), linhaAuditoria(ctx, acao, colecao, docId, resumo, []));
  await lote.commit();
}

function linhaAuditoria(ctx: Contexto, acao: Acao, colecao: string, docId: string, resumo: string, mudancas: unknown[]) {
  return { acao, colecao, docId, resumo, mudancas, autor: ctx.uid, autorEmail: ctx.email, em: serverTimestamp() };
}
