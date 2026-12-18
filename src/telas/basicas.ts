// Telas simples: Início, Mais, Configurações e as que chegam nas próximas fases.
import { signOut } from 'firebase/auth';
import { ouvirPeriodo } from '../dados/atendimentos';
import { auth, db } from '../dados/firebase';
import { sincronizarPendentes } from '../dados/ponte';
import { salvar } from '../dados/repositorio';
import * as store from '../dados/store';
import { esmaecido } from '../dominio/agenda';
import { diaManaus } from '../dominio/horario';
import { cartaoAtendimento } from './agenda';
import { botoesStatus } from './atendimento';
import { rotuloPerfil } from '../dominio/perfis';
import { schemaClinica } from '../schemas/clinica';
import { AMBIENTE } from '../config';
import { h } from '../ui/dom';
import { aviso, caixaErro, mensagemDeErro } from '../ui/erros';
import { criarIniciais } from './iniciais';
import { formulario } from '../ui/formulario';
import { abrirArquivo, enviarCampo } from './arquivo';
import { avisosDaInicio } from './avisos';
import type { Tela } from '../ui/shell';

/** Quadro do dia: confirmar presença ou falta direto daqui, com "desfazer". */
export const telaInicio: Tela = (area, app) => {
  app.titulo('Início');
  const lista = h('div', { class: 'cartoes' }, h('p', { class: 'discreto', text: 'Carregando…' }));
  const resumo = h('p', { class: 'discreto' });
  area.append(
    h('p', { class: 'discreto', text: `Olá, ${app.usuario.nome.split(' ')[0]} · ${rotuloPerfil(app.usuario.perfil)}` }),
    avisosDaInicio(app),
    h('div', { class: 'barra' }, h('h2', { text: 'Atendimentos de hoje' }),
      h('a', { class: 'botao secundario', href: '#/agenda', text: 'Abrir agenda' })),
    resumo,
    lista,
  );

  const hoje = diaManaus(Date.now());
  return ouvirPeriodo(db, hoje.inicio, hoje.fim, (todos) => {
    const doDia = todos.filter((a) => a.ativo !== false);
    const falta = doDia.filter((a) => a.status === 'AGENDADO').length;
    resumo.textContent = doDia.length ? `${doDia.filter((a) => !esmaecido(a.status)).length} no dia · ${falta} sem confirmação` : '';
    lista.replaceChildren(...doDia.map((a) => cartaoAtendimento(a, botoesStatus(app, a))));
    if (!doDia.length) lista.replaceChildren(h('p', { class: 'discreto', text: 'Nenhum atendimento hoje.' }));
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

  // Base vazia: o ADMIN pode criar as especialidades e serviços iniciais com um clique.
  const vazio = admin && store.lista('especialidades', String, true).length === 0 && store.lista('servicos', String, true).length === 0;
  const iniciais = vazio ? h('button', { class: 'botao', text: 'Criar especialidades e serviços iniciais',
    on: { click: async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = 'Criando…';
      try { await criarIniciais(app.ctx); aviso('Criados. Ajuste duração e valores em Serviços.'); b.remove(); }
      catch (err) { aviso(mensagemDeErro(err)); b.disabled = false; b.textContent = 'Tentar de novo'; }
    } } }) : null;

  area.append(h('div', {},
    h('h2', { text: 'Cadastros' }),
    iniciais,
    h('div', { class: 'cartoes' },
      item('funcionarios', 'Funcionários', 'Terapeutas, estagiários e prestadores'),
      item('servicos', 'Serviços', 'Duração, valor, cobrança e cor'),
      item('especialidades', 'Especialidades', 'ABA, Psicologia…'),
      item('espacos', 'Espaços', 'Salas e capacidade'),
    ),
    h('h2', { text: 'Equipe' }),
    h('div', { class: 'cartoes' }, item('frequencia', 'Frequência', 'Folhas escaneadas por funcionário e mês')),
    admin ? h('h2', { text: 'Administração' }) : null,
    h('div', { class: 'cartoes' },
      admin ? item('orcamentos', 'Orçamentos', 'Propostas para as famílias') : null,
      admin ? item('lembretes', 'Lembretes', 'E-mails de amanhã e histórico') : null,
      admin ? item('usuarios', 'Usuários', 'Quem acessa o sistema e com qual perfil') : null,
      admin ? item('config', 'Configurações', 'Dados da clínica e lembretes') : null,
      admin ? item('auditoria', 'Auditoria', 'Quem fez o quê e quando') : null,
    ),
    h('button', { class: 'botao secundario', type: 'button', text: 'Sincronizar pendentes com o Google Agenda',
      on: { click: async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        try { const r = await sincronizarPendentes(); aviso(`${r.ok} sincronizado(s)${r.erro ? `, ${r.erro} com erro` : ''}.`); }
        catch (err) { aviso(mensagemDeErro(err)); }
        finally { b.disabled = false; }
      } } }),
    h('p', { class: 'discreto', text: `${app.usuario.email} · ${rotuloPerfil(app.usuario.perfil)}` }),
    h('button', { class: 'botao secundario', text: 'Sair', on: { click: () => { store.parar(); signOut(auth); } } }),
    h('p', { class: 'discreto pequeno', text: `Ambiente: ${AMBIENTE}` }),
  ));
};

export const telaConfig: Tela = (area, app) => {
  app.titulo('Configurações');
  const atual = store.obter('config', 'clinica') ?? null;
  area.append(formulario(schemaClinica, atual ?? { lembreteAtivo: true, lembreteHora: '18:00' }, {
    criando: !atual,
    enviar: (c, arquivo, registro) => enviarCampo(app, schemaClinica, 'clinica', c, arquivo, registro),
    abrir: (a) => abrirArquivo(app, 'config', 'clinica', a),
    aoSalvar: async (dados) => {
      await salvar(app.ctx, schemaClinica, atual ? 'clinica' : null, dados, atual);
      aviso('Salvo.');
      app.ir('mais');
    },
    aoCancelar: () => app.ir('mais'),
  }));
};
