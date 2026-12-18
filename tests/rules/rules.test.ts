// Testes das Security Rules no emulador. Dados 100% fictícios.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, deleteDoc, writeBatch, type Firestore,
} from 'firebase/firestore';
import { reservar, ConflitoAgenda, type NovoAtendimento } from '../../src/agenda/reservar';
import { manaus } from '../../src/dominio/horario';
import { definirAtivo, lerPrivado, registrar, salvar, type Contexto } from '../../src/dados/repositorio';
import { schemaFuncionario } from '../../src/schemas/funcionario';
import { schemaPaciente } from '../../src/schemas/paciente';
import type { Schema } from '../../src/dominio/schema';
import { schemaUsuario } from '../../src/schemas/usuario';
import { schemaClinica } from '../../src/schemas/clinica';

let env: RulesTestEnvironment;

// Pessoas fictícias: uid -> e-mail.
const EMAIL: Record<string, string> = {
  'u-admin': 'admin@teste.test',
  'u-sec': 'sec@teste.test',
  'u-inativa': 'inativa@teste.test',
  'u-estranho': 'estranho@teste.test',
};

// rules-unit-testing devolve a API "compat"; _delegate é a instância modular.
const fs = (uid: string | null, verificado = true): Firestore => {
  const ctx = uid
    ? env.authenticatedContext(uid, { email: EMAIL[uid], email_verified: verificado })
    : env.unauthenticatedContext();
  return (ctx.firestore() as unknown as { _delegate: Firestore })._delegate;
};
const ctx = (uid: string): Contexto => ({ db: fs(uid), uid, email: EMAIL[uid] });

// Schemas mínimos para os testes (os reais chegam na Fase 2).
const mini = (colecao: string): Schema => ({
  colecao, titulo: colecao, tituloPlural: colecao, rotulo: (d) => String(d.nome),
  campos: [{ nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true }],
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-jardim',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = (c.firestore() as unknown as { _delegate: Firestore })._delegate;
    const carimbo = { ativo: true, criadoPor: 'semente', criadoEm: new Date(0) };
    await setDoc(doc(db, 'usuarios/admin@teste.test'), { ...carimbo, email: 'admin@teste.test', nome: 'Admin', perfil: 'ADMIN' });
    await setDoc(doc(db, 'usuarios/sec@teste.test'), { ...carimbo, email: 'sec@teste.test', nome: 'Sec', perfil: 'SECRETARIA' });
    await setDoc(doc(db, 'usuarios/inativa@teste.test'), { ...carimbo, email: 'inativa@teste.test', perfil: 'ADMIN', ativo: false });
    await setDoc(doc(db, 'servicos/s1'), { ...carimbo, nome: 'Terapia ABA' });
    await setDoc(doc(db, 'espacos/sala1'), { ...carimbo, nome: 'Sala 1', capacidade: 1 });
    await setDoc(doc(db, 'espacos/patio'), { ...carimbo, nome: 'Pátio', capacidade: 2 });
    await setDoc(doc(db, 'funcionarios/f1'), { ...carimbo, nome: 'Ana Teste', vinculo: 'FUNCIONARIO' });
    await setDoc(doc(db, 'funcionarios/f1/privado/ficha'), { cpf: '00000000000' });
    await setDoc(doc(db, 'pacientes/p0'), { ...carimbo, nome: 'Paciente Semente' });
  });
});

describe('perfis', () => {
  it('sem login não lê nada', async () => {
    await assertFails(getDoc(doc(fs(null), 'servicos/s1')));
  });
  it('usuário inativo não lê', async () => {
    await assertFails(getDoc(doc(fs('u-inativa'), 'servicos/s1')));
  });
  it('desconhecido (e-mail fora de usuarios) não lê', async () => {
    await assertFails(getDoc(doc(fs('u-estranho'), 'servicos/s1')));
  });
  it('e-mail não verificado não entra', async () => {
    await assertFails(getDoc(doc(fs('u-admin', false), 'servicos/s1')));
  });
  it('cada um lê o próprio perfil; SECRETARIA não lê o dos outros', async () => {
    await assertSucceeds(getDoc(doc(fs('u-sec'), 'usuarios/sec@teste.test')));
    await assertSucceeds(getDoc(doc(fs('u-estranho'), 'usuarios/estranho@teste.test')));
    await assertFails(getDoc(doc(fs('u-sec'), 'usuarios/admin@teste.test')));
  });
});

