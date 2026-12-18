// Regras puras da agenda: datas, séries, disponibilidade, conflitos, sugestões e resumo semanal.
// Horários em ms (UTC); datas "AAAA-MM-DD" e horas "HH:MM" sempre no fuso de Manaus.

import type { Bloco } from './cadastros';
import { horaManaus, isoManaus, manaus, minutosDe, PASSO_MIN, sobrepoe, type Intervalo } from './horario';

// ---------------- Status ----------------

export type Status = 'AGENDADO' | 'PRESENTE' | 'FALTA_JUSTIFICADA' | 'FALTA' | 'CANCELADO' | 'REMARCADO';

export const STATUS: { valor: Status; rotulo: string }[] = [
  { valor: 'AGENDADO', rotulo: 'Agendado' },
  { valor: 'PRESENTE', rotulo: 'Presente' },
  { valor: 'FALTA_JUSTIFICADA', rotulo: 'Falta justificada' },
  { valor: 'FALTA', rotulo: 'Falta' },
  { valor: 'CANCELADO', rotulo: 'Cancelado' },
  { valor: 'REMARCADO', rotulo: 'Remarcado' },
];
export const rotuloStatus = (s: string) => STATUS.find((x) => x.valor === s)?.rotulo ?? s;

/** Só AGENDADO e PRESENTE ocupam terapeuta, paciente e espaço. */
export const ocupa = (s: string): boolean => s === 'AGENDADO' || s === 'PRESENTE';

/** Cancelado e remarcado aparecem esmaecidos e não contam no total. */
export const esmaecido = (s: string): boolean => s === 'CANCELADO' || s === 'REMARCADO';

export interface Atendimento extends Intervalo {
  id: string;
  pacienteId: string; pacienteNome: string;
  servicoId: string; servicoNome: string; cor: string;
  terapeutaId: string; terapeutaNome: string;
  espacoId: string; espacoNome: string;
  status: Status;
  serieId?: string | null;
  /** Horário original da ocorrência na série (identifica a instância no Google Agenda). */
  inicioSerie?: number | null;
  convidarResponsaveis?: boolean;
  /** ADMIN agendou fora da disponibilidade. */
  forcado?: { justificativa: string } | null;
  remarcadoDe?: string | null;
  /** Vaga do espaço na primeira e na última casa (as rules conferem as travas destas duas). */
  vagaIni?: number;
  vagaFim?: number;
  sincronizacao?: 'PENDENTE' | 'OK' | 'ERRO';
  ativo?: boolean;
}

// ---------------- Datas ----------------

const DIA_MS = 86_400_000;
const meioDia = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return Date.UTC(a, m - 1, d, 12); };

export const somarDias = (iso: string, n: number): string => new Date(meioDia(iso) + n * DIA_MS).toISOString().slice(0, 10);
/** 0 = domingo … 6 = sábado. */
export const diaDaSemana = (iso: string): number => new Date(meioDia(iso)).getUTCDay();
/** Instante (ms) de uma data e hora de Manaus. */
export function instante(iso: string, hhmm: string): number {
  const [a, m, d] = iso.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return manaus(a, m, d, h, mi);
}
export const segundaDaSemana = (iso: string): string => somarDias(iso, -((diaDaSemana(iso) + 6) % 7));
export const somarMeses = (iso: string, n: number): string => {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth(), Math.min(d, ultimo))).toISOString().slice(0, 10);
};

const NOMES_DIA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const nomeDoDia = (iso: string) => NOMES_DIA[diaDaSemana(iso)];
export const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// ---------------- Recorrência ----------------

export type Recorrencia = 'UNICA' | 'SEMANAL' | 'QUINZENAL';
export const RECORRENCIAS = [
  { valor: 'UNICA', rotulo: 'Única' },
  { valor: 'SEMANAL', rotulo: 'Semanal' },
  { valor: 'QUINZENAL', rotulo: 'Quinzenal (a cada 14 dias)' },
];
export const MESES_MAX_SERIE = 12;

/** Problema na definição da série (ou null se está ok). */
export function problemaSerie(tipo: Recorrencia, dataInicio: string, dataFim: string | null): string | null {
  if (tipo === 'UNICA') return null;
  if (!dataFim) return 'Informe a data final da série.';
  if (dataFim < dataInicio) return 'A data final é antes da primeira data.';
  if (dataFim > somarMeses(dataInicio, MESES_MAX_SERIE)) return `A série pode ter no máximo ${MESES_MAX_SERIE} meses.`;
  return null;
}

