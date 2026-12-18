// Chamadas à ponte Apps Script (Drive, Agenda, e-mail), sempre com o token do Firebase.
import { PONTE_URL } from '../config';
import type { Arquivo } from '../dominio/schema';
import { auth } from './firebase';

async function chamar<T>(acao: string, dados: Record<string, unknown> = {}): Promise<T> {
  const u = auth.currentUser;
  if (!u) throw new Error('Entre de novo para continuar.');
  if (!navigator.onLine) throw new Error('Sem conexão: envio e abertura de arquivos precisam de internet.');
  // text/plain evita a pré-checagem CORS, que o Apps Script não responde.
  const r = await fetch(PONTE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ acao, idToken: await u.getIdToken(), ...dados }),
  });
  const j = (await r.json()) as { ok: boolean; dados?: T; erro?: string };
  if (!j.ok) throw new Error(j.erro || 'A ponte com o Google falhou.');
  return j.dados as T;
}

/** Envia um arquivo para a pasta (caminho a partir da raiz do sistema). */
export const enviarArquivo = (caminho: string, nome: string, mime: string, base64: string) =>
  chamar<Arquivo & { dono: string }>('upload', { caminho, nome, mime, base64 });

/** Baixa o conteúdo de um arquivo do sistema. */
export const lerArquivo = (fileId: string) => chamar<{ nome: string; mime: string; base64: string }>('ler', { fileId });
