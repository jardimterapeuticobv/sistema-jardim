// Operações da agenda (bordas): pré-validação, criar série/único, mudar status, remarcar,
// editar com escopo (só este / este e os próximos / toda a série).
import {
  collection, doc, documentId, getDoc, getDocs, query, serverTimestamp, where, writeBatch,
} from 'firebase/firestore';
import {
  conflitos, ocorrencias, somarDias, type Atendimento, type Ocorrencia, type Pedido, type Recorrencia, type Recursos, type Status,
} from '../dominio/agenda';
import { casas, isoManaus } from '../dominio/horario';
import type { Contexto } from '../dados/repositorio';
import { aplicar, ConflitoAgenda, novoAtendimentoId } from './transacao';

/** Dados comuns a todas as ocorrências (sem horário). */
export type Base = Omit<Atendimento, 'id' | 'inicio' | 'fim' | 'status'>;

export interface Serie {
  id: string;
  base: Base;
  tipo: Recorrencia;
  dataInicio: string; dataFim: string;
  horaInicio: string; horaFim: string;
  ativo?: boolean;
}

// ---------------- Pré-validação (sem transação, só leitura) ----------------

/** Lê as travas de várias ocorrências e devolve os atendimentos que ocupam esses horários. */
async function ocupantes(ctx: Contexto, base: Base, lista: Ocorrencia[], capacidade: number): Promise<Atendimento[]> {
  const chaves: string[] = [];
  for (const o of lista) for (const c of casas(o)) {
    chaves.push(`terapeuta_${base.terapeutaId}_${c}`, `paciente_${base.pacienteId}_${c}`);
    for (let v = 0; v < capacidade; v++) chaves.push(`espaco_${base.espacoId}_${c}_${v}`);
  }
  const donos = new Set<string>();
  for (let i = 0; i < chaves.length; i += 30) {
    const snap = await getDocs(query(collection(ctx.db, 'travas'), where(documentId(), 'in', chaves.slice(i, i + 30))));
    snap.forEach((d) => donos.add(d.data().atendimentoId as string));
  }
  const atendimentos = await Promise.all([...donos].map((id) => getDoc(doc(ctx.db, 'atendimentos', id))));
  return atendimentos.filter((s) => s.exists()).map((s) => ({ ...(s.data() as Atendimento), id: s.id }));
}

export interface ProblemaData { data: string; ocorrencia: Ocorrencia; problemas: string[] }

/** Confere todas as datas. Devolve só as que têm problema. */
export async function preValidar(
  ctx: Contexto, base: Base, lista: Ocorrencia[], r: Recursos, ignorar: Set<string> = new Set(),
): Promise<ProblemaData[]> {
  const ocupados = await ocupantes(ctx, base, lista, r.espaco.capacidade);
  const saida: ProblemaData[] = [];
  for (const o of lista) {
    const p: Pedido = { ...base, inicio: o.inicio, fim: o.fim };
    const problemas = conflitos(p, r, ocupados, ignorar, !!base.forcado);
    if (problemas.length) saida.push({ data: o.data, ocorrencia: o, problemas });
  }
  return saida;
}

// ---------------- Criar ----------------

export interface Resultado { criados: number; falhas: { data: string; motivo: string }[]; serieId: string | null; ids: string[] }

/** Cria um atendimento único ou uma série (pulando as datas em "pular"). */
export async function agendar(
  ctx: Contexto, base: Base, tipo: Recorrencia, dataInicio: string, dataFim: string | null,
  horaInicio: string, horaFim: string, pular: Set<string>, progresso?: (feitos: number, total: number) => void,
): Promise<Resultado> {
  const lista = ocorrencias(tipo, dataInicio, dataFim, horaInicio, horaFim).filter((o) => !pular.has(o.data));
  if (!lista.length) throw new Error('Nenhuma data para agendar.');

  let serieId: string | null = null;
  if (tipo !== 'UNICA') {
    serieId = doc(collection(ctx.db, 'series')).id;
    await gravarSerie(ctx, { id: serieId, base, tipo, dataInicio, dataFim: dataFim!, horaInicio, horaFim }, null);
  }

  const r: Resultado = { criados: 0, falhas: [], serieId, ids: [] };
  const ids: (string | null)[] = [];
  await emParalelo(lista, async (o, i) => {
    const a: Atendimento = { ...base, id: novoAtendimentoId(ctx.db), inicio: o.inicio, fim: o.fim, status: 'AGENDADO',
      serieId, inicioSerie: serieId ? o.inicio : null };
    try { await aplicar(ctx, [{ antes: null, depois: a }]); r.criados++; ids[i] = a.id; }
    catch (e) { r.falhas.push({ data: o.data, motivo: e instanceof ConflitoAgenda ? e.message : mensagemCurta(e) }); }
  }, progresso);
  r.ids = ids.filter((x): x is string => !!x);
  r.falhas.sort((a, b) => a.data.localeCompare(b.data));
  if (serieId) sincronizar({ serieId });
  else if (r.ids[0]) sincronizar({ atendimentoId: r.ids[0] });
  return r;
}

