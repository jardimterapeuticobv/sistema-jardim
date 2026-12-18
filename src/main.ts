// Entrada do app: login → carregamento → shell.
// Regra do projeto: nunca usar innerHTML com dados; só createElement/textContent.

import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { AMBIENTE } from './config';
import { auth, db } from './dados/firebase';
import * as store from './dados/store';
import type { Perfil, Usuario } from './dominio/perfis';
import { schemaUsuario } from './schemas/usuario';
import { definirSincronizador } from './agenda/operacoes';
import { enviarSincronizacao } from './dados/ponte';
import { telaAgenda } from './telas/agenda';
import { telaResumo } from './telas/resumo';
import { telaAuditoria } from './telas/auditoria';
import { emBreve, telaConfig, telaInicio, telaMais } from './telas/basicas';
import { telaCadastro } from './telas/cadastro';
import { telaFrequencia } from './telas/frequencia';
import { telaLembretes } from './telas/lembretes';
import { telaOrcamentos } from './telas/orcamentos';
import { schemaEspaco, schemaEspecialidade, schemaServico } from './schemas/base';
import { schemaFuncionario } from './schemas/funcionario';
import { schemaPaciente } from './schemas/paciente';
import { h } from './ui/dom';
import { caixaErro, mensagemDeErro } from './ui/erros';
import { iniciarShell, type Tela } from './ui/shell';

const raiz = document.getElementById('app')!;
let fecharShell: (() => void) | undefined;

const TELAS: Record<string, Tela> = {
  inicio: telaInicio,
  agenda: telaAgenda,
  resumo: telaResumo,
  pacientes: telaCadastro(schemaPaciente, 'pacientes'),
  arquivos: emBreve('Arquivos', 'Fase 5'),
  mais: telaMais,
  funcionarios: telaCadastro(schemaFuncionario, 'funcionarios'),
  servicos: telaCadastro(schemaServico, 'servicos'),
  especialidades: telaCadastro(schemaEspecialidade, 'especialidades'),
  espacos: telaCadastro(schemaEspaco, 'espacos'),
  usuarios: telaCadastro(schemaUsuario, 'usuarios'),
  config: telaConfig,
  auditoria: telaAuditoria,
  frequencia: telaFrequencia,
  orcamentos: telaOrcamentos,
  lembretes: telaLembretes,
};

// Coleções carregadas de uma vez ao entrar ("mostra e atualiza").
const COLECOES_EQUIPE = ['config', 'especialidades', 'servicos', 'espacos', 'funcionarios', 'pacientes', 'frequencias'];

function telaLogin(msg?: string) {
  fecharShell?.();
  fecharShell = undefined;
  const entrar = h('button', { class: 'botao', text: 'Entrar com Google' });
  entrar.addEventListener('click', () => {
    signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => telaLogin(mensagemDeErro(e)));
  });
  raiz.replaceChildren(h('section', { class: 'tela-login' },
    h('h1', { text: 'Jardim Terapêutico' }),
    AMBIENTE === 'dev' ? h('p', { class: 'etiqueta', text: 'Ambiente de testes' }) : null,
    msg ? h('p', { class: 'erro', text: msg }) : null,
    entrar));
}

function telaCarregando() {
  raiz.replaceChildren(h('section', { class: 'tela-login' },
    h('h1', { text: 'Jardim Terapêutico' }),
    h('div', { class: 'carregando', attrs: { 'aria-hidden': 'true' } }),
    h('p', { class: 'discreto', text: 'Carregando dados…' })));
}

async function entrar(u: User) {
  telaCarregando();
  const email = (u.email ?? '').toLowerCase();
  try {
    const perfil = (await getDoc(doc(db, 'usuarios', email))).data();
    if (!perfil || perfil.ativo !== true) {
      await signOut(auth);
      return telaLogin('Seu acesso não está liberado. Fale com a administração.');
    }
    const usuario: Usuario = { uid: u.uid, email, nome: String(perfil.nome ?? u.displayName ?? email), perfil: perfil.perfil as Perfil };
    const colecoes = usuario.perfil === 'ADMIN' ? [...COLECOES_EQUIPE, 'usuarios', 'orcamentos'] : COLECOES_EQUIPE;
    await store.iniciar(db, colecoes);
    fecharShell = iniciarShell(raiz, usuario, { db, uid: u.uid, email }, TELAS);
  } catch (e) {
    raiz.replaceChildren(h('section', { class: 'tela-login' },
      h('h1', { text: 'Jardim Terapêutico' }),
      caixaErro(e, () => entrar(u)),
      h('button', { class: 'botao secundario', text: 'Sair', on: { click: () => { store.parar(); signOut(auth); } } })));
  }
}

// Toda mudança na agenda pede o espelho no Google Agenda (sem travar a tela).
definirSincronizador(enviarSincronizacao);

onAuthStateChanged(auth, (u) => (u ? entrar(u) : telaLogin()));

document.title = AMBIENTE === 'dev' ? 'Jardim (dev)' : 'Jardim Terapêutico';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
