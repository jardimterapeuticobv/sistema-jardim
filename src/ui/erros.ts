// Mensagens de erro em português claro, sem detalhes técnicos.
import { h } from './dom';

export function mensagemDeErro(e: unknown): string {
  const codigo = (e as { code?: string })?.code ?? '';
  if (codigo.includes('permission-denied')) return 'Você não tem permissão para isso.';
  if (codigo.includes('unavailable') || codigo.includes('network')) return 'Sem conexão com a internet.';
  if (codigo.includes('popup-closed') || codigo.includes('cancelled-popup')) return 'A janela de login foi fechada.';
  if (codigo.includes('popup-blocked')) return 'O navegador bloqueou a janela de login. Libere pop-ups e tente de novo.';
  if (e instanceof Error && !codigo && e.message && !/[{}()<>]/.test(e.message)) return e.message;
  return 'Algo deu errado.';
}

/** Caixa de erro com botão "Tentar de novo". */
export function caixaErro(e: unknown, tentar?: () => void): HTMLElement {
  console.error(e);
  return h('div', { class: 'caixa-erro', attrs: { role: 'alert' } },
    h('p', { text: mensagemDeErro(e) }),
    tentar ? h('button', { class: 'botao secundario', text: 'Tentar de novo', on: { click: tentar } }) : null,
  );
}

/** Aviso rápido no rodapé da tela. */
export function aviso(texto: string): void {
  const a = h('div', { class: 'aviso', text: texto, attrs: { role: 'status' } });
  document.body.append(a);
  setTimeout(() => a.remove(), 3000);
}