/** Datas diferentes não disputam as mesmas travas: grava algumas ao mesmo tempo (cada uma na sua transação). */
async function emParalelo<T>(itens: T[], fn: (item: T, i: number) => Promise<void>,
  progresso?: (feitos: number, total: number) => void, simultaneos = 4): Promise<void> {
  let proximo = 0;
  let feitos = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      await fn(itens[i], i);
      progresso?.(++feitos, itens.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(simultaneos, itens.length) }, trabalhador));
}

const mensagemCurta = (e: unknown) => ((e as { code?: string })?.code?.includes('permission') ? 'Sem permissão.' : 'Falha ao gravar.');

async function gravarSerie(ctx: Contexto, s: Serie, antes: Serie | null, extra: Record<string, unknown> = {}) {
  const lote = writeBatch(ctx.db);
  const aud = doc(collection(ctx.db, 'auditoria'));
  lote.set(aud, {
    acao: antes ? (s.ativo === false ? 'INATIVAR' : 'EDITAR') : 'CRIAR', colecao: 'series', docId: s.id,
    resumo: `${s.base.servicoNome} – ${s.base.pacienteNome} · ${s.tipo === 'SEMANAL' ? 'semanal' : 'quinzenal'} ${s.horaInicio}`,
    mudancas: [{ campo: 'periodo', rotulo: 'Período', de: antes ? `${antes.dataInicio} a ${antes.dataFim}` : null, para: `${s.dataInicio} a ${s.dataFim}` }],
    autor: ctx.uid, autorEmail: ctx.email, em: serverTimestamp(),
  });
  const ref = doc(ctx.db, 'series', s.id);
  const dados = { ...s.base, tipo: s.tipo, dataInicio: s.dataInicio, dataFim: s.dataFim, horaInicio: s.horaInicio, horaFim: s.horaFim,
    ativo: s.ativo ?? true, atualizadoEm: serverTimestamp(), atualizadoPor: ctx.uid, ultimaAuditoria: aud.id, sincronizacao: 'PENDENTE', ...extra };
  if (antes) lote.update(ref, dados);
  else lote.set(ref, { ...dados, criadoEm: serverTimestamp(), criadoPor: ctx.uid });
  await lote.commit();
}

// ---------------- Mudar status / remarcar / editar um ----------------

export async function mudarStatus(ctx: Contexto, a: Atendimento, status: Status): Promise<void> {
  await aplicar(ctx, [{ antes: a, depois: { ...a, status } }]);
  sincronizar({ atendimentoId: a.id });
}

/** Remarca: o original vira REMARCADO e nasce um novo (único), com as mesmas validações. */
export async function remarcar(ctx: Contexto, a: Atendimento, novo: Partial<Atendimento> & { inicio: number; fim: number }): Promise<string> {
  const id = novoAtendimentoId(ctx.db);
  await aplicar(ctx, [
    { antes: a, depois: { ...a, status: 'REMARCADO' } },
    { antes: null, depois: { ...a, ...novo, id, status: 'AGENDADO', serieId: null, inicioSerie: null, remarcadoDe: a.id,
      forcado: novo.forcado ?? null } },
  ]);
  sincronizar({ atendimentoId: a.id });
  sincronizar({ atendimentoId: id });
  return id;
}

/** "Só este": altera horário/terapeuta/espaço de uma ocorrência (continua na série como exceção). */
export async function editarUm(ctx: Contexto, a: Atendimento, novo: Partial<Atendimento>): Promise<void> {
  await aplicar(ctx, [{ antes: a, depois: { ...a, ...novo } }]);
  sincronizar({ atendimentoId: a.id });
}

// ---------------- Editar série ----------------

export type Escopo = 'UM' | 'PROXIMOS' | 'TODA';

export async function lerSerie(ctx: Contexto, serieId: string): Promise<{ serie: Serie; atendimentos: Atendimento[] }> {
  const s = await getDoc(doc(ctx.db, 'series', serieId));
  if (!s.exists()) throw new Error('Série não encontrada.');
  const d = s.data();
  const { tipo, dataInicio, dataFim, horaInicio, horaFim, ativo } = d;
  const base = { ...d } as Record<string, unknown>;
  for (const k of ['tipo', 'dataInicio', 'dataFim', 'horaInicio', 'horaFim', 'ativo', 'criadoEm', 'criadoPor', 'atualizadoEm',
    'atualizadoPor', 'ultimaAuditoria', 'sincronizacao', 'eventoId']) delete base[k];
  const at = await getDocs(query(collection(ctx.db, 'atendimentos'), where('serieId', '==', serieId)));
  return {
    serie: { id: serieId, base: base as unknown as Base, tipo, dataInicio, dataFim, horaInicio, horaFim, ativo },
    atendimentos: at.docs.map((x) => ({ ...(x.data() as Atendimento), id: x.id })).sort((a, b) => a.inicio - b.inicio),
  };
}

