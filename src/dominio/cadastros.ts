// Regras de negócio dos cadastros. Funções puras, testadas.
import { minutosDe, PASSO_MIN } from './horario';
import type { Dados, Erros } from './schema';

// ---------------- Idade ----------------

/** Anos completos entre o nascimento e hoje (datas "AAAA-MM-DD"). */
export function idade(nascimento: string, hoje: string): number {
  const [an, mn, dn] = nascimento.split('-').map(Number);
  const [ah, mh, dh] = hoje.split('-').map(Number);
  let anos = ah - an;
  if (mh < mn || (mh === mn && dh < dn)) anos--;
  return anos;
}

export const menorDeIdade = (nascimento: string, hoje: string): boolean => idade(nascimento, hoje) < 18;

// ---------------- Paciente: contatos e retirada ----------------

export const MAX_AUTORIZADOS = 3;

/** Se é obrigatório ter autorizados a retirar: menor de 18 ou precisa de acompanhamento. */
export function exigeAutorizados(p: Dados, hoje: string): boolean {
  const nasc = typeof p.nascimento === 'string' ? p.nascimento : '';
  return p.precisaAcompanhamento === true || (nasc !== '' && menorDeIdade(nasc, hoje));
}

/** Regras do paciente que cruzam campos (erros com caminho, ex.: "contatos.1.foto"). */
export function regrasPaciente(p: Dados, hoje: string): Erros {
  const erros: Erros = {};
  const contatos = (Array.isArray(p.contatos) ? p.contatos : []) as Dados[];

  contatos.forEach((c, i) => {
    if (!c.cpf && !c.rg) erros[`contatos.${i}.cpf`] = 'Informe CPF ou RG.';
    if (c.recebeLembrete === true && !c.email) erros[`contatos.${i}.email`] = 'Para receber lembrete, informe o e-mail.';
  });

  const autorizados = contatos.map((c, i) => ({ c, i })).filter(({ c }) => c.autorizadoRetirar === true);
  if (autorizados.length > MAX_AUTORIZADOS) erros.contatos = `No máximo ${MAX_AUTORIZADOS} autorizados a retirar.`;
  if (exigeAutorizados(p, hoje)) {
    if (autorizados.length === 0)
      erros.contatos = 'Menor de 18 anos ou com acompanhamento: cadastre de 1 a 3 autorizados a retirar.';
    for (const { c, i } of autorizados) {
      if (!c.foto) erros[`contatos.${i}.foto`] = 'Autorizado a retirar precisa de foto.';
    }
  }
  return erros;
}

// ---------------- Funcionário: disponibilidade e bloqueios ----------------

export const DIAS = [
  { valor: '1', rotulo: 'Segunda' }, { valor: '2', rotulo: 'Terça' }, { valor: '3', rotulo: 'Quarta' },
  { valor: '4', rotulo: 'Quinta' }, { valor: '5', rotulo: 'Sexta' }, { valor: '6', rotulo: 'Sábado' },
  { valor: '0', rotulo: 'Domingo' },
];

export interface Bloco { dia: string; inicio: string; fim: string }

/** Blocos semanais: fim depois do início, na grade de 15 min, sem sobreposição no mesmo dia. */
export function regrasDisponibilidade(blocos: Bloco[], campo = 'disponibilidade'): Erros {
  const erros: Erros = {};
  blocos.forEach((b, i) => {
    if (!b.inicio || !b.fim) return;
    const ini = minutosDe(b.inicio);
    const fim = minutosDe(b.fim);
    if (ini % PASSO_MIN || fim % PASSO_MIN) erros[`${campo}.${i}.inicio`] = `Use horários de ${PASSO_MIN} em ${PASSO_MIN} minutos.`;
    else if (fim <= ini) erros[`${campo}.${i}.fim`] = 'O fim precisa ser depois do início.';
    else {
      const j = blocos.findIndex((o, k) => k < i && o.dia === b.dia && o.inicio && o.fim
        && minutosDe(o.inicio) < fim && minutosDe(o.fim) > ini);
      if (j >= 0) erros[`${campo}.${i}.inicio`] = `Sobrepõe outro bloco do mesmo dia (${blocos[j].inicio}–${blocos[j].fim}).`;
    }
  });
  return erros;
}

/** Bloqueios (férias, folga): a data final não pode ser antes da inicial. */
export function regrasBloqueios(bloqueios: Dados[], campo = 'bloqueios'): Erros {
  const erros: Erros = {};
  bloqueios.forEach((b, i) => {
    if (typeof b.inicio === 'string' && typeof b.fim === 'string' && b.fim < b.inicio)
      erros[`${campo}.${i}.fim`] = 'A data final é antes da inicial.';
  });
  return erros;
}

// ---------------- Terapeutas e serviços ----------------

interface ComServicos { id: string; ativo?: boolean; servicos?: unknown }

/** Só quem atua no serviço (e está ativo) aparece no campo terapeuta. */
export function terapeutasDoServico<T extends ComServicos>(funcionarios: T[], servicoId: string): T[] {
  return funcionarios.filter((f) => f.ativo !== false && Array.isArray(f.servicos) && f.servicos.includes(servicoId));
}

/** As especialidades de um funcionário vêm só dos serviços em que atua. */
export function especialidadesDoFuncionario(servicosDoFuncionario: string[], especialidadePorServico: Map<string, string>): string[] {
  const r = new Set<string>();
  for (const s of servicosDoFuncionario) {
    const e = especialidadePorServico.get(s);
    if (e) r.add(e);
  }
  return [...r];
}

/** Id curto (6 caracteres) usado no nome das pastas do Drive: "Ana Souza - ab12cd". */
export const idCurto = (id: string): string => id.slice(0, 6);

/** Nome de pasta seguro para o Drive (sem barras). */
export const nomePasta = (nome: unknown, id: string): string =>
  `${String(nome ?? 'Sem nome').replace(/[\\/]/g, '-').trim()} - ${idCurto(id)}`;
