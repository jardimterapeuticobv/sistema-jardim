// Frequência escaneada: um registro por funcionário e mês (a equipe toda envia e vê).
import { idFrequencia } from '../dominio/equipe';
import type { Schema } from '../dominio/schema';

export const schemaFrequencia: Schema = {
  colecao: 'frequencias',
  titulo: 'Frequência',
  tituloPlural: 'Frequência',
  escrita: 'EQUIPE',
  rotulo: (d) => `${d.funcionarioNome} · ${String(d.mes).slice(5)}/${String(d.mes).slice(0, 4)}`,
  idDe: (d) => idFrequencia(String(d.funcionario), String(d.mes)),
  campos: [
    { nome: 'funcionario', rotulo: 'Funcionário', tipo: 'referencia', colecao: 'funcionarios', obrigatorio: true, fixoAposCriar: true },
    { nome: 'funcionarioNome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
    { nome: 'mes', rotulo: 'Mês', tipo: 'texto', obrigatorio: true, fixoAposCriar: true },
    { nome: 'arquivo', rotulo: 'Folha escaneada', tipo: 'arquivo', obrigatorio: true },
  ],
};
