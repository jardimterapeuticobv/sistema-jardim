// "Mostra e atualiza": ao entrar, as coleções usadas no dia a dia são carregadas
// de uma vez e ficam em memória, ouvindo mudanças. As telas leem daqui na hora
// (troca de menu instantânea) e são avisadas quando algo chega do servidor.

import { collection, disableNetwork, enableNetwork, onSnapshot, type Firestore, type Unsubscribe } from 'firebase/firestore';
import type { Dados } from '../dominio/schema';

export type Registro = Dados & { id: string; ativo?: boolean };

const dados = new Map<string, Map<string, Registro>>();
const ouvintes = new Set<() => void>();
const doCache = new Map<string, boolean>();
let cancelar: Unsubscribe[] = [];
let banco: Firestore;

/** Começa a ouvir as coleções. Resolve quando todas tiverem a primeira leitura (cache ou servidor). */
export function iniciar(db: Firestore, colecoes: string[]): Promise<void> {
  banco = db;
  parar();
  return new Promise((resolve, reject) => {
    let faltam = colecoes.length;
    const pronta = new Set<string>();
    for (const c of colecoes) {
      cancelar.push(onSnapshot(collection(db, c), { includeMetadataChanges: true }, (snap) => {
        const m = new Map<string, Registro>();
        snap.forEach((d) => m.set(d.id, { ...d.data(), id: d.id }));
        dados.set(c, m);
        doCache.set(c, snap.metadata.fromCache);
        if (!pronta.has(c)) { pronta.add(c); if (--faltam === 0) resolve(); }
        avisar();
      }, (erro) => { if (!pronta.has(c)) reject(erro); }));
    }
    if (faltam === 0) resolve();
  });
}

export function parar(): void {
  cancelar.forEach((f) => f());
  cancelar = [];
  dados.clear();
  doCache.clear();
}

/** Registros da coleção, ordenados pelo rótulo. Por padrão, só os ativos. */
export function lista(colecao: string, rotulo: (r: Registro) => string, incluirInativos = false): Registro[] {
  const todos = [...(dados.get(colecao)?.values() ?? [])];
  return todos
    .filter((r) => incluirInativos || r.ativo !== false)
    .sort((a, b) => rotulo(a).localeCompare(rotulo(b), 'pt-BR'));
}

export const obter = (colecao: string, id: string): Registro | undefined => dados.get(colecao)?.get(id);

/** Verdadeiro se alguma coleção está mostrando só o que está salvo no aparelho. */
export const semConexao = (): boolean => [...doCache.values()].some(Boolean);

/** Avisa quando qualquer dado muda. Retorna a função para parar de ouvir. */
export function ouvir(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function avisar() { ouvintes.forEach((f) => f()); }

/** Botão ↻: derruba e religa a conexão para forçar nova sincronização. */
export async function atualizar(): Promise<void> {
  await disableNetwork(banco);
  await enableNetwork(banco);
}