describe('SECRETARIA', () => {
  it('lê serviços, mas não cria nem edita cadastros-base (nem com auditoria)', async () => {
    const c = ctx('u-sec');
    await assertSucceeds(getDoc(doc(c.db, 'servicos/s1')));
    await assertFails(salvar(c, mini('servicos'), null, { nome: 'X' }, null));
    await assertFails(salvar(c, mini('especialidades'), null, { nome: 'X' }, null));
    await assertFails(salvar(c, mini('funcionarios'), 'f1', { nome: 'Outro' }, { nome: 'Ana Teste' }));
    await assertFails(updateDoc(doc(c.db, 'espacos/sala1'), { capacidade: 5 }));
  });
  it('não lê dados privados do funcionário (CPF, RG, contratos)', async () => {
    const db = fs('u-sec');
    await assertSucceeds(getDoc(doc(db, 'funcionarios/f1')));
    await assertFails(getDoc(doc(db, 'funcionarios/f1/privado/ficha')));
  });
  it('não lê auditoria, não altera usuários nem configurações', async () => {
    const c = ctx('u-sec');
    await assertFails(getDocs(collection(c.db, 'auditoria')));
    await assertFails(salvar(c, schemaUsuario, 'sec@teste.test',
      { nome: 'Sec', email: 'sec@teste.test', perfil: 'ADMIN' }, { nome: 'Sec', email: 'sec@teste.test', perfil: 'SECRETARIA' }));
    await assertFails(salvar(c, schemaClinica, null, { nome: 'Clínica Teste' }, null));
  });
  it('cria, edita e inativa paciente, mas não exclui', async () => {
    const c = ctx('u-sec');
    const id = await salvar(c, mini('pacientes'), null, { nome: 'Criança Fictícia' }, null);
    await assertSucceeds(salvar(c, mini('pacientes'), id, { nome: 'Criança Fictícia 2' }, { nome: 'Criança Fictícia' }));
    await assertSucceeds(definirAtivo(c, mini('pacientes'), id, { nome: 'Criança Fictícia 2' }, false));
    await assertFails(deleteDoc(doc(c.db, 'pacientes', id)));
  });
});

describe('ADMIN', () => {
  it('escreve cadastros-base e lê dados privados', async () => {
    const c = ctx('u-admin');
    await assertSucceeds(salvar(c, mini('servicos'), null, { nome: 'Recreação' }, null));
    await assertSucceeds(getDoc(doc(c.db, 'funcionarios/f1/privado/ficha')));
  });
  it('nem o ADMIN apaga de verdade', async () => {
    await assertFails(deleteDoc(doc(fs('u-admin'), 'servicos/s1')));
  });
  it('cadastra usuário pelo e-mail e a pessoa já consegue entrar', async () => {
    const c = ctx('u-admin');
    await assertSucceeds(salvar(c, schemaUsuario, null, { nome: 'Nova', email: 'Estranho@Teste.test', perfil: 'SECRETARIA' }, null));
    await assertSucceeds(getDoc(doc(fs('u-estranho'), 'servicos/s1')));
  });
  it('não tira o próprio acesso de ADMIN', async () => {
    const c = ctx('u-admin');
    const eu = { nome: 'Admin', email: 'admin@teste.test', perfil: 'ADMIN' };
    await assertFails(salvar(c, schemaUsuario, 'admin@teste.test', { ...eu, perfil: 'SECRETARIA' }, eu));
    await assertFails(definirAtivo(c, schemaUsuario, 'admin@teste.test', eu, false));
    await assertSucceeds(definirAtivo(c, schemaUsuario, 'sec@teste.test', { nome: 'Sec', email: 'sec@teste.test' }, false));
  });
  it('lê a auditoria com o que mudou', async () => {
    const c = ctx('u-admin');
    await salvar(c, mini('servicos'), 's1', { nome: 'Terapia ABA Intensiva' }, { nome: 'Terapia ABA' });
    const linhas = (await getDocs(collection(c.db, 'auditoria'))).docs.map((d) => d.data());
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      acao: 'EDITAR', colecao: 'servicos', docId: 's1', autor: 'u-admin', autorEmail: 'admin@teste.test',
      mudancas: [{ campo: 'nome', de: 'Terapia ABA', para: 'Terapia ABA Intensiva' }],
    });
  });
});

