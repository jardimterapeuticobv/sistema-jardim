// Regras puras: grade de frequência dos funcionários e aniversários.

// ---------------- Frequência ----------------

export type SituacaoFrequencia = 'ENVIADO' | 'PENDENTE' | 'NAO_SE_APLICA';

export const idFrequencia = (funcionarioId: string, mes: string): string => `${funcionarioId}_${mes}`;
export const mesesDoAno = (ano: number): string[] =>
  Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);

/** Pendente: mês já encerrado, a partir do mês em que a pessoa entrou no sistema. */
export function situacaoFrequencia(mes: string, enviado: boolean, mesAtual: string, mesCadastro: string): SituacaoFrequencia {
  if (enviado) return 'ENVIADO';
  return mes < mesAtual && mes >= mesCadastro ? 'PENDENTE' : 'NAO_SE_APLICA';
}

// ---------------- Aniversários ----------------

/** "data" aceita AAAA-MM-DD ou só MM-DD. */
export interface Pessoa { nome: string; papel: string; data: string | null | undefined }
export interface Aniversario { nome: string; papel: string; quando: 'hoje' | 'amanhã' }

const bissexto = (ano: number) => (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;

/** Quem faz aniversário hoje ou amanhã. Nascidos em 29/02: em ano comum, avisa em 28/02. */
export function aniversarios(pessoas: Pessoa[], hoje: string): Aniversario[] {
  const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const cai = (dia: string, data: string) => {
    const md = data.slice(-5);
    return dia.slice(5) === (md === '02-29' && !bissexto(Number(dia.slice(0, 4))) ? '02-28' : md);
  };
  const vistos = new Set<string>();
  const saida: Aniversario[] = [];
  for (const quando of ['hoje', 'amanhã'] as const) {
    for (const p of pessoas) {
      if (!p.data || !cai(quando === 'hoje' ? hoje : amanha, p.data)) continue;
      // O mesmo responsável pode estar na ficha de dois irmãos.
      const chave = `${p.nome.trim().toLowerCase()}|${p.data.slice(-5)}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      saida.push({ nome: p.nome, papel: p.papel, quando });
    }
  }
  return saida;
}
