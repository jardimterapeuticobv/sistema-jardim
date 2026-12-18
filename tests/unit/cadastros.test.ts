import { describe, expect, it } from 'vitest';
import {
  especialidadesDoFuncionario, exigeAutorizados, idade, menorDeIdade, nomePasta,
  regrasBloqueios, regrasDisponibilidade, regrasPaciente, terapeutasDoServico,
} from '../../src/dominio/cadastros';
import { normalizar, validar } from '../../src/dominio/schema';
import { schemaPaciente } from '../../src/schemas/paciente';
import { schemaFuncionario } from '../../src/schemas/funcionario';
import { schemaServico } from '../../src/schemas/base';

const HOJE = '2026-12-17';
const FOTO = { fileId: 'f1', nome: 'foto.jpg', mime: 'image/jpeg' };

describe('idade e menoridade', () => {
  it('17 anos e 11 meses é menor; 18 anos completos não é', () => {
    expect(idade('2009-01-17', HOJE)).toBe(17);
    expect(menorDeIdade('2009-01-17', HOJE)).toBe(true);
    expect(idade('2008-12-17', HOJE)).toBe(18);
    expect(menorDeIdade('2008-12-17', HOJE)).toBe(false);
  });
  it('véspera do aniversário de 18 ainda é menor', () => {
    expect(menorDeIdade('2008-12-18', HOJE)).toBe(true);
  });
  it('nascido em 29/02 faz aniversário em 01/03 nos anos comuns', () => {
    expect(idade('2008-02-29', '2026-02-28')).toBe(17);
    expect(idade('2008-02-29', '2026-03-01')).toBe(18);
  });
});

describe('retirada do paciente', () => {
  const contato = (extra: Record<string, unknown> = {}) =>
    ({ nome: 'Mãe Fictícia', parentesco: 'Mãe', cpf: '52998224725', ...extra });

  it('menor sem autorizado: erro', () => {
    const e = regrasPaciente({ nascimento: '2018-05-01', contatos: [contato()] }, HOJE);
    expect(e.contatos).toMatch(/de 1 a 3 autorizados/);
  });
  it('adulto sem acompanhamento não precisa de autorizado', () => {
    expect(exigeAutorizados({ nascimento: '1990-01-01' }, HOJE)).toBe(false);
    expect(regrasPaciente({ nascimento: '1990-01-01', contatos: [] }, HOJE)).toEqual({});
  });
  it('adulto que precisa de acompanhamento exige autorizado', () => {
    expect(exigeAutorizados({ nascimento: '1990-01-01', precisaAcompanhamento: true }, HOJE)).toBe(true);
  });
  it('autorizado precisa de foto', () => {
    const e = regrasPaciente({ nascimento: '2018-05-01', contatos: [contato({ autorizadoRetirar: true })] }, HOJE);
    expect(e).toEqual({ 'contatos.0.foto': 'Autorizado a retirar precisa de foto.' });
    expect(regrasPaciente({ nascimento: '2018-05-01', contatos: [contato({ autorizadoRetirar: true, foto: FOTO })] }, HOJE)).toEqual({});
  });
  it('no máximo 3 autorizados', () => {
    const quatro = Array.from({ length: 4 }, () => contato({ autorizadoRetirar: true, foto: FOTO }));
    expect(regrasPaciente({ nascimento: '2018-05-01', contatos: quatro }, HOJE).contatos).toMatch(/No máximo 3/);
  });
  it('contato precisa de CPF ou RG; lembrete precisa de e-mail', () => {
    const e = regrasPaciente({ nascimento: '1990-01-01', contatos: [{ nome: 'Avó', parentesco: 'Avó', recebeLembrete: true }] }, HOJE);
    expect(e).toEqual({ 'contatos.0.cpf': 'Informe CPF ou RG.', 'contatos.0.email': 'Para receber lembrete, informe o e-mail.' });
    expect(regrasPaciente({ nascimento: '1990-01-01', contatos: [{ nome: 'Avó', parentesco: 'Avó', rg: '1234567' }] }, HOJE)).toEqual({});
  });
  it('schema completo: CPF inválido dentro da lista aparece com caminho', () => {
    const d = normalizar(schemaPaciente, {
      nome: 'Criança Fictícia', nascimento: '2018-05-01',
      contatos: [{ nome: 'Pai Fictício', parentesco: 'Pai', cpf: '111.111.111-11', autorizadoRetirar: true, foto: FOTO }],
    });
    expect(validar(schemaPaciente, d, { hoje: HOJE })).toEqual({ 'contatos.0.cpf': 'CPF inválido.' });
  });
});

