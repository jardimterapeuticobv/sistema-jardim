// Regras puras do orçamento: totais (em centavos, para não errar arredondamento), numeração e validade.
import type { Dados, Erros } from './schema';

export interface ItemOrcamento { servico?: string | null; descricao?: string | null; quantidade: number; valor: number }

const centavos = (v: unknown): number => Math.round((Number(v) || 0) * 100);

export const totalItem = (i: ItemOrcamento): number => Math.round((Number(i.quantidade) || 0) * centavos(i.valor)) / 100;

export function totais(itens: ItemOrcamento[], desconto: unknown): { subtotal: number; desconto: number; total: number } {
  const sub = itens.reduce((n, i) => n + centavos(totalItem(i)), 0);
  const desc = centavos(desconto);
  return { subtotal: sub / 100, desconto: desc / 100, total: (sub - desc) / 100 };
}

export const reais = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** ORC-AAAA-NNN (a partir do 1000º, fica com 4 dígitos). */
export const numeroOrcamento = (ano: string, n: number): string => `ORC-${ano}-${String(n).padStart(3, '0')}`;

/** Próximo número do ano, contando também os inativos (número nunca é reaproveitado). */
export function proximoNumero(existentes: string[], ano: string): number {
  const usados = existentes.map((x) => /^ORC-(\d{4})-(\d{3,})$/.exec(x)).filter((m) => m?.[1] === ano).map((m) => Number(m![2]));
  return Math.max(0, ...usados) + 1;
}

/** Enviado e fora da validade conta como expirado, sem precisar gravar nada. */
export const statusEfetivo = (status: string, validade: string, hoje: string): string =>
  status === 'ENVIADO' && validade < hoje ? 'EXPIRADO' : status;

export function regrasOrcamento(d: Dados): Erros {
  const t = totais((d.itens ?? []) as ItemOrcamento[], d.desconto);
  return t.total < 0 ? { desconto: 'O desconto é maior que o total dos itens.' } : {};
}