/** Datas da série: mesmo dia da semana, a cada 7 ou 14 dias, até a data final (inclusive). */
export function datasDaSerie(tipo: Recorrencia, dataInicio: string, dataFim: string | null): string[] {
  if (tipo === 'UNICA' || !dataFim) return [dataInicio];
  const passo = tipo === 'SEMANAL' ? 7 : 14;
  const r: string[] = [];
  for (let d = dataInicio; d <= dataFim; d = somarDias(d, passo)) r.push(d);
  return r;
}

export interface Ocorrencia extends Intervalo { data: string }

export const ocorrencias = (tipo: Recorrencia, dataInicio: string, dataFim: string | null, horaInicio: string, horaFim: string): Ocorrencia[] =>
  datasDaSerie(tipo, dataInicio, dataFim).map((data) => ({ data, inicio: instante(data, horaInicio), fim: instante(data, horaFim) }));

// ---------------- Disponibilidade e bloqueios ----------------

/** O horário cabe inteiro em algum bloco de disponibilidade daquele dia da semana? */
export function cabeNaDisponibilidade(blocos: Bloco[] | undefined, i: Intervalo): boolean {
  const data = isoManaus(i.inicio);
  if (isoManaus(i.fim - 1) !== data) return false;
  const dia = String(diaDaSemana(data));
  const ini = minutosDe(horaManaus(i.inicio));
  const fim = ini + (i.fim - i.inicio) / 60_000;
  return (blocos ?? []).some((b) => b.dia === dia && minutosDe(b.inicio) <= ini && minutosDe(b.fim) >= fim);
}

export interface Bloqueio { tipo?: string; inicio: string; fim: string; observacao?: string | null }

const TIPOS_BLOQUEIO: Record<string, string> = {
  FERIAS: 'férias', FOLGA: 'folga', MANUTENCAO: 'manutenção', RESERVADO: 'reservado', OUTRO: 'bloqueio',
};
const tipoBloqueio = (b: Bloqueio) => TIPOS_BLOQUEIO[b.tipo ?? ''] ?? 'bloqueio';

/** Bloqueio (por dias inteiros) que pega o horário, ou null. */
export function bloqueioNo(bloqueios: Bloqueio[] | undefined, i: Intervalo): Bloqueio | null {
  const ini = isoManaus(i.inicio);
  const fim = isoManaus(i.fim - 1);
  return (bloqueios ?? []).find((b) => b.inicio <= fim && b.fim >= ini) ?? null;
}

// ---------------- Conflitos ----------------

export interface Recursos {
  terapeuta: { nome: string; disponibilidade?: Bloco[]; bloqueios?: Bloqueio[] };
  espaco: { nome: string; capacidade: number; bloqueios?: Bloqueio[] };
}

export interface Pedido extends Intervalo {
  terapeutaId: string; terapeutaNome: string;
  pacienteId: string; pacienteNome: string;
  espacoId: string;
}

const faixa = (a: Intervalo) => `das ${horaManaus(a.inicio)} às ${horaManaus(a.fim)}`;

/**
 * Problemas de um horário, em texto claro. "ocupados" = atendimentos que ocupam (AGENDADO/PRESENTE)
 * e podem cruzar com o pedido; "ignorar" = ids que serão liberados na mesma operação.
 * "forcarDisponibilidade" (só ADMIN) dispensa disponibilidade e bloqueio do terapeuta.
 */
export function conflitos(p: Pedido, r: Recursos, ocupados: Atendimento[], ignorar: Set<string> = new Set(), forcarDisponibilidade = false): string[] {
  const lista: string[] = [];
  const cruzam = ocupados.filter((a) => a.ativo !== false && ocupa(a.status) && !ignorar.has(a.id) && sobrepoe(a, p));

  const t = cruzam.find((a) => a.terapeutaId === p.terapeutaId);
  if (t) lista.push(`${p.terapeutaNome} já atende ${t.pacienteNome} ${faixa(t)}.`);
  const pac = cruzam.find((a) => a.pacienteId === p.pacienteId);
  if (pac) lista.push(`${p.pacienteNome} já tem ${pac.servicoNome} com ${pac.terapeutaNome} ${faixa(pac)}.`);

  // Espaço: em cada casa de 15 min, quantos atendimentos estão lá ao mesmo tempo.
  const noEspaco = cruzam.filter((a) => a.espacoId === p.espacoId);
  for (let t0 = p.inicio; t0 < p.fim; t0 += PASSO_MIN * 60_000) {
    const casa = { inicio: t0, fim: t0 + PASSO_MIN * 60_000 };
    if (noEspaco.filter((a) => sobrepoe(a, casa)).length >= r.espaco.capacidade) {
      lista.push(`${r.espaco.nome} está lotado ${faixa(casa)} (capacidade ${r.espaco.capacidade}).`);
      break;
    }
  }
  const be = bloqueioNo(r.espaco.bloqueios, p);
  if (be) lista.push(`${r.espaco.nome} está bloqueado de ${dataCurta(be.inicio)} a ${dataCurta(be.fim)}.`);

  if (!forcarDisponibilidade) {
    if (!cabeNaDisponibilidade(r.terapeuta.disponibilidade, p))
      lista.push(`${p.terapeutaNome} não está disponível ${faixa(p)} (${nomeDoDia(isoManaus(p.inicio)).toLowerCase()}).`);
    const bt = bloqueioNo(r.terapeuta.bloqueios, p);
    if (bt) lista.push(`${p.terapeutaNome} está de ${tipoBloqueio(bt)} de ${dataCurta(bt.inicio)} a ${dataCurta(bt.fim)}.`);
  }
  return lista;
}

