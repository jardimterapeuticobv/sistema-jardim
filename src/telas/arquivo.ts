// Envio e abertura de arquivos do Drive, sempre com registro na auditoria.
import { enviarArquivo, lerArquivo } from '../dados/ponte';
import { registrar } from '../dados/repositorio';
import type { Arquivo, Campo, Dados, Schema } from '../dominio/schema';
import { aviso } from '../ui/erros';
import { prepararArquivo, reduzirFoto, urlDeBase64 } from '../ui/imagem';
import type { App } from '../ui/shell';

/** Envia o arquivo de um campo do formulário para a pasta do registro. */
export async function enviarCampo(app: App, s: Schema, id: string, c: Campo, arquivo: File, registro: Dados): Promise<Arquivo> {
  if (!String(registro.nome ?? '').trim()) throw new Error('Preencha o nome antes de enviar arquivos.');
  const pronto = c.tipo === 'foto' ? await reduzirFoto(arquivo) : await prepararArquivo(arquivo);
  const pasta = s.pastaDrive!(registro, id) + (c.subpasta ? `/${c.subpasta}` : '');
  const r = await enviarArquivo(pasta, pronto.nome, pronto.mime, pronto.base64);
  await registrar(app.ctx, 'UPLOAD', s.colecao, id, `${c.rotulo}: ${r.nome}`).catch(() => undefined);
  aviso('Arquivo enviado. Lembre de salvar.');
  return { fileId: r.fileId, nome: r.nome, mime: r.mime };
}

/** Abre o arquivo em outra aba. Chamar direto do clique. */
export async function abrirArquivo(app: App, colecao: string, id: string | null, a: Arquivo): Promise<void> {
  // A janela abre já no clique (senão o navegador bloqueia) e recebe o arquivo depois.
  const janela = window.open('', '_blank');
  aviso('Abrindo…');
  try {
    const r = await lerArquivo(a.fileId);
    if (id) registrar(app.ctx, 'VER', colecao, id, r.nome).catch(() => undefined);
    const url = urlDeBase64(r.base64, r.mime);
    if (janela) janela.location.href = url; else window.location.href = url;
  } catch (e) {
    janela?.close();
    throw e;
  }
}
