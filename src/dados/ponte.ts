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

/** Espelha um atendimento ou uma série no Google Agenda. */
export const enviarSincronizacao = (alvo: { serieId?: string; atendimentoId?: string }) =>
  chamar<{ eventoId: string | null }>('sincronizar', alvo);

/** Tenta de novo tudo o que ficou PENDENTE ou com ERRO. */
export const sincronizarPendentes = () => chamar<{ ok: number; erro: number }>('pendentes');

/** Baixa o conteúdo de um arquivo do sistema. */
export const lerArquivo = (fileId: string) => chamar<{ nome: string; mime: string; base64: string }>('ler', { fileId });

/** Gera o PDF do orçamento (já salvo no banco) em Orcamentos/ e devolve o arquivo. Só ADMIN. */
export const gerarPdfOrcamento = (id: string) => chamar<Arquivo>('orcamentoPdf', { id });

export interface PreviaLembretes {
  data: string; ativo: boolean; hora: string; cota: number;
  lembretes: { email: string; responsavel: string; texto: string }[];
}
/** Mostra os lembretes de amanhã, sem enviar nada. Só ADMIN. */
export const previaLembretes = () => chamar<PreviaLembretes>('previaLembretes');

/** Recria as tarefas automáticas (lembretes, backup, sincronização). Só ADMIN. */
export const reinstalarTarefas = () => chamar<string[]>('gatilhos');