export interface Alteracao { base: Base; horaInicio: string; horaFim: string; dataFim: string }

/** Quais ocorrências o escopo pega: as AGENDADAS a partir de "desde" (próximos) ou todas as AGENDADAS (toda). */
export function afetados(lista: Atendimento[], escopo: Escopo, desde: string): Atendimento[] {
  return lista.filter((a) => a.ativo !== false && a.status === 'AGENDADO' && (escopo === 'TODA' || isoManaus(a.inicio) >= desde));
}

/**
 * "Este e os próximos" / "toda a série": a série antiga termina antes da primeira data afetada
 * e nasce uma nova a partir dela, com os dados novos. Cada data troca o atendimento antigo
 * pelo novo numa única transação (não perde o horário se algo falhar).
 */
export async function editarSerie(
  ctx: Contexto, serieId: string, escopo: Exclude<Escopo, 'UM'>, desde: string, alt: Alteracao | null,
  pular: Set<string>, progresso?: (feitos: number, total: number) => void,
): Promise<Resultado> {
  const { serie, atendimentos } = await lerSerie(ctx, serieId);
  const velhos = afetados(atendimentos, escopo, desde);
  if (!velhos.length && !alt) throw new Error('Nenhuma ocorrência agendada a partir desta data.');
  const inicioNovo = velhos.length ? isoManaus(velhos[0].inicio) : desde;

  // 1. Série antiga encerra no dia anterior (ou some, se não sobrou nada).
  const restantes = atendimentos.filter((a) => isoManaus(a.inicio) < inicioNovo && a.ativo !== false);
  const fimVelho = somarDias(inicioNovo, -1);
  await gravarSerie(ctx, { ...serie, dataFim: fimVelho < serie.dataInicio ? serie.dataInicio : fimVelho, ativo: restantes.length > 0 }, serie);

  // 2. Série nova (se houver alteração; sem alteração = cancelar daqui em diante).
  let novaId: string | null = null;
  let novas: Ocorrencia[] = [];
  if (alt) {
    novaId = doc(collection(ctx.db, 'series')).id;
    await gravarSerie(ctx, { id: novaId, base: alt.base, tipo: serie.tipo, dataInicio: inicioNovo, dataFim: alt.dataFim,
      horaInicio: alt.horaInicio, horaFim: alt.horaFim }, null);
    novas = ocorrencias(serie.tipo, inicioNovo, alt.dataFim, alt.horaInicio, alt.horaFim).filter((o) => !pular.has(o.data));
  }

  // 3. Data a data: inativa o antigo e cria o novo na mesma transação.
  const porData = new Map(velhos.map((a) => [isoManaus(a.inicio), a]));
  const datas = [...new Set([...porData.keys(), ...novas.map((o) => o.data)])].sort();
  const r: Resultado = { criados: 0, falhas: [], serieId: novaId, ids: [] };
  const ids: (string | null)[] = [];
  await emParalelo(datas, async (data, i) => {
    const velho = porData.get(data);
    const nova = novas.find((o) => o.data === data);
    const novoId = novoAtendimentoId(ctx.db);
    const ops = [];
    if (velho) ops.push({ antes: velho, depois: { ...velho, status: 'CANCELADO' as Status, ativo: false } });
    if (nova && alt) ops.push({ antes: null, depois: { ...alt.base, id: novoId, inicio: nova.inicio, fim: nova.fim,
      status: 'AGENDADO' as Status, serieId: novaId, inicioSerie: nova.inicio } });
    try { await aplicar(ctx, ops); if (nova) { r.criados++; ids[i] = novoId; } }
    catch (e) { r.falhas.push({ data, motivo: e instanceof ConflitoAgenda ? e.message : mensagemCurta(e) }); }
  }, progresso);
  r.ids = ids.filter((x): x is string => !!x);
  r.falhas.sort((a, b) => a.data.localeCompare(b.data));
  sincronizar({ serieId });
  if (novaId) sincronizar({ serieId: novaId });
  return r;
}

// ---------------- Google Agenda ----------------

// A tela liga a ponte aqui (main.ts); nos testes fica desligado.
type Sincronizador = (alvo: { serieId?: string; atendimentoId?: string }) => Promise<unknown>;
let sincronizador: Sincronizador | null = null;
export const definirSincronizador = (f: Sincronizador) => { sincronizador = f; };

/** Pede à ponte para espelhar no Google Agenda. Não bloqueia: o status fica PENDENTE/OK/ERRO no banco. */
export function sincronizar(alvo: { serieId?: string; atendimentoId?: string }): void {
  if (!sincronizador || (!alvo.serieId && !alvo.atendimentoId)) return;
  sincronizador(alvo).catch((e) => console.warn('Sincronização fica pendente:', e));
}
