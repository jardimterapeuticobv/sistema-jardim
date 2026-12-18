// Borda com o Firestore: toda mudança de atendimento passa por aqui, numa transação.
//
// Travas: um documento por recurso e por casa de 15 min.
//   terapeuta_{id}_{casa}, paciente_{id}_{casa}        → exclusivas
//   espaco_{id}_{casa}_{vaga}  (vaga 0..capacidade-1)  → o espaço comporta "capacidade" atendimentos
// Duas reservas no mesmo horário disputam o mesmo documento: o Firestore repete a transação
// e, na repetição, uma delas encontra a trava ocupada e é recusada com texto claro.
// As Security Rules conferem cada trava contra o atendimento (mesmo burlando a tela).

import {
  collection, doc, runTransaction, serverTimestamp, type DocumentReference, type Firestore, type Transaction,
} from 'firebase/firestore';
import { conflitos, ocupa, rotuloStatus, type Atendimento, type Recursos } from '../dominio/agenda';
import { casas, dataManaus, horaManaus } from '../dominio/horario';
import type { Contexto } from '../dados/repositorio';

export class ConflitoAgenda extends Error {
  constructor(public problemas: string[]) { super(problemas.join(' ')); }
}

/** Uma mudança: criar (antes = null), alterar ou mudar status. "depois" é o atendimento completo. */
export interface Operacao { antes: Atendimento | null; depois: Atendimento }

interface Trava { chave: string; tipo: 'terapeuta' | 'paciente' | 'espaco'; recursoId: string; casa: number }

const TABELA = 'travas';

function travasExclusivas(a: Atendimento): Trava[] {
  if (!ocupa(a.status) || a.ativo === false) return [];
  return casas(a).flatMap((casa) => [
    { chave: `terapeuta_${a.terapeutaId}_${casa}`, tipo: 'terapeuta' as const, recursoId: a.terapeutaId, casa },
    { chave: `paciente_${a.pacienteId}_${casa}`, tipo: 'paciente' as const, recursoId: a.pacienteId, casa },
  ]);
}

const casasDoEspaco = (a: Atendimento): number[] => (ocupa(a.status) && a.ativo !== false ? casas(a) : []);

const CASA_MS = 900_000;

/** O atendimento ainda ocupa este recurso nesta casa? (igual à função cobre() das rules) */
function cobreCasa(a: Atendimento, tipo: string, recursoId: string, casa: number): boolean {
  const dono = tipo === 'terapeuta' ? a.terapeutaId : tipo === 'paciente' ? a.pacienteId : a.espacoId;
  return ocupa(a.status) && a.ativo !== false && dono === recursoId && a.inicio <= casa * CASA_MS && casa * CASA_MS < a.fim;
}

/** O Firestore recusa campos "undefined": tira antes de gravar. */
const semIndefinidos = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Descrição curta para a auditoria: "Terapia ABA – João · 10/03/2027 14:00". */
export const resumoAtendimento = (a: Atendimento) =>
  `${a.servicoNome} – ${a.pacienteNome} · ${dataManaus(a.inicio)} ${horaManaus(a.inicio)}`;

function mudancas(antes: Atendimento | null, depois: Atendimento) {
  const r: { campo: string; rotulo: string; de: unknown; para: unknown }[] = [];
  const quando = (a: Atendimento) => `${dataManaus(a.inicio)} ${horaManaus(a.inicio)}–${horaManaus(a.fim)}`;
  if (!antes || antes.status !== depois.status) r.push({ campo: 'status', rotulo: 'Status', de: antes ? rotuloStatus(antes.status) : null, para: rotuloStatus(depois.status) });
  if (!antes || antes.inicio !== depois.inicio || antes.fim !== depois.fim) r.push({ campo: 'horario', rotulo: 'Horário', de: antes ? quando(antes) : null, para: quando(depois) });
  if (!antes || antes.terapeutaId !== depois.terapeutaId) r.push({ campo: 'terapeuta', rotulo: 'Terapeuta', de: antes?.terapeutaNome ?? null, para: depois.terapeutaNome });
  if (!antes || antes.espacoId !== depois.espacoId) r.push({ campo: 'espaco', rotulo: 'Espaço', de: antes?.espacoNome ?? null, para: depois.espacoNome });
  if (depois.forcado && (!antes || !antes.forcado)) r.push({ campo: 'forcado', rotulo: 'Fora da disponibilidade (justificativa)', de: null, para: depois.forcado.justificativa });
  if (antes && antes.ativo !== false && depois.ativo === false) r.push({ campo: 'ativo', rotulo: 'Ativo', de: 'Sim', para: 'Não' });
  return r;
}

