// Build mínimo: compila o TypeScript com esbuild e copia public/ para dist/.
// Uso: node scripts/build.mjs [dev|prod] [--servir]
import { build, context } from 'esbuild';
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

const ambiente = process.argv[2] === 'prod' ? 'prod' : 'dev';
const servir = process.argv.includes('--servir');
const versao = new Date().toISOString().replace(/\D/g, '').slice(0, 14);

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace('__VERSAO__', versao));
// "?v=" muda a cada publicação: o navegador não reaproveita app.js/estilo.css antigos do cache HTTP.
writeFileSync('dist/index.html', readFileSync('dist/index.html', 'utf8')
  .replace('href="estilo.css"', `href="estilo.css?v=${versao}"`)
  .replace('src="app.js"', `src="app.js?v=${versao}"`));

const opcoes = {
  entryPoints: ['src/main.ts'],
  outfile: 'dist/app.js',
  bundle: true,
  format: 'esm',
  minify: ambiente === 'prod',
  sourcemap: servir, // mapas só no servidor local; nada de código-fonte no repo público
  target: 'es2022',
  define: { __AMBIENTE__: JSON.stringify(ambiente) },
};

if (servir) {
  const ctx = await context(opcoes);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: 'dist', port: 5173 });
  console.log(`Servindo em http://localhost:${port} (ambiente ${ambiente})`);
} else {
  await build(opcoes);
  console.log(`Build ${ambiente} pronto em dist/`);
}
