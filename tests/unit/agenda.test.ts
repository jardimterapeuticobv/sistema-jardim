import { describe, expect, it } from 'vitest';
import {
  bloqueioNo, cabeNaDisponibilidade, conflitos, datasDaSerie, diaDaSemana, instante, ocupa, ocorrencias,
  problemaSerie, resumoSemanal, segundaDaSemana, situacaoTerapeuta, somarMeses, sugerirHorarios,
  type Atendimento, type Pedido, type Recursos,
} from '../../src/dominio/agenda';

// 2027-03-10 é quarta-feira.
const at = (over: Partial<Atendimento>): Atendimento => ({
  id: 'x', pacienteId: 'p1', pacienteNome: 'João', servicoId: 's1', servicoNome: 'Terapia ABA', cor: '#7a9e7e',
  terapeutaId: 't1', terapeutaNome: 'Ana', espacoId: 'e1', espacoNome: 'Sala 1', status: 'AGENDADO',
  inicio: instante('2027-03-10', '14:00'), fim: instante('2027-03-10', '15:00'), ...over,
});
const pedido = (over: Partial<Pedido> = {}): Pedido => ({
  terapeutaId: 't1', terapeutaNome: 'Ana', pacienteId: 'p2', pacienteNome: 'Maria', espacoId: 'e2',
  inicio: instante('2027-03-10', '14:00'), fim: instante('2027-03-10', '15:00'), ...over,
});
const recursos = (over: Partial<Recursos> = {}): Recursos => ({
  terapeuta: { nome: 'Ana', disponibilidade: [{ dia: '3', inicio: '08:00', fim: '18:00' }] },
  espaco: { nome: 'Sala 2', capacidade: 1 },
  ...over,
});

describe('série semanal e quinzenal', () => {
  it('semanal atravessa virada de mês', () => {
    expect(datasDaSerie('SEMANAL', '2027-01-20', '2027-02-17')).toEqual(['2027-01-20', '2027-01-27', '2027-02-03', '2027-02-10', '2027-02-17']);
  });
  it('quinzenal atravessa virada de ano, sempre no mesmo dia da semana', () => {
    const d = datasDaSerie('QUINZENAL', '2026-12-16', '2027-01-27');
    expect(d).toEqual(['2026-12-16', '2026-12-30', '2027-01-13', '2027-01-27']);
    expect(new Set(d.map(diaDaSemana))).toEqual(new Set([3]));
  });
  it('fevereiro de ano bissexto', () => {
    expect(datasDaSerie('SEMANAL', '2028-02-22', '2028-03-07')).toEqual(['2028-02-22', '2028-02-29', '2028-03-07']);
  });
  it('única gera só a data', () => expect(datasDaSerie('UNICA', '2027-03-10', null)).toEqual(['2027-03-10']));
  it('data final obrigatória e no máximo 12 meses', () => {
    expect(problemaSerie('SEMANAL', '2027-03-10', null)).toMatch(/data final/);
    expect(problemaSerie('SEMANAL', '2027-03-10', '2027-03-01')).toMatch(/antes/);
    expect(problemaSerie('SEMANAL', '2027-03-10', '2028-03-10')).toBeNull();
    expect(problemaSerie('SEMANAL', '2027-03-10', '2028-03-11')).toMatch(/12 meses/);
    expect(somarMeses('2027-01-31', 1)).toBe('2027-02-28');
  });
  it('ocorrências usam o horário de Manaus', () => {
    const o = ocorrencias('SEMANAL', '2027-03-10', '2027-03-17', '14:00', '15:00');
    expect(o).toHaveLength(2);
    expect(new Date(o[1].inicio).toISOString()).toBe('2027-03-17T18:00:00.000Z');
  });
  it('semana começa na segunda', () => {
    expect(segundaDaSemana('2027-03-14')).toBe('2027-03-08'); // domingo → segunda anterior
    expect(segundaDaSemana('2027-03-08')).toBe('2027-03-08');
  });
});

describe('status', () => {
  it('só AGENDADO e PRESENTE ocupam', () => {
    expect(['AGENDADO', 'PRESENTE', 'FALTA', 'FALTA_JUSTIFICADA', 'CANCELADO', 'REMARCADO'].filter(ocupa)).toEqual(['AGENDADO', 'PRESENTE']);
  });
  it('cancelado ou falta liberam o horário', () => {
    for (const status of ['CANCELADO', 'REMARCADO', 'FALTA', 'FALTA_JUSTIFICADA'] as const)
      expect(conflitos(pedido(), recursos(), [at({ status })])).toEqual([]);
  });
});

