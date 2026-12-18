// Cadastros-base: especialidades, serviços e espaços (só ADMIN escreve).
import { regrasBloqueios } from '../dominio/cadastros';
import { PASSO_MIN } from '../dominio/horario';
import type { Campo, Dados, Schema } from '../dominio/schema';

export const schemaEspecialidade: Schema = {
  colecao: 'especialidades',
  titulo: 'Especialidade',
  tituloPlural: 'Especialidades',
  rotulo: (d) => String(d.nome ?? ''),
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'textoLongo' },
  ],
};

export const COBRANCAS = [
  { valor: 'POR_SESSAO', rotulo: 'Por sessão' },
  { valor: 'POR_HORA', rotulo: 'Por hora' },
  { valor: 'MENSALIDADE', rotulo: 'Mensalidade' },
];

export const schemaServico: Schema = {
  colecao: 'servicos',
  titulo: 'Serviço',
  tituloPlural: 'Serviços',
  rotulo: (d) => String(d.nome ?? ''),
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true },
    { nome: 'especialidade', rotulo: 'Especialidade', tipo: 'referencia', colecao: 'especialidades', obrigatorio: true, naLista: true },
    { nome: 'duracao', rotulo: 'Duração (minutos)', tipo: 'numero', obrigatorio: true, min: PASSO_MIN, max: 600,
      multiplo: PASSO_MIN, naLista: true, ajuda: 'Ex.: 60 = 1 hora. Múltiplos de 15.' },
    { nome: 'valor', rotulo: 'Valor padrão (R$)', tipo: 'numero', min: 0 },
    { nome: 'cobranca', rotulo: 'Cobrança', tipo: 'selecao', obrigatorio: true, opcoes: COBRANCAS },
    { nome: 'cor', rotulo: 'Cor na agenda', tipo: 'cor', obrigatorio: true },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'textoLongo' },
  ],
};

/** Bloqueio por período (férias, folga, manutenção). Reaproveitado em funcionário e espaço. */
export const camposBloqueio = (tipos: { valor: string; rotulo: string }[]): Campo[] => [
  { nome: 'tipo', rotulo: 'Tipo', tipo: 'selecao', obrigatorio: true, opcoes: tipos },
  { nome: 'inicio', rotulo: 'De', tipo: 'data', obrigatorio: true },
  { nome: 'fim', rotulo: 'Até', tipo: 'data', obrigatorio: true },
  { nome: 'observacao', rotulo: 'Observação', tipo: 'texto' },
];

export const schemaEspaco: Schema = {
  colecao: 'espacos',
  titulo: 'Espaço',
  tituloPlural: 'Espaços',
  rotulo: (d) => String(d.nome ?? ''),
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true },
    { nome: 'capacidade', rotulo: 'Capacidade (atendimentos ao mesmo tempo)', tipo: 'numero', obrigatorio: true,
      min: 1, max: 50, multiplo: 1, naLista: true, ajuda: '1 = exclusivo. Mais que 1: vários pacientes juntos.' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'textoLongo' },
    { nome: 'bloqueios', rotulo: 'Bloqueios', tipo: 'lista', rotuloItem: 'Bloqueio', grupo: 'Bloqueios',
      itens: camposBloqueio([{ valor: 'MANUTENCAO', rotulo: 'Manutenção' }, { valor: 'RESERVADO', rotulo: 'Reservado' }, { valor: 'OUTRO', rotulo: 'Outro' }]) },
  ],
  regras: (d: Dados) => regrasBloqueios((d.bloqueios ?? []) as Dados[]),
};
