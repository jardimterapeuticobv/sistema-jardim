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
  collection, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, deleteDoc, writeBatch, type Firestore,
} from 'firebase/firestore';
import { aplicar, ConflitoAgenda, novoAtendimentoId } from '../../src/agenda/transacao';
import { agendar, editarSerie, remarcar } from '../../src/agenda/operacoes';
import type { Atendimento } from '../../src/dominio/agenda';
import { manaus } from '../../src/dominio/horario';
import { definirAtivo, lerPrivado, registrar, salvar, type Contexto } from '../../src/dados/repositorio';
import { schemaFuncionario } from '../../src/schemas/funcionario';
import { schemaPaciente } from '../../src/schemas/paciente';
import { criarOrcamento } from '../../src/dados/orcamentos';
import { schemaFrequencia } from '../../src/schemas/frequencia';
import { schemaOrcamento } from '../../src/schemas/orcamento';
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
    const quarta = [{ dia: '3', inicio: '08:00', fim: '18:00' }];
    await setDoc(doc(db, 'funcionarios/f1'), { ...carimbo, nome: 'Ana Teste', vinculo: 'FUNCIONARIO', disponibilidade: quarta });
    await setDoc(doc(db, 'funcionarios/f2'), { ...carimbo, nome: 'Bia Teste', vinculo: 'FUNCIONARIO', disponibilidade: quarta });
    await setDoc(doc(db, 'funcionarios/f3'), { ...carimbo, nome: 'Caio Teste', vinculo: 'FUNCIONARIO', disponibilidade: quarta });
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
  // 10/03/2027 é quarta-feira; os terapeutas da semente atendem quarta das 08:00 às 18:00.
  const at = (over: Partial<Atendimento> = {}): Atendimento => ({
    id: novoAtendimentoId(fs('u-sec')),
    pacienteId: 'p1', pacienteNome: 'João Fictício', servicoId: 's1', servicoNome: 'Terapia ABA', cor: '#7a9e7e',
    terapeutaId: 'f1', terapeutaNome: 'Ana Teste', espacoId: 'patio', espacoNome: 'Pátio', status: 'AGENDADO',
    inicio: manaus(2027, 3, 10, 14), fim: manaus(2027, 3, 10, 15), ...over,
  });
  const criar = (uid: string, a: Atendimento) => aplicar(ctx(uid), [{ antes: null, depois: a }]);
  const ler = async (id: string) => ({ ...(await getDoc(doc(fs('u-admin'), 'atendimentos', id))).data(), id }) as Atendimento;

  it('duas reservas simultâneas do mesmo terapeuta: uma passa, outra é recusada', async () => {
    const r = await Promise.allSettled([
      criar('u-admin', at({ pacienteId: 'p1' })),
      criar('u-sec', at({ pacienteId: 'p2', pacienteNome: 'Maria Fictícia' })),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const falha = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(falha.reason).toBeInstanceOf(ConflitoAgenda);
    expect(String(falha.reason.message)).toMatch(/Ana Teste já atende (João|Maria) Fictíci[oa] das 14:00 às 15:00/);
  });

  it('horário encostado (15:00) não conflita; grava auditoria', async () => {
    await criar('u-sec', at());
    await assertSucceeds(criar('u-sec', at({ inicio: manaus(2027, 3, 10, 15), fim: manaus(2027, 3, 10, 16) })));
    const aud = (await getDocs(collection(fs('u-admin'), 'auditoria'))).docs.map((d) => d.data());
    expect(aud.filter((x) => x.colecao === 'atendimentos' && x.acao === 'CRIAR')).toHaveLength(2);
  });

  it('espaço com capacidade 2 aceita 2 e recusa o 3º', async () => {
    await criar('u-sec', at({ terapeutaId: 'f1', pacienteId: 'p1' }));
    await criar('u-sec', at({ terapeutaId: 'f2', terapeutaNome: 'Bia Teste', pacienteId: 'p2' }));
    await expect(criar('u-sec', at({ terapeutaId: 'f3', terapeutaNome: 'Caio Teste', pacienteId: 'p3' })))
      .rejects.toThrow('Pátio está lotado das 14:00 às 14:15');
  });

  it('fora da disponibilidade: SECRETARIA não agenda; ADMIN só com justificativa', async () => {
    const quinta = { inicio: manaus(2027, 3, 11, 14), fim: manaus(2027, 3, 11, 15) };
    await expect(criar('u-sec', at(quinta))).rejects.toThrow('não está disponível');
    await expect(criar('u-sec', at({ ...quinta, forcado: { justificativa: 'Reposição combinada' } }))).rejects.toThrow();
    await assertSucceeds(criar('u-admin', at({ ...quinta, forcado: { justificativa: 'Reposição combinada' } })));
  });

  it('cancelar libera o horário; desfazer volta a ocupar', async () => {
    const a = at();
    await criar('u-sec', a);
    await aplicar(ctx('u-sec'), [{ antes: await ler(a.id), depois: { ...(await ler(a.id)), status: 'CANCELADO' } }]);
    const b = at({ pacienteId: 'p2', pacienteNome: 'Maria Fictícia' });
    await assertSucceeds(criar('u-sec', b));
    // Desfazer o cancelamento agora conflita com Maria.
    await expect(aplicar(ctx('u-sec'), [{ antes: await ler(a.id), depois: { ...(await ler(a.id)), status: 'AGENDADO' } }]))
      .rejects.toThrow('Ana Teste já atende Maria Fictícia');
  });

  it('remarcar no mesmo horário com outro espaço troca as travas na mesma transação', async () => {
    const a = at();
    await criar('u-sec', a);
    const id = await remarcar(ctx('u-sec'), await ler(a.id), { inicio: a.inicio, fim: a.fim, espacoId: 'sala1', espacoNome: 'Sala 1' });
    expect((await ler(a.id)).status).toBe('REMARCADO');
    expect((await ler(id)).remarcadoDe).toBe(a.id);
    const travas = (await getDocs(collection(fs('u-admin'), 'travas'))).docs.map((d) => d.data());
    expect(travas.filter((t) => t.atendimentoId === id)).toHaveLength(12);
    expect(travas.filter((t) => t.atendimentoId === a.id)).toHaveLength(0);
  });

  it('as rules barram atendimento sem trava e trava de outro dono', async () => {
    const c = ctx('u-sec');
    const a = at();
    await criar('u-sec', a);
    const casa = manaus(2027, 3, 10, 14) / 900_000;
    await assertFails(setDoc(doc(c.db, `travas/terapeuta_f1_${casa}`),
      { tipo: 'terapeuta', recursoId: 'f1', casa, vaga: 0, atendimentoId: 'outro' }));
    await assertFails(deleteDoc(doc(c.db, `travas/terapeuta_f1_${casa}`)));
    // Atendimento gravado direto, com auditoria mas sem travas.
    const lote = writeBatch(c.db);
    const aud = doc(collection(c.db, 'auditoria'));
    lote.set(aud, { acao: 'CRIAR', colecao: 'atendimentos', docId: 'z1', resumo: '', mudancas: [],
      autor: 'u-sec', autorEmail: 'sec@teste.test', em: serverTimestamp() });
    lote.set(doc(c.db, 'atendimentos/z1'), { ...at({ pacienteId: 'p9', terapeutaId: 'f9', inicio: manaus(2027, 3, 10, 9), fim: manaus(2027, 3, 10, 10) }),
      id: null, ativo: true, criadoPor: 'u-sec', criadoEm: serverTimestamp(), atualizadoPor: 'u-sec', atualizadoEm: serverTimestamp(), ultimaAuditoria: aud.id });
    await assertFails(lote.commit());
  });

  it('série semanal: pula a data em conflito e cria as outras; editar "daqui em diante" troca o horário', async () => {
    const c = ctx('u-sec');
    const ocupado = at({ pacienteId: 'p2', pacienteNome: 'Maria Fictícia', inicio: manaus(2027, 3, 17, 14), fim: manaus(2027, 3, 17, 15) });
    await criar('u-sec', ocupado);
    const { id: _id, inicio: _i, fim: _f, status: _s, ...base } = at();
    const r = await agendar(c, base, 'SEMANAL', '2027-03-10', '2027-03-31', '14:00', '15:00', new Set());
    expect(r.criados).toBe(3);
    expect(r.falhas.map((f) => f.data)).toEqual(['2027-03-17']);

    const r2 = await editarSerie(c, r.serieId!, 'PROXIMOS', '2027-03-24',
      { base, horaInicio: '16:00', horaFim: '17:00', dataFim: '2027-03-31' }, new Set());
    expect(r2.criados).toBe(2);
    const todos = (await getDocs(collection(fs('u-admin'), 'atendimentos'))).docs.map((d) => d.data() as Atendimento)
      .filter((a) => a.pacienteId === 'p1' && a.ativo !== false).map((a) => new Date(a.inicio).toISOString());
    expect(todos.sort()).toEqual(['2027-03-10T18:00:00.000Z', '2027-03-24T20:00:00.000Z', '2027-03-31T20:00:00.000Z']);
  });

  it('as rules barram quem burla a lotação: sem vaga do espaço, não grava', async () => {
    const c = ctx('u-sec');
    await criar('u-sec', at({ espacoId: 'sala1', espacoNome: 'Sala 1' }));
    // Outro paciente e terapeuta, na mesma sala lotada, com todas as travas menos a do espaço.
    const a = at({ id: 'z2', pacienteId: 'p2', terapeutaId: 'f2', espacoId: 'sala1', espacoNome: 'Sala 1' });
    const tentar = (extra: object, travarVaga = false) => {
      const lote = writeBatch(c.db);
      const aud = doc(collection(c.db, 'auditoria'));
      lote.set(aud, { acao: 'CRIAR', colecao: 'atendimentos', docId: 'z2', resumo: '', mudancas: [],
        autor: 'u-sec', autorEmail: 'sec@teste.test', em: serverTimestamp() });
      lote.set(doc(c.db, 'atendimentos/z2'), { ...a, ...extra, ativo: true, criadoPor: 'u-sec', criadoEm: serverTimestamp(),
        atualizadoPor: 'u-sec', atualizadoEm: serverTimestamp(), ultimaAuditoria: aud.id });
      for (let casa = a.inicio / 900_000; casa < a.fim / 900_000; casa++) for (const [tipo, recursoId] of [['terapeuta', 'f2'], ['paciente', 'p2']])
        lote.set(doc(c.db, `travas/${tipo}_${recursoId}_${casa}`), { tipo, recursoId, casa, vaga: 0, atendimentoId: 'z2' });
      if (travarVaga) for (let casa = a.inicio / 900_000; casa < a.fim / 900_000; casa++)
        lote.set(doc(c.db, `travas/espaco_patio_${casa}_0`), { tipo: 'espaco', recursoId: 'patio', casa, vaga: 0, atendimentoId: 'z2' });
      return lote.commit();
    };
    await assertFails(tentar({}));
    await assertFails(tentar({ vagaIni: 0, vagaFim: 0 })); // a vaga é de outro atendimento
    // Controle: o mesmo lote passa quando a vaga (no pátio) vem travada junto.
    await assertFails(tentar({ espacoId: 'patio', vagaIni: 0, vagaFim: 0 }));
    await assertSucceeds(tentar({ espacoId: 'patio', vagaIni: 0, vagaFim: 0 }, true));
  });

  it('atendimento antigo, sem a vaga gravada, continua podendo ser confirmado', async () => {
    const a = at();
    await criar('u-sec', a);
    await env.withSecurityRulesDisabled(async (x) => {
      const db = (x.firestore() as unknown as { _delegate: Firestore })._delegate;
      await updateDoc(doc(db, 'atendimentos', a.id), { vagaIni: deleteField(), vagaFim: deleteField() });
    });
    const antes = await ler(a.id);
    expect(antes.vagaIni).toBeUndefined();
    await assertSucceeds(aplicar(ctx('u-sec'), [{ antes, depois: { ...antes, status: 'PRESENTE' } }]));
    expect((await ler(a.id)).vagaIni).toBe(0);
  });
});