describe('conflitos', () => {
  it('terapeuta ocupado, em texto claro', () => {
    expect(conflitos(pedido(), recursos(), [at({})])).toEqual(['Ana já atende João das 14:00 às 15:00.']);
  });
  it('paciente ocupado', () => {
    expect(conflitos(pedido({ terapeutaId: 't9', pacienteId: 'p1', pacienteNome: 'João' }), recursos(), [at({})]))
      .toEqual(['João já tem Terapia ABA com Ana das 14:00 às 15:00.']);
  });
  it('encostado não conflita', () => {
    expect(conflitos(pedido({ inicio: instante('2027-03-10', '15:00'), fim: instante('2027-03-10', '16:00') }), recursos(), [at({})])).toEqual([]);
  });
  it('capacidade do espaço', () => {
    const r = recursos({ espaco: { nome: 'Pátio', capacidade: 2 } });
    const outros = [at({ id: 'a', terapeutaId: 'x1', pacienteId: 'y1', espacoId: 'e2' })];
    expect(conflitos(pedido(), r, [...outros].map((o) => ({ ...o, terapeutaId: 'x1' })))).toEqual([]);
    const dois = [...outros, at({ id: 'b', terapeutaId: 'x2', pacienteId: 'y2', espacoId: 'e2', inicio: instante('2027-03-10', '14:30') })];
    expect(conflitos(pedido(), r, dois)).toEqual(['Pátio está lotado das 14:30 às 14:45 (capacidade 2).']);
  });
  it('ignora atendimentos que serão liberados na mesma operação', () => {
    expect(conflitos(pedido(), recursos(), [at({ id: 'velho' })], new Set(['velho']))).toEqual([]);
  });
  it('disponibilidade: fora do bloco, outro dia e bloco encaixado', () => {
    const r = recursos();
    expect(cabeNaDisponibilidade(r.terapeuta.disponibilidade, pedido())).toBe(true);
    expect(cabeNaDisponibilidade(r.terapeuta.disponibilidade, pedido({ inicio: instante('2027-03-10', '17:30'), fim: instante('2027-03-10', '18:30') }))).toBe(false);
    expect(cabeNaDisponibilidade(r.terapeuta.disponibilidade, pedido({ inicio: instante('2027-03-11', '14:00'), fim: instante('2027-03-11', '15:00') }))).toBe(false);
    expect(conflitos(pedido({ inicio: instante('2027-03-11', '14:00'), fim: instante('2027-03-11', '15:00') }), r, []))
      .toEqual(['Ana não está disponível das 14:00 às 15:00 (quinta).']);
  });
  it('ADMIN pode forçar fora da disponibilidade, mas não um conflito', () => {
    const fora = pedido({ inicio: instante('2027-03-11', '14:00'), fim: instante('2027-03-11', '15:00') });
    expect(conflitos(fora, recursos(), [], new Set(), true)).toEqual([]);
    expect(conflitos(pedido(), recursos(), [at({})], new Set(), true)).toHaveLength(1);
  });
  it('bloqueio do terapeuta e do espaço', () => {
    const r = recursos({
      terapeuta: { nome: 'Ana', disponibilidade: [{ dia: '3', inicio: '08:00', fim: '18:00' }], bloqueios: [{ tipo: 'FERIAS', inicio: '2027-03-08', fim: '2027-03-12' }] },
      espaco: { nome: 'Sala 2', capacidade: 1, bloqueios: [{ inicio: '2027-03-10', fim: '2027-03-10' }] },
    });
    expect(conflitos(pedido(), r, [])).toEqual(['Sala 2 está bloqueado de 10/03 a 10/03.', 'Ana está de férias de 08/03 a 12/03.']);
    expect(bloqueioNo(r.espaco.bloqueios, pedido({ inicio: instante('2027-03-11', '14:00'), fim: instante('2027-03-11', '15:00') }))).toBeNull();
  });
});

describe('sugestões e situação', () => {
  it('sugere os horários livres mais próximos, dentro da disponibilidade', () => {
    const r = recursos({ terapeuta: { nome: 'Ana', disponibilidade: [{ dia: '3', inicio: '13:00', fim: '17:00' }] } });
    expect(sugerirHorarios(pedido(), r, [at({})])).toEqual(['13:00', '15:00', '15:15']);
  });
  it('situação do terapeuta', () => {
    const t = { id: 't1', nome: 'Ana', disponibilidade: [{ dia: '3', inicio: '08:00', fim: '18:00' }] };
    expect(situacaoTerapeuta(t, pedido(), [at({})])).toEqual({ livre: false, motivo: 'ocupado das 14:00 às 15:00' });
    expect(situacaoTerapeuta(t, pedido({ inicio: instante('2027-03-10', '16:00'), fim: instante('2027-03-10', '17:00') }), [at({})]).livre).toBe(true);
    expect(situacaoTerapeuta(t, pedido({ inicio: instante('2027-03-10', '19:00'), fim: instante('2027-03-10', '20:00') }), []).motivo).toBe('fora da disponibilidade');
  });
});

describe('resumo semanal do paciente', () => {
  const semana = [
    at({ id: '1', inicio: instante('2027-03-08', '09:00'), fim: instante('2027-03-08', '10:00') }),
    at({ id: '2', inicio: instante('2027-03-10', '14:00'), fim: instante('2027-03-10', '15:00'), status: 'CANCELADO' }),
    at({ id: '3', inicio: instante('2027-03-10', '10:00'), fim: instante('2027-03-10', '11:00'), servicoNome: 'Psicologia' }),
    at({ id: '4', inicio: instante('2027-03-13', '09:00'), fim: instante('2027-03-13', '10:00') }), // sábado
    at({ id: '5', inicio: instante('2027-03-11', '09:00'), fim: instante('2027-03-11', '10:00'), ativo: false }),
  ];
  it('segunda a sexta sempre; sábado só com atendimento; domingo some', () => {
    const r = resumoSemanal(semana, '2027-03-08');
    expect(r.dias.map((d) => d.rotulo)).toEqual(['Segunda 08/03', 'Terça 09/03', 'Quarta 10/03', 'Quinta 11/03', 'Sexta 12/03', 'Sábado 13/03']);
  });
  it('ordena por horário, mostra cancelado mas não conta no total', () => {
    const r = resumoSemanal(semana, '2027-03-08');
    expect(r.dias[2].itens.map((a) => a.id)).toEqual(['3', '2']);
    expect(r.total).toBe(3);
  });
  it('versão da família só tem sessões ativas', () => {
    const r = resumoSemanal(semana, '2027-03-08', true);
    expect(r.dias[2].itens.map((a) => a.id)).toEqual(['3']);
  });
});