/** Precisa conferir disponibilidade? Só quando passa a ocupar ou muda horário/terapeuta/espaço. */
const precisaConferir = (o: Operacao) => ocupa(o.depois.status) && o.depois.ativo !== false && (
  !o.antes || !ocupa(o.antes.status) || o.antes.ativo === false || o.antes.inicio !== o.depois.inicio || o.antes.fim !== o.depois.fim
  || o.antes.terapeutaId !== o.depois.terapeutaId || o.antes.espacoId !== o.depois.espacoId || o.antes.pacienteId !== o.depois.pacienteId);

/**
 * Aplica as operações de forma atômica: tudo ou nada.
 * Lança ConflitoAgenda (com a lista de problemas) se algum horário não puder ser ocupado.
 */
export async function aplicar(ctx: Contexto, ops: Operacao[]): Promise<void> {
  const { db } = ctx;
  const travaRef = (chave: string) => doc(db, TABELA, chave);

  await runTransaction(db, async (tx) => {
    // ---------- 1. Leituras (todas antes de qualquer escrita) ----------
    const lidos = new Map<string, Record<string, unknown> | null>();
    const ler = async (ref: DocumentReference) => {
      if (!lidos.has(ref.path)) { const s = await tx.get(ref); lidos.set(ref.path, s.exists() ? s.data() : null); }
      return lidos.get(ref.path)!;
    };

    // Recursos de quem precisa de conferência.
    const problemas: string[] = [];
    for (const o of ops.filter(precisaConferir)) {
      const a = o.depois;
      const [func, esp] = await Promise.all([ler(doc(db, 'funcionarios', a.terapeutaId)), ler(doc(db, 'espacos', a.espacoId))]);
      if (!func || func.ativo === false) { problemas.push(`${a.terapeutaNome} não está ativo(a) no cadastro.`); continue; }
      if (!esp || esp.ativo === false || Number(esp.capacidade ?? 0) < 1) { problemas.push(`${a.espacoNome} não está disponível no cadastro.`); continue; }
      const r: Recursos = {
        terapeuta: { nome: a.terapeutaNome, disponibilidade: func.disponibilidade as Recursos['terapeuta']['disponibilidade'], bloqueios: func.bloqueios as Recursos['terapeuta']['bloqueios'] },
        espaco: { nome: a.espacoNome, capacidade: Number(esp.capacidade), bloqueios: esp.bloqueios as Recursos['espaco']['bloqueios'] },
      };
      // Só disponibilidade e bloqueios aqui (ocupação vem das travas, abaixo).
      problemas.push(...conflitos(a, r, [], new Set(), !!a.forcado));
    }

    // Uma trava só vale enquanto o atendimento dono ainda ocupa aquela casa (mesma conta das rules).
    // Trava "esquecida" (dono cancelado, remarcado, movido) pode ser reaproveitada.
    const depoisDe = new Map(ops.map((o) => [o.depois.id, o.depois]));
    const donoCobre = async (t: Record<string, unknown> | null): Promise<boolean> => {
      if (!t) return false;
      const id = t.atendimentoId as string;
      const at = depoisDe.get(id) ?? (await ler(doc(db, 'atendimentos', id))) as unknown as Atendimento | null;
      return !!at && cobreCasa(at, t.tipo as string, t.recursoId as string, t.casa as number);
    };

    // Travas exclusivas: ocupar as do "depois"; liberar as que só o "antes" usava.
    const ocupar = new Map<string, { t: Trava; atendimentoId: string }>();
    for (const o of ops) for (const t of travasExclusivas(o.depois)) {
      if (ocupar.has(t.chave)) { problemas.push('Dois horários desta operação se sobrepõem.'); break; }
      ocupar.set(t.chave, { t, atendimentoId: o.depois.id });
    }
    const liberar: string[] = [];
    for (const o of ops) if (o.antes) for (const t of travasExclusivas(o.antes)) {
      if (!ocupar.has(t.chave) && (await ler(travaRef(t.chave)))?.atendimentoId === o.antes.id) liberar.push(t.chave);
    }

    const conflitantes = new Set<string>();
    for (const [chave, { atendimentoId }] of ocupar) {
      const atual = await ler(travaRef(chave));
      if (!atual || atual.atendimentoId === atendimentoId || !(await donoCobre(atual))) continue;
      if (depoisDe.has(atual.atendimentoId as string)) problemas.push('Dois horários desta operação se sobrepõem.');
      else conflitantes.add(atual.atendimentoId as string);
    }

    // Espaço: liberar as vagas que o "antes" deixa e escolher vagas livres para o "depois".
    const vagasOcupar: { chave: string; t: Trava; vaga: number; atendimentoId: string }[] = [];
    const vagasLiberar = new Set<string>();
    const manterPor = new Map<string, Set<number>>();
    // Vaga na primeira e na última casa: as rules conferem estas duas.
    const vagaEm = new Map<string, number>();
    for (const o of ops) {
      const casasAntes = o.antes ? casasDoEspaco(o.antes) : [];
      const casasDepois = casasDoEspaco(o.depois);
      const manter = new Set(o.antes?.espacoId === o.depois.espacoId ? casasAntes.filter((c) => casasDepois.includes(c)) : []);
      manterPor.set(o.depois.id, manter);
      if (!o.antes) continue;
      const cap = Number((await ler(doc(db, 'espacos', o.antes.espacoId)))?.capacidade ?? 1);
      // Casas mantidas: descobre a vaga. Sem vaga encontrada, a casa volta a disputar uma livre.
      for (const casa of new Set([casasDepois[0], casasDepois[casasDepois.length - 1]])) {
        if (casa === undefined || !manter.has(casa)) continue;
        const possiveis = new Set([o.antes.vagaIni, o.antes.vagaFim, ...Array.from({ length: Math.max(cap, 1) }, (_, v) => v)]);
        for (const v of possiveis) {
          if (v == null || (await ler(travaRef(`espaco_${o.antes.espacoId}_${casa}_${v}`)))?.atendimentoId !== o.antes.id) continue;
          vagaEm.set(`${o.depois.id}_${casa}`, v);
          break;
        }
        if (!vagaEm.has(`${o.depois.id}_${casa}`)) manter.delete(casa);
      }
      for (const casa of casasAntes.filter((c) => !manter.has(c))) {
        for (let v = 0; v < Math.max(cap, 1); v++) {
          const chave = `espaco_${o.antes.espacoId}_${casa}_${v}`;
          if ((await ler(travaRef(chave)))?.atendimentoId === o.antes.id) { vagasLiberar.add(chave); break; }
        }
      }
    }
    for (const o of ops) {
      const manter = manterPor.get(o.depois.id)!;
      const cap = Number((await ler(doc(db, 'espacos', o.depois.espacoId)))?.capacidade ?? 0);
      for (const casa of casasDoEspaco(o.depois).filter((c) => !manter.has(c))) {
        let achou = false;
        for (let v = 0; v < cap && !achou; v++) {
          const chave = `espaco_${o.depois.espacoId}_${casa}_${v}`;
          if (vagasOcupar.some((x) => x.chave === chave)) continue;
          const atual = await ler(travaRef(chave));
          if (!atual || vagasLiberar.has(chave) || !(await donoCobre(atual))) {
            vagasOcupar.push({ chave, vaga: v, atendimentoId: o.depois.id, t: { chave, tipo: 'espaco', recursoId: o.depois.espacoId, casa } });
            vagasLiberar.delete(chave);
            vagaEm.set(`${o.depois.id}_${casa}`, v);
            achou = true;
          }
        }
        if (!achou) {
          problemas.push(`${o.depois.espacoNome} está lotado das ${horaManaus(casa * CASA_MS)} às ${horaManaus((casa + 1) * CASA_MS)}.`);
          break;
        }
      }
    }

    // Mensagens dos conflitos de terapeuta/paciente, com o atendimento que já está lá.
    for (const outroId of conflitantes) {
      const outro = (await ler(doc(db, 'atendimentos', outroId))) as unknown as Atendimento | null;
      if (!outro) continue;
      const msgs = ops.flatMap((o) => conflitos(o.depois, { terapeuta: { nome: o.depois.terapeutaNome }, espaco: { nome: '', capacidade: 99 } },
        [{ ...outro, id: outroId }], new Set(), true));
      problemas.push(...(msgs.length ? msgs : ['Horário ocupado por outro atendimento.']));
    }
    if (problemas.length) throw new ConflitoAgenda([...new Set(problemas)]);

    // ---------- 2. Escritas ----------
    for (const o of ops) {
      const c = casasDoEspaco(o.depois);
      const vagas = c.length ? { vagaIni: vagaEm.get(`${o.depois.id}_${c[0]}`), vagaFim: vagaEm.get(`${o.depois.id}_${c[c.length - 1]}`) } : {};
      escreverAtendimento(tx, ctx, { antes: o.antes, depois: { ...o.depois, ...vagas } });
    }
    for (const chave of liberar) tx.delete(travaRef(chave));
    for (const chave of vagasLiberar) tx.delete(travaRef(chave));
    for (const [chave, { t, atendimentoId }] of ocupar) {
      if (lidos.get(travaRef(chave).path)?.atendimentoId === atendimentoId) continue; // já é dele
      tx.set(travaRef(chave), { tipo: t.tipo, recursoId: t.recursoId, casa: t.casa, vaga: 0, atendimentoId });
    }
    for (const v of vagasOcupar)
      tx.set(travaRef(v.chave), { tipo: 'espaco', recursoId: v.t.recursoId, casa: v.t.casa, vaga: v.vaga, atendimentoId: v.atendimentoId });
  });
}