/** Até "quantos" horários livres no mesmo dia, dentro da disponibilidade do terapeuta, com a mesma
 *  duração — os mais próximos do horário pedido, mostrados em ordem. */
export function sugerirHorarios(p: Pedido, r: Recursos, ocupados: Atendimento[], ignorar: Set<string> = new Set(), quantos = 3): string[] {
  const data = isoManaus(p.inicio);
  const duracao = p.fim - p.inicio;
  const dia = String(diaDaSemana(data));
  const livres: number[] = [];
  for (const b of (r.terapeuta.disponibilidade ?? []).filter((x) => x.dia === dia)) {
    for (let ini = instante(data, b.inicio); ini + duracao <= instante(data, b.fim); ini += PASSO_MIN * 60_000) {
      if (ini !== p.inicio && conflitos({ ...p, inicio: ini, fim: ini + duracao }, r, ocupados, ignorar).length === 0) livres.push(ini);
    }
  }
  return livres
    .sort((a, b) => Math.abs(a - p.inicio) - Math.abs(b - p.inicio) || a - b)
    .slice(0, quantos)
    .sort((a, b) => a - b)
    .map(horaManaus);
}

/** Situação de um terapeuta num horário (para a lista "livre/ocupado" do formulário). */
export function situacaoTerapeuta(
  t: { id: string; nome: string; disponibilidade?: Bloco[]; bloqueios?: Bloqueio[] }, i: Intervalo, ocupados: Atendimento[], ignorar: Set<string> = new Set(),
): { livre: boolean; motivo: string } {
  const a = ocupados.find((o) => o.ativo !== false && ocupa(o.status) && !ignorar.has(o.id) && o.terapeutaId === t.id && sobrepoe(o, i));
  if (a) return { livre: false, motivo: `ocupado ${faixa(a)}` };
  const b = bloqueioNo(t.bloqueios, i);
  if (b) return { livre: false, motivo: tipoBloqueio(b) };
  if (!cabeNaDisponibilidade(t.disponibilidade, i)) return { livre: false, motivo: 'fora da disponibilidade' };
  return { livre: true, motivo: 'livre' };
}

// ---------------- Resumo semanal do paciente ----------------

export interface DiaResumo { data: string; rotulo: string; itens: Atendimento[] }

/** Grade de segunda a domingo; sábado e domingo só se tiverem atendimento. */
export function resumoSemanal(atendimentos: Atendimento[], segunda: string, soAtivas = false): { dias: DiaResumo[]; total: number } {
  const validos = atendimentos.filter((a) => a.ativo !== false && (!soAtivas || !esmaecido(a.status)));
  const dias: DiaResumo[] = [];
  for (let i = 0; i < 7; i++) {
    const data = somarDias(segunda, i);
    const itens = validos.filter((a) => isoManaus(a.inicio) === data).sort((a, b) => a.inicio - b.inicio);
    if (i >= 5 && itens.length === 0) continue;
    dias.push({ data, rotulo: `${nomeDoDia(data)} ${dataCurta(data)}`, itens });
  }
  const total = dias.reduce((n, d) => n + d.itens.filter((a) => !esmaecido(a.status)).length, 0);
  return { dias, total };
}

// ---------------- Google Agenda ----------------

/** Título do evento: "Serviço – Paciente". */
export const tituloEvento = (a: { servicoNome: string; pacienteNome: string }) => `${a.servicoNome} – ${a.pacienteNome}`;
