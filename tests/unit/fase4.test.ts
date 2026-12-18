// Orçamento, frequência, aniversários e as regras puras da ponte. Dados fictícios.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { aniversarios, situacaoFrequencia } from '../../src/dominio/equipe';
import { numeroOrcamento, proximoNumero, regrasOrcamento, statusEfetivo, totais } from '../../src/dominio/orcamento';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ponte: any = vm.createContext({});
vm.runInContext(readFileSync('ponte/Regras.js', 'utf8'), ponte);

describe('orçamento', () => {
  const itens = [{ quantidade: 3, valor: 0.1 }, { quantidade: 2.5, valor: 199.99 }];
  it('soma em centavos e aplica desconto', () => {
    expect(totais(itens, 10)).toEqual({ subtotal: 500.28, desconto: 10, total: 490.28 });
  });
  it('a ponte (PDF) chega ao mesmo total do app', () => {
    for (const [lista, desc] of [[itens, 10], [[{ quantidade: 1, valor: 1.005 }], 0], [[{ quantidade: 7, valor: 33.33 }], 0.01]] as const) {
      const t = totais([...lista], desc);
      expect(ponte.totaisOrcamento_({ itens: lista, desconto: desc }).total / 100).toBe(t.total);
    }
  });
  it('desconto maior que o total é recusado', () => {
    expect(regrasOrcamento({ itens: [{ quantidade: 1, valor: 100 }], desconto: 100.01 }).desconto).toMatch(/maior/);
    expect(regrasOrcamento({ itens: [{ quantidade: 1, valor: 100 }], desconto: 100 })).toEqual({});
  });
  it('numeração por ano', () => {
    expect(proximoNumero(['ORC-2026-001', 'ORC-2026-009', 'ORC-2025-050'], '2026')).toBe(10);
    expect(proximoNumero(['ORC-2026-009'], '2027')).toBe(1);
    expect(numeroOrcamento('2026', 7)).toBe('ORC-2026-007');
    expect(numeroOrcamento('2026', 1000)).toBe('ORC-2026-1000');
  });
  it('enviado expira só depois da validade', () => {
    expect(statusEfetivo('ENVIADO', '2026-12-18', '2026-12-18')).toBe('ENVIADO');
    expect(statusEfetivo('ENVIADO', '2026-12-17', '2026-12-18')).toBe('EXPIRADO');
    expect(statusEfetivo('APROVADO', '2026-12-17', '2026-12-18')).toBe('APROVADO');
  });
  it('PDF escapa o que foi digitado', () => {
    const html = ponte.htmlOrcamento_({ numero: 'ORC-2026-001', validade: '2026-12-31', itens: [{ quantidade: 1, valor: 1234.5, descricao: '<b>x</b>' }] },
      { nome: 'Clínica <script>' }, 'Família Fictícia', {}, '2026-12-18');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('R$ 1.234,50');
    expect(html).toContain('31/12/2026');
  });
});

describe('frequência', () => {
  it('pendente só em mês encerrado e depois do cadastro', () => {
    expect(situacaoFrequencia('2026-11', false, '2026-12', '2026-10')).toBe('PENDENTE');
    expect(situacaoFrequencia('2026-12', false, '2026-12', '2026-10')).toBe('NAO_SE_APLICA');
    expect(situacaoFrequencia('2026-09', false, '2026-12', '2026-10')).toBe('NAO_SE_APLICA');
    expect(situacaoFrequencia('2026-09', true, '2026-12', '2026-10')).toBe('ENVIADO');
  });
});

describe('aniversários', () => {
  const p = (nome: string, data: string) => ({ nome, papel: 'Paciente', data });
  it('hoje e amanhã, com virada de ano', () => {
    expect(aniversarios([p('A', '2019-12-31'), p('B', '01-01'), p('C', '2019-01-02')], '2026-12-31'))
      .toEqual([{ nome: 'A', papel: 'Paciente', quando: 'hoje' }, { nome: 'B', papel: 'Paciente', quando: 'amanhã' }]);
  });
  it('29/02 em ano comum e em ano bissexto', () => {
    expect(aniversarios([p('A', '2020-02-29')], '2027-02-28')).toHaveLength(1);
    expect(aniversarios([p('A', '2020-02-29')], '2028-02-28')[0].quando).toBe('amanhã');
  });
  it('a mesma pessoa em duas fichas aparece uma vez', () => {
    expect(aniversarios([p('Mãe', '1990-05-05'), p('mãe ', '1990-05-05')], '2027-05-05')).toHaveLength(1);
  });
});

