// Registro de todos os schemas, por coleção.
import type { Schema } from '../dominio/schema';
import { schemaEspaco, schemaEspecialidade, schemaServico } from './base';
import { schemaClinica } from './clinica';
import { schemaFuncionario } from './funcionario';
import { schemaFrequencia } from './frequencia';
import { schemaOrcamento } from './orcamento';
import { schemaPaciente } from './paciente';
import { schemaUsuario } from './usuario';

export const SCHEMAS: Record<string, Schema> = {
  usuarios: schemaUsuario,
  config: schemaClinica,
  especialidades: schemaEspecialidade,
  servicos: schemaServico,
  espacos: schemaEspaco,
  funcionarios: schemaFuncionario,
  pacientes: schemaPaciente,
  frequencias: schemaFrequencia,
  orcamentos: schemaOrcamento,
};
