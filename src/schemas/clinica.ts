import type { Schema } from '../dominio/schema';

// Configurações da clínica: documento único config/clinica.
export const schemaClinica: Schema = {
  colecao: 'config',
  titulo: 'Configurações da clínica',
  tituloPlural: 'Configurações',
  rotulo: () => 'Configurações da clínica',
  idDe: () => 'clinica',
  pastaDrive: () => 'Clinica',
  campos: [
    { nome: 'nome', rotulo: 'Nome da clínica', tipo: 'texto', obrigatorio: true, grupo: 'Dados da clínica' },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', grupo: 'Dados da clínica' },
    { nome: 'endereco', rotulo: 'Endereço', tipo: 'textoLongo', grupo: 'Dados da clínica' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone', grupo: 'Dados da clínica' },
    { nome: 'email', rotulo: 'E-mail de contato', tipo: 'email', grupo: 'Dados da clínica' },
    { nome: 'logo', rotulo: 'Logo', tipo: 'arquivo', grupo: 'Dados da clínica', ajuda: 'JPG ou PNG. Sai no cabeçalho do orçamento.' },
    { nome: 'lembreteAtivo', rotulo: 'Enviar lembretes por e-mail', tipo: 'booleano', grupo: 'Lembretes' },
    { nome: 'lembreteHora', rotulo: 'Horário do envio', tipo: 'hora', grupo: 'Lembretes',
      obrigatorio: true, visivelSe: (d) => d.lembreteAtivo === true, ajuda: 'Sobre os atendimentos do dia seguinte. Padrão 18:00; no máximo 22:00.' },
    { nome: 'lembreteTexto', rotulo: 'Texto do lembrete', tipo: 'textoLongo', grupo: 'Lembretes',
      visivelSe: (d) => d.lembreteAtivo === true,
      ajuda: 'Use {responsavel}, {data}, {sessoes} e {clinica}. Em branco, usa o texto padrão.' },
  ],
  regras: (d) => {
    const erros: Record<string, string> = {};
    if (d.lembreteAtivo === true && String(d.lembreteHora ?? '') > '22:00') erros.lembreteHora = 'Use um horário até 22:00.';
    if (d.logo && !String((d.logo as { mime?: string }).mime).startsWith('image/')) erros.logo = 'O logo precisa ser JPG ou PNG.';
    return erros;
  },
};
