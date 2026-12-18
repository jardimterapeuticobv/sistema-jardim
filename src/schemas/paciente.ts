// Pacientes. A ficha oficial ainda vai mudar: basta editar os campos aqui.
// A equipe toda cria e edita; ninguém exclui (só inativa).
import { nomePasta, regrasPaciente } from '../dominio/cadastros';
import type { Schema } from '../dominio/schema';

export const schemaPaciente: Schema = {
  colecao: 'pacientes',
  titulo: 'Paciente',
  tituloPlural: 'Pacientes',
  escrita: 'EQUIPE',
  rotulo: (d) => String(d.nome ?? ''),
  pastaDrive: (d, id) => `Pacientes/${nomePasta(d.nome, id)}`,
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true, grupo: 'Dados' },
    { nome: 'nascimento', rotulo: 'Nascimento', tipo: 'data', obrigatorio: true, naLista: true, grupo: 'Dados' },
    { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', sensivel: true, grupo: 'Dados' },
    { nome: 'rg', rotulo: 'RG', tipo: 'texto', sensivel: true, grupo: 'Dados' },
    { nome: 'precisaAcompanhamento', rotulo: 'Precisa de acompanhamento para sair', tipo: 'booleano', grupo: 'Dados',
      ajuda: 'Se marcado (ou se for menor de 18), é obrigatório ter autorizados a retirar.' },
    { nome: 'servicos', rotulo: 'Serviços atendidos', tipo: 'referencias', colecao: 'servicos', grupo: 'Dados' },

    // Ficha provisória
    { nome: 'sexo', rotulo: 'Sexo', tipo: 'selecao', grupo: 'Ficha',
      opcoes: [{ valor: 'F', rotulo: 'Feminino' }, { valor: 'M', rotulo: 'Masculino' }, { valor: 'O', rotulo: 'Outro / não informado' }] },
    { nome: 'escola', rotulo: 'Escola', tipo: 'texto', grupo: 'Ficha' },
    { nome: 'convenio', rotulo: 'Convênio', tipo: 'texto', grupo: 'Ficha' },
    { nome: 'alergias', rotulo: 'Alergias', tipo: 'textoLongo', grupo: 'Ficha' },
    { nome: 'contatoEmergencia', rotulo: 'Contato de emergência', tipo: 'texto', grupo: 'Ficha' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'textoLongo', grupo: 'Ficha' },

    { nome: 'contatos', rotulo: 'Responsáveis e autorizados', tipo: 'lista', rotuloItem: 'Contato', grupo: 'Contatos',
      ajuda: 'Pelo menos CPF ou RG de cada um. Autorizados a retirar precisam de foto.',
      itens: [
        { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
        { nome: 'parentesco', rotulo: 'Parentesco', tipo: 'texto', obrigatorio: true },
        { nome: 'nascimento', rotulo: 'Nascimento', tipo: 'data' },
        { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', sensivel: true },
        { nome: 'rg', rotulo: 'RG', tipo: 'texto', sensivel: true },
        { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone' },
        { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
        { nome: 'responsavel', rotulo: 'É responsável', tipo: 'booleano' },
        { nome: 'autorizadoRetirar', rotulo: 'Autorizado a retirar', tipo: 'booleano' },
        { nome: 'recebeLembrete', rotulo: 'Recebe lembrete por e-mail', tipo: 'booleano' },
        { nome: 'foto', rotulo: 'Foto', tipo: 'foto', subpasta: 'Autorizados' },
      ] },

    { nome: 'termoLgpd', rotulo: 'Termo de consentimento (LGPD)', tipo: 'arquivo', subpasta: 'Documentos', grupo: 'Documentos' },
  ],
  regras: (d, ctx) => regrasPaciente(d, ctx.hoje),
};
