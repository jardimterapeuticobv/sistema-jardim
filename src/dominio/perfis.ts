// Perfis de acesso. A garantia real está nas Security Rules; aqui é só para a tela.

export type Perfil = 'ADMIN' | 'SECRETARIA';

export const PERFIS: { valor: Perfil; rotulo: string }[] = [
  { valor: 'ADMIN', rotulo: 'Administrador(a)' },
  { valor: 'SECRETARIA', rotulo: 'Coordenador(a) Administrativo(a)' },
];

export const rotuloPerfil = (p: string): string => PERFIS.find((x) => x.valor === p)?.rotulo ?? p;

export interface Usuario { uid: string; email: string; nome: string; perfil: Perfil }

/** O que cada perfil vê no menu. */
export function podeVer(perfil: Perfil, tela: string): boolean {
  const soAdmin = ['usuarios', 'config', 'auditoria', 'orcamentos', 'lembretes'];
  return perfil === 'ADMIN' || !soAdmin.includes(tela);
}
