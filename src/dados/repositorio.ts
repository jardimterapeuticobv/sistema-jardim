// Gravação de cadastros com auditoria obrigatória.
// Cada gravação vai num único lote (batch): o registro + a linha de auditoria.
// As Rules exigem a linha de auditoria (campo ultimaAuditoria); sem ela, recusam.

import {
  collection, doc, serverTimestamp, writeBatch, type Firestore,
} from 'firebase/firestore';
import { diferencas, normalizar, validar, type Dados, type Erros, type Schema } from '../dominio/schema';

export interface Contexto { db: Firestore; uid: string; email: string }

export type Acao = 'CRIAR' | 'EDITAR' | 'INATIVAR' | 'REATIVAR' | 'UPLOAD' | 'VER';

export class ErroValidacao extends Error {
  constructor(public erros: Erros) { super('Confira os campos destacados.'); }
}

/** Cria (atual = null) ou edita um registro. Retorna o id. */
export async function salvar(ctx: Contexto, s: Schema, id: string | null, entrada: Dados, atual: Dados | null): Promise<string> {
  const dados = normalizar(s, entrada);
  const erros = validar(s, dados);
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  // Campos fixos (ex.: e-mail do usuário) não mudam depois de criados.
  if (atual) for (const c of s.campos) if (c.fixoAposCriar) dados[c.nome] = atual[c.nome] ?? null;

  const ref = id ? doc(ctx.db, s.colecao, id)
    : s.idDe ? doc(ctx.db, s.colecao, s.idDe(dados))
    : doc(collection(ctx.db, s.colecao));
  const mudancas = diferencas(s, atual, dados);
  if (atual && mudancas.length === 0) return ref.id;

  const lote = writeBatch(ctx.db);
  const aud = doc(collection(ctx.db, 'auditoria'));
  lote.set(aud, linhaAuditoria(ctx, atual ? 'EDITAR' : 'CRIAR', s.colecao, ref.id, s.rotulo(dados), mudancas));
  const carimbo = { atualizadoEm: serverTimestamp(), atualizadoPor: ctx.uid, ultimaAuditoria: aud.id };
  if (atual) lote.update(ref, { ...dados, ...carimbo });
  else lote.set(ref, { ...dados, ...carimbo, ativo: true, criadoEm: serverTimestamp(), criadoPor: ctx.uid });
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
