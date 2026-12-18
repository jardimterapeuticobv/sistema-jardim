// Lembretes (só ADMIN): o que sairia para amanhã (sem enviar) e o registro dos envios.
import { collection, getDocs, limit, orderBy, query, type Timestamp } from 'firebase/firestore';
import { previaLembretes, reinstalarTarefas } from '../dados/ponte';
import { dataManaus, horaManaus } from '../dominio/horario';
import { h } from '../ui/dom';
import { aviso, caixaErro, mensagemDeErro } from '../ui/erros';
import type { Tela } from '../ui/shell';

const SITUACAO: Record<string, string> = { ENVIADO: 'Enviado', ERRO: 'Falhou', ENVIANDO: 'Envio interrompido (pode não ter chegado)' };
const br = (iso: string) => iso.split('-').reverse().join('/');

interface Linha { tipo: string; data: string; email?: string; responsavel?: string; status?: string; erro?: string; em?: Timestamp | null;
  enviados?: number; falhas?: number; semCota?: string[] }

export const telaLembretes: Tela = (area, app) => {
  app.titulo('Lembretes');
  const previa = h('div', { class: 'cartoes' });
  const historico = h('div', { class: 'cartoes' }, h('p', { class: 'discreto', text: 'Carregando…' }));

  const botao = (texto: string, acao: () => Promise<void>) => h('button', { class: 'botao secundario', type: 'button', text: texto,
    on: { click: async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try { await acao(); } catch (err) { aviso(mensagemDeErro(err)); } finally { b.disabled = false; }
    } } });

  area.append(
    h('div', { class: 'barra' },
      botao('Ver lembretes de amanhã', async () => {
        previa.replaceChildren(h('p', { class: 'discreto', text: 'Montando…' }));
        const r = await previaLembretes().catch((e) => { previa.replaceChildren(); throw e; });
        previa.replaceChildren(
          h('p', { class: 'discreto', text: `${r.lembretes.length} e-mail(s) para ${br(r.data)}. Nada foi enviado agora. ` +
            (r.ativo ? `O envio começa às ${r.hora}.` : 'O envio está desligado em Configurações.') + ` Cota de hoje: ${r.cota}.` }),
          ...r.lembretes.map((l) => h('div', { class: 'cartao' },
            h('strong', { text: `${l.responsavel} · ${l.email}` }), h('p', { class: 'texto-email', text: l.texto }))));
      }),
      botao('Reinstalar tarefas automáticas', async () => {
        if (!confirm('Recriar as tarefas da conta da clínica: lembretes, backup semanal e sincronização da agenda?')) return;
        const t = await reinstalarTarefas();
        aviso(`${t.length} tarefas instaladas.`);
      }),
      h('a', { class: 'botao-link', href: '#/config', text: 'Horário e texto' })),
    previa,
    h('h2', { text: 'Envios' }),
    historico,
  );

  const carregar = () => getDocs(query(collection(app.ctx.db, 'lembretes'), orderBy('em', 'desc'), limit(100))).then((snap) => {
    const linhas = snap.docs.map((d) => d.data() as Linha);
    historico.replaceChildren(...linhas.map((l) => {
      const quando = l.em ? `${dataManaus(l.em.toMillis())} ${horaManaus(l.em.toMillis())}` : '';
      if (l.tipo === 'RESUMO') return h('div', { class: 'cartao' },
        h('strong', { text: `Resumo · sessões de ${br(l.data)}` }),
        h('span', { text: `${l.enviados ?? 0} enviado(s), ${l.falhas ?? 0} com falha, ${l.semCota?.length ?? 0} sem cota` }),
        l.semCota?.length ? h('span', { class: 'erro', text: `Sem aviso: ${l.semCota.join(', ')}` }) : null,
        h('span', { class: 'discreto pequeno', text: quando }));
      return h('div', { class: 'cartao' },
        h('strong', { text: `${l.responsavel} · ${l.email}` }),
        h('span', { class: l.status === 'ENVIADO' ? '' : 'erro', text: `${SITUACAO[l.status ?? ''] ?? l.status} · sessões de ${br(l.data)}${l.erro ? ` · ${l.erro}` : ''}` }),
        h('span', { class: 'discreto pequeno', text: quando }));
    }));
    if (!linhas.length) historico.replaceChildren(h('p', { class: 'discreto', text: 'Nenhum envio ainda.' }));
  }).catch((e) => historico.replaceChildren(caixaErro(e, carregar)));
  carregar();
};
