// Borda com o Firestore: grava um atendimento e suas travas numa única transação.
// Se outra pessoa reservar o mesmo horário ao mesmo tempo, o Firestore repete a
// transação; na repetição a trava já existe e a reserva é recusada com texto claro.
// As Security Rules garantem o mesmo resultado mesmo que a tela seja burlada.

import {
  type Firestore,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { casas, horaManaus, type Intervalo } from '../dominio/horario';

export interface NovoAtendimento extends Intervalo {
  pacienteId: string;
  pacienteNome: string;
  terapeutaId: string;
  terapeutaNome: string;
  servicoId: string;
  espacoId: string;
}

export class ConflitoAgenda extends Error {}

export async function reservar(db: Firestore, uid: string, a: NovoAtendimento): Promise<string> {
  const ref = doc(collection(db, 'atendimentos'));
  const lista = casas(a);
  const trava = (tipo: string, id: string, casa: number) => doc(db, 'travas', `${tipo}_${id}_${casa}`);

  await runTransaction(db, async (tx) => {
    // 1. Ler tudo antes de escrever (exigência do Firestore).
    const espaco = await tx.get(doc(db, 'espacos', a.espacoId));
    const capacidade = Number(espaco.data()?.capacidade ?? 0);
    if (capacidade < 1) throw new ConflitoAgenda('Espaço não encontrado ou sem capacidade.');

    const terap = await Promise.all(lista.map((c) => tx.get(trava('terapeuta', a.terapeutaId, c))));
    const pac = await Promise.all(lista.map((c) => tx.get(trava('paciente', a.pacienteId, c))));
    const esp = await Promise.all(lista.map((c) => tx.get(trava('espaco', a.espacoId, c))));

    // 2. Conflitos em texto claro.
    const faixa = `das ${horaManaus(a.inicio)} às ${horaManaus(a.fim)}`;
    if (terap.some((s) => s.exists())) throw new ConflitoAgenda(`${a.terapeutaNome} já tem atendimento ${faixa}.`);
    if (pac.some((s) => s.exists())) throw new ConflitoAgenda(`${a.pacienteNome} já tem atendimento ${faixa}.`);
    if (esp.some((s) => ((s.data()?.atendimentos as string[] | undefined)?.length ?? 0) >= capacidade))
      throw new ConflitoAgenda(`O espaço está lotado ${faixa}.`);

    // 3. Gravar atendimento e travas.
    tx.set(ref, {
      ...a,
      status: 'AGENDADO',
      sincronizacao: 'PENDENTE',
      ativo: true,
      criadoPor: uid,
      criadoEm: serverTimestamp(),
      atualizadoPor: uid,
      atualizadoEm: serverTimestamp(),
    });
    lista.forEach((c, i) => {
      tx.set(trava('terapeuta', a.terapeutaId, c), { atendimentoId: ref.id });
      tx.set(trava('paciente', a.pacienteId, c), { atendimentoId: ref.id });
      const atuais = (esp[i].data()?.atendimentos as string[] | undefined) ?? [];
      tx.set(trava('espaco', a.espacoId, c), { espacoId: a.espacoId, atendimentos: [...atuais, ref.id] });
    });
  });

  return ref.id;
}
