// Montagem de tela sem innerHTML: só createElement e textContent.

type Filho = Node | string | null | undefined | false;
type Props = {
  class?: string;
  text?: string;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }>;
  attrs?: Record<string, string>;
} & Record<string, unknown>;

/** h('button', { class: 'botao', on: { click } }, 'Salvar') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...filhos: Filho[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: classe, text, on, attrs, ...resto } = props;
  if (classe) e.className = classe;
  if (text !== undefined) e.textContent = text;
  if (on) for (const [ev, fn] of Object.entries(on)) e.addEventListener(ev, fn as EventListener);
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const [k, v] of Object.entries(resto)) if (v !== undefined) (e as unknown as Record<string, unknown>)[k] = v;
  for (const f of filhos) if (f !== null && f !== undefined && f !== false) e.append(f);
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Ícone de linha (24x24). Os caminhos são fixos no código, nunca dados. */
export function icone(nome: keyof typeof ICONES): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('icone');
  for (const d of ICONES[nome]) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

const ICONES = {
  inicio: ['M3 11l9-7 9 7', 'M5 10v10h14V10'],
  agenda: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  pacientes: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21c0-4 4-6 8-6s8 2 8 6'],
  arquivos: ['M3 6h6l2 2h10v11H3z'],
  mais: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  atualizar: ['M20 12a8 8 0 1 1-2.3-5.7', 'M20 4v5h-5'],
};
