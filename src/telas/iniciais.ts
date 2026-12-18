// Cadastros iniciais da especificação (especialidades e serviços).
// Valores ficam em branco: o ADMIN ajusta duração, valor e cobrança depois.
import { salvar, type Contexto } from '../dados/repositorio';
import { schemaEspecialidade, schemaServico } from '../schemas/base';

const INICIAIS = [
  { especialidade: 'ABA', servico: 'Terapia ABA', cor: '#7a9e7e' },
  { especialidade: 'Psicologia', servico: 'Consulta de psicologia', cor: '#8fa8c8' },
  { especialidade: 'Neuropsicologia', servico: 'Consulta de neuropsicologia', cor: '#c8a98f' },
  { especialidade: 'Recreação', servico: 'Recreação', cor: '#e0c36c' },
];

export async function criarIniciais(ctx: Contexto): Promise<void> {
  for (const i of INICIAIS) {
    const esp = await salvar(ctx, schemaEspecialidade, null, { nome: i.especialidade }, null);
    await salvar(ctx, schemaServico, null,
      { nome: i.servico, especialidade: esp, duracao: 60, cobranca: 'POR_SESSAO', cor: i.cor }, null);
  }
}
