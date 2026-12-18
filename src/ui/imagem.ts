// Preparo de arquivos no aparelho antes do envio.
// Fotos: lado maior ≤ 1600 px, JPEG qualidade 0,8. PDF/JPG/PNG até 10 MB.

const LADO_MAX = 1600;
const QUALIDADE = 0.8;
export const LIMITE_BYTES = 10 * 1024 * 1024;

export interface Preparado { nome: string; mime: string; base64: string }

/** Reduz a foto e devolve JPEG em base64. */
export async function reduzirFoto(arquivo: File): Promise<Preparado> {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, LADO_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((ok, falha) =>
    canvas.toBlob((b) => (b ? ok(b) : falha(new Error('Não foi possível ler a foto.'))), 'image/jpeg', QUALIDADE));
  const nome = arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
  return { nome, mime: 'image/jpeg', base64: await paraBase64(blob) };
}

/** Arquivo comum (PDF/JPG/PNG), sem alterar. */
export async function prepararArquivo(arquivo: File): Promise<Preparado> {
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(arquivo.type))
    throw new Error('Use PDF, JPG ou PNG.');
  if (arquivo.size > LIMITE_BYTES) throw new Error('Arquivo maior que 10 MB.');
  return { nome: arquivo.name, mime: arquivo.type, base64: await paraBase64(arquivo) };
}

function paraBase64(b: Blob): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => falha(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(b);
  });
}

/** Converte base64 em endereço local (blob:) para mostrar/baixar sem innerHTML. */
export function urlDeBase64(base64: string, mime: string): string {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
