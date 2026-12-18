// Criação de orçamento com número único.
// O número é o id do documento: se outra pessoa acabou de usar o mesmo, as Rules recusam
// e tentamos o próximo, lendo os números direto do banco.
import { collection, getDocs } from 'firebase/firestore';
import { numeroOrcamento, proximoNumero } from '../dominio/orcamento';
import type { Dados } from '../dominio/schema';
import { schemaOrcamento } from '../schemas/orcamento';
import { salvar, type Contexto } from './repositorio';

export async function criarOrcamento(ctx: Contexto, dados: Dados, numerosConhecidos: string[], ano: string): Promise<string> {
  let numeros = numerosConhecidos;
  for (let tentativa = 1; ; tentativa++) {
    const numero = numeroOrcamento(ano, proximoNumero(numeros, ano));
    try {
      return await salvar(ctx, schemaOrcamento, null, { ...dados, numero, status: 'RASCUNHO', pdf: null }, null);
    } catch (e) {
      if (tentativa === 4 || !String((e as { code?: string }).code ?? '').includes('permission-denied')) throw e;
      numeros = (await getDocs(collection(ctx.db, 'orcamentos'))).docs.map((d) => d.id);
    }
  }
}