describe('disponibilidade e bloqueios', () => {
  it('aceita vários blocos no mesmo dia, sem sobreposição', () => {
    expect(regrasDisponibilidade([
      { dia: '1', inicio: '08:00', fim: '12:00' },
      { dia: '1', inicio: '14:00', fim: '18:00' },
      { dia: '2', inicio: '08:00', fim: '12:00' },
    ])).toEqual({});
  });
  it('recusa sobreposição, fim antes do início e fora da grade', () => {
    expect(regrasDisponibilidade([
      { dia: '1', inicio: '08:00', fim: '12:00' },
      { dia: '1', inicio: '11:00', fim: '13:00' },
      { dia: '3', inicio: '10:00', fim: '09:00' },
      { dia: '4', inicio: '10:10', fim: '11:00' },
    ])).toEqual({
      'disponibilidade.1.inicio': 'Sobrepõe outro bloco do mesmo dia (08:00–12:00).',
      'disponibilidade.2.fim': 'O fim precisa ser depois do início.',
      'disponibilidade.3.inicio': 'Use horários de 15 em 15 minutos.',
    });
  });
  it('bloco encostado (12:00) não sobrepõe', () => {
    expect(regrasDisponibilidade([{ dia: '1', inicio: '08:00', fim: '12:00' }, { dia: '1', inicio: '12:00', fim: '13:00' }])).toEqual({});
  });
  it('bloqueio com data final antes da inicial', () => {
    expect(regrasBloqueios([{ tipo: 'FERIAS', inicio: '2027-01-10', fim: '2027-01-05' }])).toEqual({ 'bloqueios.0.fim': 'A data final é antes da inicial.' });
  });
});

describe('funcionário', () => {
  it('prestador exige CNPJ e razão social; estagiário, dados do estágio', () => {
    const p = normalizar(schemaFuncionario, { nome: 'Ana Teste', vinculo: 'PRESTADOR_SERVICO' });
    expect(Object.keys(validar(schemaFuncionario, p))).toEqual(['cnpj', 'razaoSocial']);
    const e = normalizar(schemaFuncionario, { nome: 'Bia Teste', vinculo: 'ESTAGIARIO' });
    expect(Object.keys(validar(schemaFuncionario, e))).toEqual(['instituicao', 'curso', 'fimEstagio']);
  });
  it('só aparece como terapeuta quem atua no serviço e está ativo', () => {
    const fs = [
      { id: 'a', nome: 'Ana', servicos: ['aba', 'psico'] },
      { id: 'b', nome: 'Bia', servicos: ['psico'] },
      { id: 'c', nome: 'Caio', servicos: ['aba'], ativo: false },
      { id: 'd', nome: 'Duda' },
    ];
    expect(terapeutasDoServico(fs, 'aba').map((f) => f.id)).toEqual(['a']);
    expect(terapeutasDoServico(fs, 'psico').map((f) => f.id)).toEqual(['a', 'b']);
  });
  it('especialidades vêm dos serviços, sem repetir', () => {
    const mapa = new Map([['aba', 'e-aba'], ['aba-grupo', 'e-aba'], ['psico', 'e-psi']]);
    expect(especialidadesDoFuncionario(['aba', 'aba-grupo', 'psico'], mapa)).toEqual(['e-aba', 'e-psi']);
  });
});

describe('serviço e pastas', () => {
  it('duração em múltiplos de 15 minutos', () => {
    const base = { nome: 'Terapia ABA', especialidade: 'e1', cobranca: 'POR_SESSAO', cor: '#7a9e7e' };
    expect(validar(schemaServico, normalizar(schemaServico, { ...base, duracao: 50 }))).toEqual({ duracao: 'Use múltiplos de 15.' });
    expect(validar(schemaServico, normalizar(schemaServico, { ...base, duracao: 60 }))).toEqual({});
  });
  it('nome de pasta com id curto e sem barras', () => {
    expect(nomePasta('Ana/Souza', 'abcdef123')).toBe('Ana-Souza - abcdef');
  });
});
