import type { Schema } from '../dominio/schema';
import { PERFIS } from '../dominio/perfis';

// Usuários do sistema (1 a 3 pessoas da administração).
// O id do documento é o e-mail Google: o ADMIN cadastra antes da pessoa entrar pela primeira vez.
export const schemaUsuario: Schema = {
  colecao: 'usuarios',
  titulo: 'Usuário',
  tituloPlural: 'Usuários',
  rotulo: (d) => String(d.nome ?? d.email ?? ''),
  idDe: (d) => String(d.email ?? '').toLowerCase(),
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, naLista: true },
    { nome: 'email', rotulo: 'E-mail Google', tipo: 'email', obrigatorio: true, naLista: true, fixoAposCriar: true,
      ajuda: 'A conta Google que a pessoa usa para entrar.' },
    { nome: 'perfil', rotulo: 'Perfil', tipo: 'selecao', obrigatorio: true, naLista: true, opcoes: PERFIS },
  ],
};
