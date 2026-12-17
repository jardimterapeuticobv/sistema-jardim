// Barra dados sensíveis no repositório público: CPF válido, e-mail real,
// chave privada e imagens/planilhas fora da pasta de ícones.
// Roda na CI e pode rodar antes do commit: npm run verificar:sensiveis
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const arquivos = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => f !== 'package-lock.json');

// E-mails permitidos: fictícios, noreply e de exemplo.
const emailPermitido = (e) =>
  /(@users\.noreply\.github\.com|noreply@anthropic\.com|@exemplo\.(com|test)|@example\.(com|org)|@teste\.test)$/i.test(e);

function cpfValido(n) {
  if (!/^\d{11}$/.test(n) || /^(\d)\1{10}$/.test(n)) return false;
  const dv = (base) => {
    const s = base.split('').reduce((t, d, i) => t + Number(d) * (base.length + 1 - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(n.slice(0, 9)) === Number(n[9]) && dv(n.slice(0, 10)) === Number(n[10]);
}

const problemas = [];
for (const f of arquivos) {
  if (/\.(jpe?g|png|heic|pdf|xlsx?|csv|docx?)$/i.test(f) && !f.startsWith('public/icones/')) {
    problemas.push(`${f}: arquivo de imagem/documento não pode ir para o repositório`);
    continue;
  }
  let txt;
  try { txt = readFileSync(f, 'utf8'); } catch { continue; }
  if (txt.includes(['PRIVATE', 'KEY-----'].join(' '))) problemas.push(`${f}: chave privada`);
  for (const e of txt.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [])
    if (!emailPermitido(e)) problemas.push(`${f}: e-mail real? ${e}`);
  for (const c of txt.match(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g) ?? [])
    if (cpfValido(c.replace(/\D/g, '')) && !f.startsWith('tests/')) problemas.push(`${f}: CPF válido ${c}`);
}

if (problemas.length) {
  console.error('Dados sensíveis encontrados:\n- ' + problemas.join('\n- '));
  process.exit(1);
}
console.log(`OK: ${arquivos.length} arquivos sem dados sensíveis.`);
