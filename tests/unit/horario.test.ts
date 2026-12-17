import { describe, expect, it } from 'vitest';
import { casas, diaManaus, horaManaus, manaus, sobrepoe } from '../../src/dominio/horario';

const h = (hh: number, mm = 0) => manaus(2027, 3, 10, hh, mm);

describe('sobreposição', () => {
  it('detecta sobreposição parcial', () => {
    expect(sobrepoe({ inicio: h(14), fim: h(15) }, { inicio: h(14, 30), fim: h(15, 30) })).toBe(true);
  });
  it('fim igual ao início do próximo não conflita', () => {
    expect(sobrepoe({ inicio: h(14), fim: h(15) }, { inicio: h(15), fim: h(16) })).toBe(false);
  });
  it('um dentro do outro conflita', () => {
    expect(sobrepoe({ inicio: h(13), fim: h(17) }, { inicio: h(14), fim: h(15) })).toBe(true);
  });
});

describe('casas de 15 min', () => {
  it('uma hora ocupa 4 casas consecutivas', () => {
    const c = casas({ inicio: h(14), fim: h(15) });
    expect(c).toHaveLength(4);
    expect(c[3] - c[0]).toBe(3);
  });
  it('horários encostados não dividem casa', () => {
    const a = casas({ inicio: h(14), fim: h(15) });
    const b = casas({ inicio: h(15), fim: h(16) });
    expect(a.filter((x) => b.includes(x))).toEqual([]);
  });
  it('recusa horário fora da grade', () => {
    expect(() => casas({ inicio: h(14, 10), fim: h(15) })).toThrow();
  });
});

describe('fuso de Manaus', () => {
  it('14:00 em Manaus é 18:00 UTC', () => {
    expect(new Date(h(14)).getUTCHours()).toBe(18);
    expect(horaManaus(h(14))).toBe('14:00');
  });
  it('23:30 em Manaus ainda pertence ao mesmo dia', () => {
    const d = diaManaus(h(23, 30));
    expect(d.inicio).toBe(h(0));
    expect(d.fim - d.inicio).toBe(86_400_000);
  });
});