describe('lembretes', () => {
  const at = (id: string, pacienteId: string, inicio: number, over = {}) => ({ id, pacienteId, pacienteNome: pacienteId, servicoNome: 'ABA',
    terapeutaNome: 'Ana', inicio, fim: inicio + 1, status: 'AGENDADO', ...over });
  const mae = { nome: 'Mãe Fictícia', email: 'Mae@example.com', recebeLembrete: true };
  const pacientes = {
    p1: { contatos: [mae, { nome: 'Pai', email: 'pai@example.com', recebeLembrete: false }] },
    p2: { contatos: [{ ...mae, email: 'mae@example.com' }, mae] },
    p3: { ativo: false, contatos: [mae] },
  };
  it('um por e-mail, junta irmãos, ordena e ignora cancelados e inativos', () => {
    const r = ponte.agruparLembretes_([at('b', 'p2', 20), at('a', 'p1', 10), at('c', 'p1', 30, { status: 'CANCELADO' }),
      at('d', 'p1', 40, { ativo: false }), at('e', 'p3', 50)], pacientes);
    expect(r).toHaveLength(1);
    expect(r[0].email).toBe('mae@example.com');
    expect(r[0].sessoes.map((s: { id: string }) => s.id)).toEqual(['a', 'b']);
  });
  it('só a partir do horário e se estiver ligado', () => {
    expect(ponte.horaDoLembrete_({ lembreteAtivo: true, lembreteHora: '18:00' }, '17:59')).toBe(false);
    expect(ponte.horaDoLembrete_({ lembreteAtivo: true }, '18:00')).toBe(true);
    expect(ponte.horaDoLembrete_({ lembreteAtivo: false, lembreteHora: '18:00' }, '19:00')).toBe(false);
    expect(ponte.horaDoLembrete_(null, '19:00')).toBe(false);
  });
  it('texto configurado sem {sessoes} ainda leva os horários', () => {
    const l = { responsavel: 'Mãe', sessoes: [at('a', 'p1', 10)] };
    const t = ponte.textoLembrete_('Oi {responsavel}, $& até {data}', l, '19/12', 'Clínica', () => '14:00');
    expect(t).toContain('Oi Mãe, $& até 19/12');
    expect(t).toContain('14:00 às 14:00 – p1: ABA com Ana');
    expect(ponte.textoLembrete_('', l, '19/12', 'Clínica', () => '14:00')).toContain('Clínica');
  });
});

describe('pastas do Drive', () => {
  const pode = (perfil: string, caminho: string) => ponte.pastaPermitida_(perfil, caminho.split('/'));
  it('SECRETARIA: pacientes e frequência; nunca ficha, contrato, orçamento ou backup', () => {
    expect(pode('SECRETARIA', 'Pacientes/Ana - abc123/Documentos')).toBe(true);
    expect(pode('SECRETARIA', 'Funcionarios/Ana - abc123/Frequencia/2026')).toBe(true);
    for (const c of ['Funcionarios/Ana - abc123/Ficha', 'Funcionarios/_ADMIN/Frequencia', 'Funcionarios/_ADMIN/Ana - abc123/Recibos/2026',
      'Orcamentos', 'Backups', 'Clinica', '']) expect(pode('SECRETARIA', c), c).toBe(false);
  });
  it('ADMIN usa todas as pastas do sistema, e só elas', () => {
    expect(pode('ADMIN', 'Orcamentos')).toBe(true);
    expect(pode('ADMIN', 'Outra')).toBe(false);
    expect(pode('', 'Pacientes')).toBe(false);
  });
});
