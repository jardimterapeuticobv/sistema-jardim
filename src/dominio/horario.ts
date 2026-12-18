// Regras puras de horário. Sem Firebase, sem DOM: só lógica testável.
// Os horários são guardados em milissegundos desde 1970 (UTC).
// O fuso da clínica (Manaus, UTC-4, sem horário de verão) só importa na exibição.

export const FUSO_MANAUS_MIN = -4 * 60;
export const PASSO_MIN = 15; // granularidade da agenda (proposta do spike)
const PASSO_MS = PASSO_MIN * 60_000;

export interface Intervalo {
  inicio: number; // ms
  fim: number; // ms (exclusivo)
}

/** Dois horários se sobrepõem se inícioA < fimB && fimA > inícioB. Fim igual ao início não conflita. */
export function sobrepoe(a: Intervalo, b: Intervalo): boolean {
  return a.inicio < b.fim && a.fim > b.inicio;
}

/** Verdadeiro se o horário começa e termina em múltiplos do passo da agenda. */
export function alinhado(i: Intervalo): boolean {
  return i.inicio % PASSO_MS === 0 && i.fim % PASSO_MS === 0 && i.fim > i.inicio;
}

/**
 * Lista as "casas" de 15 min que o horário ocupa (índice = ms / 15 min).
 * Cada casa vira um documento de trava no Firestore: duas reservas que
 * disputam a mesma casa colidem no mesmo documento, e só uma vence.
 */
export function casas(i: Intervalo): number[] {
  if (!alinhado(i)) throw new Error('Horário fora da grade de ' + PASSO_MIN + ' minutos.');
  const r: number[] = [];
  for (let t = i.inicio; t < i.fim; t += PASSO_MS) r.push(t / PASSO_MS);
  return r;
}

/** Monta um instante a partir de data e hora locais de Manaus. */
export function manaus(ano: number, mes: number, dia: number, hora = 0, minuto = 0): number {
  return Date.UTC(ano, mes - 1, dia, hora, minuto) - FUSO_MANAUS_MIN * 60_000;
}

/** "14:00" no horário de Manaus. */
export function horaManaus(ms: number): string {
  const d = new Date(ms + FUSO_MANAUS_MIN * 60_000);
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}

/** "31/12/2026" no horário de Manaus. */
export function dataManaus(ms: number): string {
  const d = new Date(ms + FUSO_MANAUS_MIN * 60_000);
  return [d.getUTCDate(), d.getUTCMonth() + 1].map((n) => String(n).padStart(2, '0')).join('/') + '/' + d.getUTCFullYear();
}

/** "2026-12-31" (data de Manaus), formato dos campos de data. */
export function isoManaus(ms: number): string {
  return new Date(ms + FUSO_MANAUS_MIN * 60_000).toISOString().slice(0, 10);
}

/** "14:30" → 870 (minutos desde 00:00). */
export const minutosDe = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Início e fim (exclusivo) do dia de Manaus que contém o instante. */
export function diaManaus(ms: number): Intervalo {
  const d = new Date(ms + FUSO_MANAUS_MIN * 60_000);
  const inicio = manaus(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return { inicio, fim: inicio + 86_400_000 };
}
