// Moldura do app: cabeçalho, menu (barra inferior no celular, lateral no desktop)
// e roteamento por hash (#/pacientes, #/usuarios/novo...).

import type { Contexto } from '../dados/repositorio';
import * as store from '../dados/store';
import { podeVer, type Usuario } from '../dominio/perfis';
import { h, icone } from './dom';
import { aviso, caixaErro } from './erros';

export interface App {
  usuario: Usuario;
  ctx: Contexto;
  ir: (rota: string) => void;
  titulo: (t: string) => void;
  /** Roda fn sempre que os dados mudarem, até sair da tela. */
  aoMudar: (fn: () => void) => void;
}

/** Uma tela recebe a área de conteúdo; pode devolver uma função de limpeza. */
export type Tela = (area: HTMLElement, app: App, param?: string) => void | (() => void);

const MENU = [
  { rota: 'inicio', rotulo: 'Início', icone: 'inicio' },
  { rota: 'agenda', rotulo: 'Agenda', icone: 'agenda' },
  { rota: 'pacientes', rotulo: 'Pacientes', icone: 'pacientes' },
  { rota: 'arquivos', rotulo: 'Arquivos', icone: 'arquivos' },
  { rota: 'mais', rotulo: 'Mais', icone: 'mais' },
] as const;

// Telas que pertencem a "Mais" no menu.
const DO_MAIS = ['usuarios', 'config', 'auditoria', 'funcionarios', 'servicos', 'especialidades', 'espacos', 'frequencia', 'orcamentos', 'lembretes'];

export function iniciarShell(raiz: HTMLElement, usuario: Usuario, ctx: Contexto, telas: Record<string, Tela>): () => void {
  const titulo = h('h1', { class: 'titulo' });
  const status = h('p', { class: 'status-conexao', attrs: { role: 'status' } });
  const botaoAtualizar = h('button', { class: 'botao-icone', title: 'Atualizar', attrs: { 'aria-label': 'Atualizar' } }, icone('atualizar'));
  const area = h('main', { class: 'conteudo' });
  const links = MENU.map((m) => h('a', { href: `#/${m.rota}`, class: 'item-menu' }, icone(m.icone), h('span', { text: m.rotulo })));
  const nav = h('nav', { class: 'menu', attrs: { 'aria-label': 'Menu principal' } },
    h('div', { class: 'marca', text: 'Jardim Terapêutico' }), ...links);

  raiz.replaceChildren(
    h('div', { class: 'shell' }, nav,
      h('div', { class: 'pagina' }, h('header', { class: 'topo' }, titulo, botaoAtualizar), status, area)),
  );

  botaoAtualizar.addEventListener('click', async () => {
    botaoAtualizar.classList.add('girando');
    try { await store.atualizar(); aviso('Atualizado.'); } catch (e) { aviso('Não foi possível atualizar.'); console.error(e); }
    finally { botaoAtualizar.classList.remove('girando'); }
  });

  const mostrarStatus = () => {
    status.textContent = store.semConexao() ? 'Sem conexão: mostrando dados salvos no aparelho.' : '';
  };

  let limpar: (() => void) | void;
  let ouvintes: (() => void)[] = [];

  const abrir = () => {
    if (limpar) limpar();
    ouvintes.forEach((f) => f());
    ouvintes = [];
    const [base = 'inicio', param] = location.hash.replace(/^#\/?/, '').split('/');
    const tela = telas[base];
    if (!tela || !podeVer(usuario.perfil, base)) { location.hash = '#/inicio'; return; }

    const ativo = DO_MAIS.includes(base) ? 'mais' : base === 'resumo' ? 'pacientes' : base;
    links.forEach((a, i) => a.classList.toggle('ativo', MENU[i].rota === ativo));
    area.replaceChildren();
    const app: App = {
      usuario, ctx,
      // Mesma rota (ex.: salvar e voltar ao detalhe): redesenha, pois o hash não muda.
      ir: (r) => { if (location.hash === `#/${r}`) abrir(); else location.hash = `#/${r}`; },
      titulo: (t) => { titulo.textContent = t; },
      aoMudar: (fn) => { ouvintes.push(store.ouvir(fn)); },
    };
    try {
      limpar = tela(area, app, param ? decodeURIComponent(param) : undefined);
    } catch (e) {
      area.replaceChildren(caixaErro(e, abrir));
    }
    area.focus({ preventScroll: true });
  };

  const pararStatus = store.ouvir(mostrarStatus);
  window.addEventListener('hashchange', abrir);
  mostrarStatus();
  abrir();

  return () => {
    window.removeEventListener('hashchange', abrir);
    pararStatus();
    if (limpar) limpar();
    ouvintes.forEach((f) => f());
  };
}
