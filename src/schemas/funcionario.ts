// Funcionários (terapeutas, estagiários, prestadores).
// Campos "privado" ficam em funcionarios/{id}/privado/ficha: a SECRETARIA não lê
// (CPF, RG, endereço, contatos). Ela vê só nome, vínculo, serviços e disponibilidade.
import { DIAS, nomePasta, regrasBloqueios, regrasDisponibilidade, type Bloco } from '../dominio/cadastros';
import type { Dados, Schema } from '../dominio/schema';
import { camposBloqueio } from './base';

export const VINCULOS = [
  { valor: 'FUNCIONARIO', rotulo: 'Funcionário(a)' },
  { valor: 'ESTAGIARIO', rotulo: 'Estagiário(a)' },
  { valor: 'PRESTADOR_SERVICO', rotulo: 'Prestador(a) de serviço' },
];

const prestador = (d: Dados) => d.vinculo === 'PRESTADOR_SERVICO';
const estagiario = (d: Dados) => d.vinculo === 'ESTAGIARIO';

export const schemaFuncionario: Schema = {
  colecao: 'funcionarios',
  titulo: 'Funcionário',
  tituloPlural: 'Funcionários',
  rotulo: (d) => String(d.nome ?? ''),
  // A equipe vê só dia e mês (aviso de aniversário na Início); o ano fica na ficha privada.
  derivados: (d) => ({ aniversario: typeof d.nascimento === 'string' ? d.nascimento.slice(5) : null }),
  pastaDrive: (d, id) => `Funcionarios/${nomePasta(d.nome, id)}`,
  campos: [
    // Visíveis à equipe
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true, grupo: 'Identificação' },
    { nome: 'vinculo', rotulo: 'Vínculo', tipo: 'selecao', obrigatorio: true, opcoes: VINCULOS, naLista: true, grupo: 'Identificação' },
    { nome: 'servicos', rotulo: 'Serviços em que atua', tipo: 'referencias', colecao: 'servicos', grupo: 'Identificação',
      ajuda: 'As especialidades do funcionário vêm daqui.' },

    // Só ADMIN
    { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', privado: true, sensivel: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'rg', rotulo: 'RG', tipo: 'texto', privado: true, sensivel: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'nascimento', rotulo: 'Nascimento', tipo: 'data', privado: true, grupo: 'Dados pessoais (só administração)',
      ajuda: 'O dia e o mês aparecem para a equipe no aviso de aniversário.' },
    { nome: 'funcao', rotulo: 'Função', tipo: 'texto', privado: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'registroProfissional', rotulo: 'Registro profissional', tipo: 'texto', privado: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'email', rotulo: 'E-mail Google', tipo: 'email', privado: true, grupo: 'Dados pessoais (só administração)',
      ajuda: 'Recebe os convites do Google Agenda.' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone', privado: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'endereco', rotulo: 'Endereço', tipo: 'textoLongo', privado: true, sensivel: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'admissao', rotulo: 'Admissão', tipo: 'data', privado: true, grupo: 'Dados pessoais (só administração)' },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', privado: true, obrigatorio: true, visivelSe: prestador, grupo: 'Dados pessoais (só administração)' },
    { nome: 'razaoSocial', rotulo: 'Razão social', tipo: 'texto', privado: true, obrigatorio: true, visivelSe: prestador, grupo: 'Dados pessoais (só administração)' },
    { nome: 'instituicao', rotulo: 'Instituição de ensino', tipo: 'texto', privado: true, obrigatorio: true, visivelSe: estagiario, grupo: 'Dados pessoais (só administração)' },
    { nome: 'curso', rotulo: 'Curso', tipo: 'texto', privado: true, obrigatorio: true, visivelSe: estagiario, grupo: 'Dados pessoais (só administração)' },
    { nome: 'periodo', rotulo: 'Período', tipo: 'texto', privado: true, visivelSe: estagiario, grupo: 'Dados pessoais (só administração)' },
    { nome: 'fimEstagio', rotulo: 'Fim do estágio', tipo: 'data', privado: true, obrigatorio: true, visivelSe: estagiario, grupo: 'Dados pessoais (só administração)' },

    // Visíveis à equipe (usados para agendar)
    { nome: 'disponibilidade', rotulo: 'Disponibilidade semanal', tipo: 'lista', rotuloItem: 'Bloco de horário', grupo: 'Disponibilidade',
      ajuda: 'Vários blocos por dia, se precisar (ex.: 08:00–12:00 e 14:00–18:00).',
      itens: [
        { nome: 'dia', rotulo: 'Dia', tipo: 'selecao', obrigatorio: true, opcoes: DIAS },
        { nome: 'inicio', rotulo: 'Início', tipo: 'hora', obrigatorio: true },
        { nome: 'fim', rotulo: 'Fim', tipo: 'hora', obrigatorio: true },
      ] },
    { nome: 'bloqueios', rotulo: 'Bloqueios', tipo: 'lista', rotuloItem: 'Bloqueio', grupo: 'Bloqueios (férias, folga)',
      itens: camposBloqueio([{ valor: 'FERIAS', rotulo: 'Férias' }, { valor: 'FOLGA', rotulo: 'Folga' }, { valor: 'OUTRO', rotulo: 'Outro' }]) },
  ],
  regras: (d) => ({
    ...regrasDisponibilidade((d.disponibilidade ?? []) as Bloco[]),
    ...regrasBloqueios((d.bloqueios ?? []) as Dados[]),
  }),
};