function escreverAtendimento(tx: Transaction, ctx: Contexto, o: Operacao) {
  const ref = doc(ctx.db, 'atendimentos', o.depois.id);
  const aud = doc(collection(ctx.db, 'auditoria'));
  tx.set(aud, {
    acao: o.antes ? (o.depois.ativo === false && o.antes.ativo !== false ? 'INATIVAR' : 'EDITAR') : 'CRIAR',
    colecao: 'atendimentos', docId: o.depois.id, resumo: resumoAtendimento(o.depois),
    mudancas: mudancas(o.antes, o.depois), autor: ctx.uid, autorEmail: ctx.email, em: serverTimestamp(),
  });
  const { id: _id, ...dados } = semIndefinidos(o.depois);
  const carimbo = { atualizadoEm: serverTimestamp(), atualizadoPor: ctx.uid, ultimaAuditoria: aud.id, sincronizacao: 'PENDENTE' };
  if (o.antes) tx.update(ref, { ...dados, ...carimbo });
  else tx.set(ref, { ...dados, ...carimbo, ativo: dados.ativo ?? true, criadoEm: serverTimestamp(), criadoPor: ctx.uid });
}

/** Novo id de atendimento (gerado no aparelho). */
export const novoAtendimentoId = (db: Firestore) => doc(collection(db, 'atendimentos')).id;
