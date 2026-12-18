// Registro de todos os schemas, por coleção (usado pela auditoria para exibir valores).
import type { Schema } from '../dominio/schema';
import { schemaClinica } from './clinica';
import { schemaUsuario } from './usuario';

export const SCHEMAS: Record<string, Schema> = {
  usuarios: schemaUsuario,
  config: schemaClinica,
};
