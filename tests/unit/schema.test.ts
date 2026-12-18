import { describe, expect, it } from 'vitest';
import { cnpjValido, cpfValido, formatarCpf } from '../../src/dominio/documentos';
import { diferencas, exibir, normalizar, validar, type Schema } from '../../src/dominio/schema';
import { schemaClinica } from '../../src/schemas/clinica';
import { schemaUsuario } from '../../src/schemas/usuario';

// Números de exemplo, fictícios.
const CPF_OK = '529.982.247-25';
const CNPJ_OK = '11.222.333/0001-81';

describe('CPF e CNPJ', () => {
  it('aceita CPF com dígitos certos, com ou sem pontuação', () => {
    expect(cpfValido(CPF_OK)).toBe(true);
    expect(cpfValido('52998224725')).toBe(true);
  });
  it('recusa dígito errado, repetidos e tamanho errado', () => {
    expect(cpfValido('529.982.247-26')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(cpfValido('1234')).toBe(false);
  });
  it('CNPJ', () => {
    expect(cnpjValido(CNPJ_OK)).toBe(true);
    expect(cnpjValido('11.222.333/0001-82')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
  });
  it('formata CPF', () => expect(formatarCpf('52998224725')).toBe(CPF_OK));
});

// Schema de teste com campo condicional (como o vínculo do funcionário).
const schemaTeste: Schema = {
  colecao: 'teste', titulo: 'Teste', tituloPlural: 'Testes', rotulo: (d) => String(d.nome),
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
    { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', sensivel: true },
    { nome: 'vinculo', rotulo: 'Vínculo', tipo: 'selecao', obrigatorio: true,
      opcoes: [{ valor: 'FUNCIONARIO', rotulo: 'Funcionário' }, { valor: 'PRESTADOR_SERVICO', rotulo: 'Prestador' }] },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', obrigatorio: true, visivelSe: (d) => d.vinculo === 'PRESTADOR_SERVICO' },
    { nome: 'idade', rotulo: 'Idade', tipo: 'numero', min: 0, max: 120 },
    { nome: 'nascimento', rotulo: 'Nascimento', tipo: 'data' },
  ],
};

describe('normalizar', () => {
  it('tira espaços e pontuação, converte número e zera campo oculto', () => {
    const d = normalizar(schemaTeste, { nome: '  Ana  ', cpf: CPF_OK, vinculo: 'FUNCIONARIO', cnpj: CNPJ_OK, idade: '7' });
    expect(d).toMatchObject({ nome: 'Ana', cpf: '52998224725', cnpj: null, idade: 7, nascimento: null });
  });
});

describe('validar', () => {
  const v = (dados: Record<string, unknown>) => validar(schemaTeste, normalizar(schemaTeste, dados));

  it('obrigatórios', () => {
    expect(v({})).toEqual({ nome: 'Preencha este campo.', vinculo: 'Preencha este campo.' });
  });
  it('campo condicional só é exigido quando aparece', () => {
    expect(v({ nome: 'Ana', vinculo: 'FUNCIONARIO' })).toEqual({});
    expect(v({ nome: 'Ana', vinculo: 'PRESTADOR_SERVICO' })).toEqual({ cnpj: 'Preencha este campo.' });
    expect(v({ nome: 'Ana', vinculo: 'PRESTADOR_SERVICO', cnpj: '123' })).toEqual({ cnpj: 'CNPJ inválido.' });
  });
  it('CPF, número fora do limite, data inexistente e opção inválida', () => {
    expect(v({ nome: 'A', vinculo: 'X', cpf: '123.456.789-00', idade: 200, nascimento: '2025-02-30' })).toEqual({
      vinculo: 'Opção inválida.', cpf: 'CPF inválido.', idade: 'Máximo: 120.', nascimento: 'Data inválida.',
    });
  });
  it('schemas reais', () => {
    const u = normalizar(schemaUsuario, { nome: 'Fulana', email: 'Fulana@Exemplo.test', perfil: 'SECRETARIA' });
    expect(validar(schemaUsuario, u)).toEqual({});
    expect(schemaUsuario.idDe!(u)).toBe('fulana@exemplo.test');
    const c = normalizar(schemaClinica, { nome: 'Clínica Teste', lembreteAtivo: true, lembreteHora: '25:00' });
    expect(validar(schemaClinica, c)).toEqual({ lembreteHora: 'Hora inválida.' });
  });
});

describe('diferencas (auditoria)', () => {
  it('lista só o que mudou e esconde campo sensível', () => {
    const antes = { nome: 'Ana', cpf: '52998224725', vinculo: 'FUNCIONARIO' };
    const depois = { nome: 'Ana Maria', cpf: '11144477735', vinculo: 'FUNCIONARIO' };
    expect(diferencas(schemaTeste, antes, depois)).toEqual([
      { campo: 'nome', rotulo: 'Nome', de: 'Ana', para: 'Ana Maria' },
      { campo: 'cpf', rotulo: 'CPF', de: '(oculto)', para: '(alterado)' },
    ]);
  });
  it('na criação, tudo que tem valor', () => {
    expect(diferencas(schemaTeste, null, { nome: 'Ana' })).toEqual([{ campo: 'nome', rotulo: 'Nome', de: null, para: 'Ana' }]);
  });
});

describe('exibir', () => {
  it('formata data, booleano e seleção', () => {
    expect(exibir(schemaTeste.campos[5], '2020-01-31')).toBe('31/01/2020');
    expect(exibir(schemaTeste.campos[2], 'PRESTADOR_SERVICO')).toBe('Prestador');
    expect(exibir({ nome: 'x', rotulo: 'x', tipo: 'booleano' }, false)).toBe('Não');
  });
});
