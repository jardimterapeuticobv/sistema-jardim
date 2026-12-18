// Orçamentos (só ADMIN). O id do documento é o próprio número (ORC-AAAA-NNN).
import { regrasOrcamento, type ItemOrcamento } from '../dominio/orcamento';
import type { Dados, Erros, Schema } from '../dominio/schema';

export const STATUS_ORCAMENTO = [
  { valor: 'RASCUNHO', rotulo: 'Rascunho' },
  { valor: 'ENVIADO', rotulo: 'Enviado' },
  { valor: 'APROVADO', rotulo: 'Aprovado' },
  { valor: 'RECUSADO', rotulo: 'Recusado' },
  { valor: 'EXPIRADO', rotulo: 'Expirado' },
];

export const schemaOrcamento: Schema = {
  colecao: 'orcamentos',
  titulo: 'Orçamento',
  tituloPlural: 'Orçamentos',
  rotulo: (d) => String(d.numero ?? ''),
  idDe: (d) => String(d.numero),
  campos: [
    // Preenchidos pela tela, fora do formulário.
    { nome: 'numero', rotulo: 'Número', tipo: 'texto', obrigatorio: true, fixoAposCriar: true },
    { nome: 'status', rotulo: 'Status', tipo: 'selecao', obrigatorio: true, opcoes: STATUS_ORCAMENTO },
    { nome: 'pdf', rotulo: 'PDF', tipo: 'arquivo' },

    { nome: 'paciente', rotulo: 'Paciente', tipo: 'referencia', colecao: 'pacientes', grupo: 'Para quem',
      ajuda: 'Se ainda não é paciente, deixe em branco e preencha o interessado.' },
    { nome: 'interessado', rotulo: 'Interessado', tipo: 'texto', obrigatorio: true, visivelSe: (d) => !d.paciente, grupo: 'Para quem' },
    { nome: 'contato', rotulo: 'Telefone ou e-mail', tipo: 'texto', visivelSe: (d) => !d.paciente, grupo: 'Para quem' },
    { nome: 'itens', rotulo: 'Itens', tipo: 'lista', rotuloItem: 'Item', minItens: 1, grupo: 'Proposta',
      itens: [
        { nome: 'servico', rotulo: 'Serviço', tipo: 'referencia', colecao: 'servicos' },
        { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', ajuda: 'Opcional. Ex.: 2 sessões por semana.' },
        { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', obrigatorio: true, min: 0.01 },
        { nome: 'valor', rotulo: 'Valor unitário (R$)', tipo: 'numero', obrigatorio: true, min: 0 },
      ] },
    { nome: 'desconto', rotulo: 'Valor do desconto (R$)', tipo: 'numero', min: 0, grupo: 'Proposta' },
    { nome: 'validade', rotulo: 'Válido até', tipo: 'data', obrigatorio: true, grupo: 'Proposta' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'textoLongo', grupo: 'Proposta' },
  ],
  regras: (d) => {
    const erros: Erros = regrasOrcamento(d);
    ((d.itens ?? []) as (ItemOrcamento & Dados)[]).forEach((i, n) => {
      if (!i.servico && !i.descricao) erros[`itens.${n}.servico`] = 'Escolha o serviço ou escreva a descrição.';
    });
    return erros;
  },
};