describe('cadastros da Fase 2', () => {
  const func = { nome: 'Bia Teste', vinculo: 'FUNCIONARIO', servicos: ['s1'], cpf: '52998224725', rg: '1234567',
    email: 'bia@teste.test', disponibilidade: [{ dia: '1', inicio: '08:00', fim: '12:00' }] };

  it('ADMIN grava funcionário: CPF vai para a ficha privada, que a SECRETARIA não lê', async () => {
    const c = ctx('u-admin');
    const id = await salvar(c, schemaFuncionario, null, func, null);
    const pub = (await getDoc(doc(c.db, 'funcionarios', id))).data()!;
    expect(pub.cpf).toBeUndefined();
    expect(pub.disponibilidade).toHaveLength(1);
    expect((await lerPrivado(c.db, 'funcionarios', id))?.cpf).toBe('52998224725');
    await assertSucceeds(getDoc(doc(fs('u-sec'), 'funcionarios', id)));
    await assertFails(getDoc(doc(fs('u-sec'), 'funcionarios', id, 'privado', 'ficha')));
    // Edição atualiza as duas partes no mesmo lote.
    const atual = { ...pub, ...(await lerPrivado(c.db, 'funcionarios', id)) };
    await assertSucceeds(salvar(c, schemaFuncionario, id, { ...func, rg: '7654321' }, atual, { privadoExiste: true }));
  });
  it('SECRETARIA não grava funcionário nem ficha privada', async () => {
    await assertFails(salvar(ctx('u-sec'), schemaFuncionario, null, func, null));
  });
  it('SECRETARIA cadastra paciente menor com autorizado (foto) e contatos', async () => {
    const c = ctx('u-sec');
    const p = { nome: 'Criança Fictícia', nascimento: '2019-03-10', contatos: [
      { nome: 'Mãe Fictícia', parentesco: 'Mãe', rg: '1234567', autorizadoRetirar: true,
        foto: { fileId: 'x', nome: 'foto.jpg', mime: 'image/jpeg' } }] };
    const id = await salvar(c, schemaPaciente, null, p, null);
    expect((await getDoc(doc(c.db, 'pacientes', id))).data()?.contatos[0].nome).toBe('Mãe Fictícia');
  });
});

describe('auditoria obrigatória', () => {
  it('gravar sem linha de auditoria é recusado', async () => {
    const db = fs('u-admin');
    await assertFails(setDoc(doc(db, 'servicos/s9'), {
      nome: 'X', ativo: true, criadoPor: 'u-admin', criadoEm: serverTimestamp(),
      atualizadoPor: 'u-admin', atualizadoEm: serverTimestamp(),
    }));
  });
  it('auditoria apontando para outro registro é recusada', async () => {
    const db = fs('u-admin');
    const lote = writeBatch(db);
    const aud = doc(collection(db, 'auditoria'));
    lote.set(aud, { acao: 'CRIAR', colecao: 'servicos', docId: 'OUTRO', resumo: '', mudancas: [],
      autor: 'u-admin', autorEmail: 'admin@teste.test', em: serverTimestamp() });
    lote.set(doc(db, 'servicos/s9'), { nome: 'X', ativo: true, criadoPor: 'u-admin', criadoEm: serverTimestamp(),
      atualizadoPor: 'u-admin', atualizadoEm: serverTimestamp(), ultimaAuditoria: aud.id });
    await assertFails(lote.commit());
  });
  it('não dá para forjar o autor nem mexer na auditoria depois', async () => {
    const c = ctx('u-sec');
    await assertFails(setDoc(doc(c.db, 'auditoria/x'), { acao: 'VER', colecao: 'pacientes', docId: 'p0', resumo: '',
      mudancas: [], autor: 'u-admin', autorEmail: 'admin@teste.test', em: serverTimestamp() }));
    await assertSucceeds(registrar(c, 'VER', 'pacientes', 'p0', 'Paciente Semente'));
    await env.withSecurityRulesDisabled(async (x) => {
      const db = (x.firestore() as unknown as { _delegate: Firestore })._delegate;
      await setDoc(doc(db, 'auditoria/fixa'), { acao: 'VER', autor: 'u-admin' });
    });
    await assertFails(updateDoc(doc(fs('u-admin'), 'auditoria/fixa'), { acao: 'EDITAR' }));
    await assertFails(deleteDoc(doc(fs('u-admin'), 'auditoria/fixa')));
  });
  it('edição não pode trocar quem criou', async () => {
    const c = ctx('u-admin');
    const id = await salvar(c, mini('servicos'), null, { nome: 'Novo' }, null);
    const lote = writeBatch(c.db);
    const aud = doc(collection(c.db, 'auditoria'));
    lote.set(aud, { acao: 'EDITAR', colecao: 'servicos', docId: id, resumo: '', mudancas: [],
      autor: 'u-admin', autorEmail: 'admin@teste.test', em: serverTimestamp() });
    lote.update(doc(c.db, 'servicos', id), { criadoPor: 'outra', atualizadoPor: 'u-admin',
      atualizadoEm: serverTimestamp(), ultimaAuditoria: aud.id });
    await assertFails(lote.commit());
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
