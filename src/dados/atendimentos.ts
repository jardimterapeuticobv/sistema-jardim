// Leitura de atendimentos por período (a agenda não fica inteira em memória).
import {
  collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, where, type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import type { Atendimento } from '../dominio/agenda';
import type { Serie } from '../agenda/operacoes';

const consulta = (db: Firestore, inicio: number, fim: number) =>
  query(collection(db, 'atendimentos'), where('inicio', '>=', inicio), where('inicio', '<', fim), orderBy('inicio'));

const comId = (id: string, d: unknown) => ({ ...(d as Atendimento), id });

/** Ouve os atendimentos que começam no período [inicio, fim). */
export function ouvirPeriodo(db: Firestore, inicio: number, fim: number,
  fn: (lista: Atendimento[], doCache: boolean) => void, erro: (e: unknown) => void): Unsubscribe {
  return onSnapshot(consulta(db, inicio, fim), { includeMetadataChanges: true },
    (s) => fn(s.docs.map((d) => comId(d.id, d.data())), s.metadata.fromCache), erro);
}

/** Leitura única (para conferir conflitos no formulário). Pega 12 h antes para quem começa na véspera. */
export async function lerPeriodo(db: Firestore, inicio: number, fim: number): Promise<Atendimento[]> {
  const s = await getDocs(consulta(db, inicio - 12 * 3_600_000, fim));
  return s.docs.map((d) => comId(d.id, d.data())).filter((a) => a.fim > inicio);
}

export function ouvirAtendimento(db: Firestore, id: string, fn: (a: Atendimento | null) => void, erro: (e: unknown) => void): Unsubscribe {
  return onSnapshot(doc(db, 'atendimentos', id), (s) => fn(s.exists() ? comId(s.id, s.data()) : null), erro);
}

export async function lerAtendimento(db: Firestore, id: string): Promise<Atendimento | null> {
  const s = await getDoc(doc(db, 'atendimentos', id));
  return s.exists() ? comId(s.id, s.data()) : null;
}

/** Séries ativas do paciente (para "serviços em andamento"). */
export async function seriesDoPaciente(db: Firestore, pacienteId: string): Promise<(Serie['base'] & Omit<Serie, 'base'>)[]> {
  const s = await getDocs(query(collection(db, 'series'), where('pacienteId', '==', pacienteId)));
  return s.docs.map((d) => ({ ...(d.data() as Serie['base'] & Omit<Serie, 'base'>), id: d.id })).filter((x) => x.ativo !== false);
}
