// Avisos da Início: aniversários (equipe toda) e problemas no envio dos lembretes (só ADMIN).
import { doc, getDoc } from 'firebase/firestore';
import * as store from '../dados/store';
import { somarDias } from '../dominio/agenda';
import { aniversarios, type Pessoa } from '../dominio/equipe';
import { isoManaus } from '../dominio/horario';
import type { Dados } from '../dominio/schema';
import { VINCULOS } from '../schemas/funcionario';
import { h } from '../ui/dom';
import type { App } from '../ui/shell';

function pessoas(): Pessoa[] {
  const nome = (r: Dados) => String(r.nome ?? '');
  const pacientes = store.lista('pacientes', nome);
  return [
    ...pacientes.map((p) => ({ nome: nome(p), papel: 'paciente', data: p.nascimento as string | null })),
    ...pacientes.flatMap((p) => ((p.contatos ?? []) as Dados[]).filter((c) => c.responsavel === true)
      .map((c) => ({ nome: nome(c), papel: `responsável por ${nome(p)}`, data: c.nascimento as string | null }))),
    ...store.lista('funcionarios', nome).map((f) => ({ nome: nome(f), data: f.aniversario as string | null,
      papel: (VINCULOS.find((v) => v.valor === f.vinculo)?.rotulo ?? 'equipe').toLowerCase() })),
  ];
}

export function avisosDaInicio(app: App): HTMLElement {
  const festa = h('div', {});
  const desenhar = () => {
    const lista = aniversarios(pessoas(), isoManaus(Date.now()));
    festa.replaceChildren(...(lista.length ? [h('div', { class: 'caixa-aviso' },
      h('strong', { text: 'Aniversários' }),
      h('ul', {}, ...lista.map((a) => h('li', { text: `${a.quando === 'hoje' ? 'Hoje' : 'Amanhã'}: ${a.nome} (${a.papel})` }))))] : []));
  };
  desenhar();
  app.aoMudar(desenhar);

  const lembretes = h('div', {});
  if (app.usuario.perfil === 'ADMIN') {
    // Resumo do envio de hoje (sobre amanhã) e do de ontem (sobre hoje).
    const hoje = isoManaus(Date.now());
    Promise.all([somarDias(hoje, 1), hoje].map((d) => getDoc(doc(app.ctx.db, 'lembretes', `resumo_${d}`)))).then((docs) => {
      for (const r of docs.filter((d) => d.exists()).map((d) => d.data() as { data: string; falhas: number; semCota: string[] })) {
        if (!r.falhas && !r.semCota?.length) continue;
        const [a, m, d] = r.data.split('-');
        lembretes.append(h('a', { class: 'caixa-aviso', href: '#/lembretes', text: `Lembretes de ${d}/${m}/${a}: ` + [
          r.semCota?.length ? `${r.semCota.length} sem enviar (cota de e-mails do dia acabou)` : '',
          r.falhas ? `${r.falhas} com falha` : ''].filter(Boolean).join(' e ') + '. Ver quem ficou sem aviso.' }));
      }
    }).catch((e) => console.error(e)); // sem rede: só não mostra o aviso
  }
  return h('div', { class: 'cartoes' }, festa, lembretes);
}