describe('Fase 4: frequência, orçamentos e lembretes', () => {
  const arquivo = { fileId: 'x1', nome: 'folha.pdf', mime: 'application/pdf' };
  const folha = { funcionario: 'f1', funcionarioNome: 'Ana Teste', mes: '2026-11', arquivo };
  const orc = { interessado: 'Família Fictícia', validade: '2027-01-31', itens: [{ descricao: 'Avaliação', quantidade: 1, valor: 100 }] };

  it('SECRETARIA envia e troca a frequência; id e mês precisam bater', async () => {
    const c = ctx('u-sec');
    const id = await salvar(c, schemaFrequencia, null, folha, null);
    expect(id).toBe('f1_2026-11');
    await assertSucceeds(salvar(c, schemaFrequencia, id, { ...folha, arquivo: { ...arquivo, fileId: 'x2' } }, folha));
    await assertFails(salvar(c, { ...schemaFrequencia, idDe: () => 'f2_2026-11' }, null, folha, null));
    await assertFails(salvar(c, schemaFrequencia, null, { ...folha, mes: '2026-13' }, null));
    await assertFails(deleteDoc(doc(c.db, 'frequencias', id)));
  });
  it('SECRETARIA não lê nem cria orçamento, e não lê lembretes', async () => {
    const c = ctx('u-sec');
    await criarOrcamento(ctx('u-admin'), orc, [], '2026');
    await assertFails(getDoc(doc(c.db, 'orcamentos/ORC-2026-001')));
    await assertFails(getDocs(collection(c.db, 'orcamentos')));
    await assertFails(criarOrcamento(c, orc, [], '2026'));
    await assertFails(getDocs(collection(c.db, 'lembretes')));
  });
  it('orçamentos simultâneos recebem números diferentes', async () => {
    const c = ctx('u-admin');
    const ids = await Promise.all([criarOrcamento(c, orc, [], '2026'), criarOrcamento(c, orc, [], '2026')]);
    expect(ids.sort()).toEqual(['ORC-2026-001', 'ORC-2026-002']);
  });
  it('ADMIN muda o status; número não muda; não nasce aprovado', async () => {
    const c = ctx('u-admin');
    const id = await criarOrcamento(c, orc, [], '2026');
    const atual = (await getDoc(doc(c.db, 'orcamentos', id))).data()!;
    await assertSucceeds(salvar(c, schemaOrcamento, id, { ...atual, status: 'ENVIADO' }, atual));
    await assertFails(updateDoc(doc(c.db, 'orcamentos', id), { numero: 'ORC-2026-009' }));
    await assertFails(salvar(c, schemaOrcamento, null, { ...orc, numero: 'ORC-2026-050', status: 'APROVADO' }, null));
  });
  it('lembretes: só a ponte grava, só o ADMIN lê', async () => {
    const db = fs('u-admin');
    await assertSucceeds(getDocs(collection(db, 'lembretes')));
    await assertFails(setDoc(doc(db, 'lembretes/x'), { status: 'ENVIADO' }));
  });
  it('aniversário do funcionário: a equipe vê dia e mês, não o ano', async () => {
    const id = await salvar(ctx('u-admin'), schemaFuncionario, null, { nome: 'Davi Teste', vinculo: 'FUNCIONARIO', nascimento: '1990-05-07' }, null);
    const pub = (await getDoc(doc(fs('u-sec'), 'funcionarios', id))).data()!;
    expect(pub.aniversario).toBe('05-07');
    expect(pub.nascimento).toBeUndefined();
  });
});
