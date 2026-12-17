// Testes das Security Rules no emulador. Dados 100% fictícios.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, type Firestore } from 'firebase/firestore';
import { reservar, ConflitoAgenda, type NovoAtendimento } from '../../src/agenda/reservar';
import { manaus } from '../../src/dominio/horario';

let env: RulesTestEnvironment;

// rules-unit-testing devolve a API "compat"; _delegate é a instância modular.
const fs = (uid: string | null): Firestore => {
  const ctx = uid ? env.authenticatedContext(uid) : env.unauthenticatedContext();
  return (ctx.firestore() as unknown as { _delegate: Firestore })._delegate;
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-jardim',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = (ctx.firestore() as unknown as { _delegate: Firestore })._delegate;
    await setDoc(doc(db, 'usuarios/u-admin'), { perfil: 'ADMIN', ativo: true });
    await setDoc(doc(db, 'usuarios/u-sec'), { perfil: 'SECRETARIA', ativo: true });
    await setDoc(doc(db, 'usuarios/u-inativa'), { perfil: 'ADMIN', ativo: false });
    await setDoc(doc(db, 'servicos/s1'), { nome: 'Terapia ABA' });
    await setDoc(doc(db, 'espacos/sala1'), { nome: 'Sala 1', capacidade: 1 });
    await setDoc(doc(db, 'espacos/patio'), { nome: 'Pátio', capacidade: 2 });
    await setDoc(doc(db, 'funcionarios/f1'), { nome: 'Ana Teste', vinculo: 'FUNCIONARIO' });
    await setDoc(doc(db, 'funcionarios/f1/privado/ficha'), { cpf: '00000000000' });
  });
});

describe('perfis', () => {
  it('sem login não lê nada', async () => {
    await assertFails(getDoc(doc(fs(null), 'servicos/s1')));
  });
  it('usuário inativo não lê', async () => {
    await assertFails(getDoc(doc(fs('u-inativa'), 'servicos/s1')));
  });
  it('desconhecido (sem documento em usuarios) não lê', async () => {
    await assertFails(getDoc(doc(fs('u-estranho'), 'servicos/s1')));
  });
});

describe('SECRETARIA', () => {
  it('lê serviços, mas não cria nem edita cadastros-base', async () => {
    const db = fs('u-sec');
    await assertSucceeds(getDoc(doc(db, 'servicos/s1')));
    await assertFails(setDoc(doc(db, 'servicos/s2'), { nome: 'X' }));
    await assertFails(updateDoc(doc(db, 'espacos/sala1'), { capacidade: 5 }));
    await assertFails(setDoc(doc(db, 'especialidades/e1'), { nome: 'X' }));
    await assertFails(updateDoc(doc(db, 'funcionarios/f1'), { nome: 'Outro' }));
  });
  it('não lê dados privados do funcionário (CPF, RG, contratos)', async () => {
    const db = fs('u-sec');
    await assertSucceeds(getDoc(doc(db, 'funcionarios/f1')));
    await assertFails(getDoc(doc(db, 'funcionarios/f1/privado/ficha')));
  });
  it('não lê auditoria nem altera usuários', async () => {
    const db = fs('u-sec');
    await assertFails(getDoc(doc(db, 'auditoria/a1')));
    await assertFails(updateDoc(doc(db, 'usuarios/u-sec'), { perfil: 'ADMIN' }));
  });
  it('cria e edita paciente, mas não exclui', async () => {
    const db = fs('u-sec');
    await assertSucceeds(setDoc(doc(db, 'pacientes/p1'), { nome: 'Criança Fictícia' }));
    await assertFails(deleteDoc(doc(db, 'pacientes/p1')));
  });
});

describe('ADMIN', () => {
  it('escreve cadastros-base e lê dados privados', async () => {
    const db = fs('u-admin');
    await assertSucceeds(setDoc(doc(db, 'servicos/s2'), { nome: 'Recreação' }));
    await assertSucceeds(getDoc(doc(db, 'funcionarios/f1/privado/ficha')));
  });
  it('nem o ADMIN apaga de verdade', async () => {
    await assertFails(deleteDoc(doc(fs('u-admin'), 'servicos/s1')));
  });
});

describe('agenda: conflito e concorrência', () => {
  const base = (over: Partial<NovoAtendimento> = {}): NovoAtendimento => ({
    pacienteId: 'p1', pacienteNome: 'João Fictício',
    terapeutaId: 'f1', terapeutaNome: 'Ana Teste',
    servicoId: 's1', espacoId: 'patio',
    inicio: manaus(2027, 3, 10, 14), fim: manaus(2027, 3, 10, 15),
    ...over,
  });

  it('duas reservas simultâneas do mesmo terapeuta: uma passa, outra é recusada', async () => {
    const r = await Promise.allSettled([
      reservar(fs('u-admin'), 'u-admin', base({ pacienteId: 'p1' })),
      reservar(fs('u-sec'), 'u-sec', base({ pacienteId: 'p2', pacienteNome: 'Maria Fictícia' })),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const falha = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(falha.reason).toBeInstanceOf(ConflitoAgenda);
    expect(String(falha.reason.message)).toContain('Ana Teste já tem atendimento das 14:00 às 15:00');
  });

  it('horário encostado (15:00) não conflita', async () => {
    const db = fs('u-sec');
    await reservar(db, 'u-sec', base());
    await expect(
      reservar(db, 'u-sec', base({ inicio: manaus(2027, 3, 10, 15), fim: manaus(2027, 3, 10, 16) })),
    ).resolves.toBeTruthy();
  });

  it('espaço com capacidade 2 aceita 2 e recusa o 3º', async () => {
    const db = fs('u-sec');
    await reservar(db, 'u-sec', base({ terapeutaId: 't1', pacienteId: 'p1' }));
    await reservar(db, 'u-sec', base({ terapeutaId: 't2', pacienteId: 'p2' }));
    await expect(reservar(db, 'u-sec', base({ terapeutaId: 't3', pacienteId: 'p3' }))).rejects.toThrow(
      'O espaço está lotado',
    );
  });

  it('as rules barram trava duplicada mesmo burlando a tela', async () => {
    const db = fs('u-sec');
    const id = await reservar(db, 'u-sec', base());
    const casa = manaus(2027, 3, 10, 14) / (15 * 60_000);
    await assertFails(setDoc(doc(db, `travas/terapeuta_f1_${casa}`), { atendimentoId: id }));
  });
});
