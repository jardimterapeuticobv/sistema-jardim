// Telas simples: Início, Mais, Configurações e as que chegam nas próximas fases.
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { auth, db } from '../dados/firebase';
import { salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { diaManaus, horaManaus } from '../dominio/horario';
import { rotuloPerfil } from '../dominio/perfis';
import { schemaClinica } from '../schemas/clinica';
import { AMBIENTE } from '../config';
import { h } from '../ui/dom';
import { aviso, caixaErro } from '../ui/erros';
import { formulario } from '../ui/formulario';
import type { Tela } from '../ui/shell';

export const telaInicio: Tela = (area, app) => {
  app.titulo('Início');
  const lista = h('ul', { class: 'lista' }, h('li', { class: 'discreto', text: 'Carregando…' }));
  area.append(
    h('p', { class: 'discreto', text: `Olá, ${app.usuario.nome.split(' ')[0]} · ${rotuloPerfil(app.usuario.perfil)}` }),
    h('h2', { text: 'Atendimentos de hoje' }),
    lista,
  );

  const hoje = diaManaus(Date.now());
  const q = query(collection(db, 'atendimentos'),
    where('inicio', '>=', hoje.inicio), where('inicio', '<', hoje.fim), orderBy('inicio'));
  return onSnapshot(q, (snap) => {
    lista.replaceChildren(...snap.docs.map((d) => {
      const a = d.data();
      return h('li', { text: `${horaManaus(a.inicio)}–${horaManaus(a.fim)} · ${a.pacienteNome} · ${a.terapeutaNome} · ${a.status}` });
    }));
    if (snap.empty) lista.replaceChildren(h('li', { class: 'discreto', text: 'Nenhum atendimento hoje.' }));
  }, (e) => lista.replaceChildren(caixaErro(e, () => app.ir('inicio'))));
};

/** Telas que ainda não existem: mostram em que fase chegam. */
export const emBreve = (titulo: string, fase: string): Tela => (area, app) => {
  app.titulo(titulo);
  area.append(h('p', { class: 'discreto', text: `Chega na ${fase}.` }));
};

export const telaMais: Tela = (area, app) => {
  app.titulo('Mais');
  const admin = app.usuario.perfil === 'ADMIN';
  const item = (rota: string, rotulo: string, desc: string) =>
    h('a', { class: 'cartao', href: `#/${rota}` }, h('strong', { text: rotulo }), h('span', { class: 'discreto', text: desc }));
  area.append(
    h('div', { class: 'cartoes' },
      admin ? item('usuarios', 'Usuários', 'Quem acessa o sistema e com qual perfil') : null,
      admin ? item('config', 'Configurações', 'Dados da clínica e lembretes') : null,
      admin ? item('auditoria', 'Auditoria', 'Quem fez o quê e quando') : null,
    ),
    h('p', { class: 'discreto', text: `${app.usuario.email} · ${rotuloPerfil(app.usuario.perfil)}` }),
    h('button', { class: 'botao secundario', text: 'Sair', on: { click: () => { store.parar(); signOut(auth); } } }),
    h('p', { class: 'discreto pequeno', text: `Ambiente: ${AMBIENTE}` }),
  );
};

export const telaConfig: Tela = (area, app) => {
  app.titulo('Configurações');
  const atual = store.obter('config', 'clinica') ?? null;
  area.append(formulario(schemaClinica, atual ?? { lembreteAtivo: true, lembreteHora: '18:00' }, {
    criando: !atual,
    aoSalvar: async (dados) => {
      await salvar(app.ctx, schemaClinica, atual ? 'clinica' : null, dados, atual);
      aviso('Salvo.');
      app.ir('mais');
    },
    aoCancelar: () => app.ir('mais'),
  }));
};
