import type { Schema } from '../dominio/schema';

// Configurações da clínica: documento único config/clinica.
export const schemaClinica: Schema = {
  colecao: 'config',
  titulo: 'Configurações da clínica',
  tituloPlural: 'Configurações',
  rotulo: () => 'Configurações da clínica',
  idDe: () => 'clinica',
  campos: [
    { nome: 'nome', rotulo: 'Nome da clínica', tipo: 'texto', obrigatorio: true, grupo: 'Dados da clínica' },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', grupo: 'Dados da clínica' },
    { nome: 'endereco', rotulo: 'Endereço', tipo: 'textoLongo', grupo: 'Dados da clínica' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone', grupo: 'Dados da clínica' },
    { nome: 'email', rotulo: 'E-mail de contato', tipo: 'email', grupo: 'Dados da clínica' },
    { nome: 'lembreteAtivo', rotulo: 'Enviar lembretes por e-mail', tipo: 'booleano', grupo: 'Lembretes' },
    { nome: 'lembreteHora', rotulo: 'Horário do envio', tipo: 'hora', grupo: 'Lembretes',
      obrigatorio: true, visivelSe: (d) => d.lembreteAtivo === true, ajuda: 'Sobre os atendimentos do dia seguinte. Padrão 18:00.' },
    { nome: 'lembreteTexto', rotulo: 'Texto do lembrete', tipo: 'textoLongo', grupo: 'Lembretes',
      visivelSe: (d) => d.lembreteAtivo === true },
  ],
};
