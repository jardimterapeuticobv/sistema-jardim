// Frequência escaneada: grade funcionário × mês. Tocar numa célula mostra as ações do mês.
import type { Timestamp } from 'firebase/firestore';
import { enviarArquivo } from '../dados/ponte';
import { registrar, salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { nomePasta } from '../dominio/cadastros';
import { idFrequencia, mesesDoAno, situacaoFrequencia } from '../dominio/equipe';
import { isoManaus } from '../dominio/horario';
import type { Arquivo } from '../dominio/schema';
import { schemaFrequencia } from '../schemas/frequencia';
import { h } from '../ui/dom';
import { aviso, mensagemDeErro } from '../ui/erros';
import { prepararArquivo } from '../ui/imagem';
import type { Tela } from '../ui/shell';
import { abrirArquivo } from './arquivo';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const nome = (r: store.Registro) => String(r.nome ?? '');

export const telaFrequencia: Tela = (area, app) => {
  app.titulo('Frequência');
  const mesAtual = isoManaus(Date.now()).slice(0, 7);
  let ano = Number(mesAtual.slice(0, 4));
  let escolhido: { func: store.Registro; mes: string } | null = null;
  let enviando = false;

  const rotuloAno = h('strong', {});
  const pendencias = h('p', { class: 'discreto' });
  const grade = h('div', { class: 'rolagem' });
  const painel = h('div', { attrs: { 'aria-live': 'polite' } });
  const mover = (n: number) => { ano += n; escolhido = null; desenhar(); };
  area.append(
    h('div', { class: 'barra' },
      h('button', { class: 'botao secundario', type: 'button', text: '‹', title: 'Ano anterior', on: { click: () => mover(-1) } }),
      rotuloAno,
      h('button', { class: 'botao secundario', type: 'button', text: '›', title: 'Próximo ano', on: { click: () => mover(1) } })),
    pendencias, painel, grade);

  const registroDe = (funcId: string, mes: string) => store.obter('frequencias', idFrequencia(funcId, mes));

  function desenhar() {
    rotuloAno.textContent = String(ano);
    const meses = mesesDoAno(ano);
    // Inativos só aparecem se tiverem folha enviada no ano.
    const funcionarios = store.lista('funcionarios', nome, true)
      .filter((f) => f.ativo !== false || meses.some((m) => registroDe(f.id, m)));
    let pendentes = 0;
    const linhas = funcionarios.map((f) => {
      const cadastro = (f.criadoEm as Timestamp | null)?.toMillis?.();
      const mesCadastro = isoManaus(cadastro ?? Date.now()).slice(0, 7);
      return h('tr', {}, h('th', { text: nome(f), attrs: { scope: 'row' } }), ...meses.map((m, i) => {
        const s = f.ativo === false && !registroDe(f.id, m) ? 'NAO_SE_APLICA' : situacaoFrequencia(m, !!registroDe(f.id, m), mesAtual, mesCadastro);
        if (s === 'PENDENTE') pendentes++;
        const texto = s === 'ENVIADO' ? '✓' : s === 'PENDENTE' ? '!' : '–';
        const legenda = `${nome(f)}, ${MESES[i]} de ${ano}: ${s === 'ENVIADO' ? 'enviada' : s === 'PENDENTE' ? 'pendente' : 'sem pendência'}`;
        return h('td', {}, h('button', { type: 'button', class: `celula ${s.toLowerCase()}`, text: texto, title: legenda,
          attrs: { 'aria-label': legenda }, disabled: m > mesAtual, on: { click: () => { escolhido = { func: f, mes: m }; desenharPainel(); } } }));
      }));
    });
    pendencias.textContent = `✓ enviada · ! pendente · ${pendentes} pendência(s) em ${ano}`;
    grade.replaceChildren(funcionarios.length
      ? h('table', { class: 'grade' }, h('thead', {}, h('tr', {}, h('th', { text: 'Funcionário' }), ...MESES.map((m) => h('th', { text: m })))), h('tbody', {}, ...linhas))
      : h('p', { class: 'discreto', text: 'Nenhum funcionário cadastrado.' }));
    desenharPainel();
  }

  function desenharPainel() {
    if (enviando) return; // não troca o painel no meio do envio
    if (!escolhido) return painel.replaceChildren(h('p', { class: 'discreto', text: 'Toque num mês para enviar ou abrir a folha.' }));
    const { func, mes } = escolhido;
    const atual = registroDe(func.id, mes);
    const status = h('span', { class: 'discreto', text: atual ? (atual.arquivo as Arquivo).nome : 'Nenhuma folha enviada.' });
    const seletor = h('input', { type: 'file', hidden: true, accept: 'application/pdf,image/jpeg,image/png' });
    const botaoEnviar = h('button', { type: 'button', class: 'botao', text: atual ? 'Trocar folha' : 'Enviar folha', on: { click: () => seletor.click() } });
    seletor.addEventListener('change', async () => {
      const f = seletor.files?.[0];
      if (!f) return;
      enviando = true;
      botaoEnviar.disabled = true;
      status.textContent = 'Enviando…';
      try {
        const pronto = await prepararArquivo(f);
        const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[pronto.mime];
        const r = await enviarArquivo(`Funcionarios/${nomePasta(func.nome, func.id)}/Frequencia/${mes.slice(0, 4)}`,
          `Frequencia ${mes} - ${nome(func)}.${ext}`, pronto.mime, pronto.base64);
        const dados = { funcionario: func.id, funcionarioNome: nome(func), mes, arquivo: { fileId: r.fileId, nome: r.nome, mime: r.mime } };
        const antes = registroDe(func.id, mes) ?? null;
        const id = await salvar(app.ctx, schemaFrequencia, antes?.id ?? null, dados, antes);
        await registrar(app.ctx, 'UPLOAD', 'frequencias', id, schemaFrequencia.rotulo(dados)).catch(() => undefined);
        aviso('Folha enviada.');
        enviando = false;
        desenhar();
      } catch (e) {
        enviando = false;
        botaoEnviar.disabled = false;
        status.textContent = mensagemDeErro(e);
      }
    });
    painel.replaceChildren(h('div', { class: 'cartao' },
      h('strong', { text: `${nome(func)} · ${MESES[Number(mes.slice(5)) - 1]}/${mes.slice(0, 4)}` }),
      status,
      h('div', { class: 'acoes' },
        atual ? h('button', { type: 'button', class: 'botao secundario', text: 'Abrir',
          on: { click: () => abrirArquivo(app, 'frequencias', atual.id, atual.arquivo as Arquivo).catch((e) => aviso(mensagemDeErro(e))) } }) : null,
        botaoEnviar, seletor)));
  }

  desenhar();
  // Abre com o mês atual à vista (no celular a grade não cabe inteira).
  const cabecalho = grade.querySelectorAll('thead th')[Number(mesAtual.slice(5))] as HTMLElement | undefined;
  if (cabecalho) grade.scrollLeft = cabecalho.offsetLeft + cabecalho.offsetWidth - grade.clientWidth;
  app.aoMudar(desenhar);
};
