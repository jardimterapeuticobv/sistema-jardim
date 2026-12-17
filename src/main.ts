// Tela mínima do spike: login, perfil, agenda do dia (funciona sem rede).
// Regra do projeto: nunca usar innerHTML com dados; só createElement/textContent.

import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  initializeFirestore,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  where,
} from 'firebase/firestore';
import { AMBIENTE, firebaseConfig } from './config';
import { diaManaus, horaManaus } from './dominio/horario';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Cache persistente: os dados lidos ficam no aparelho e aparecem mesmo sem rede.
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

const raiz = document.getElementById('app')!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, texto?: string, classe?: string) {
  const e = document.createElement(tag);
  if (texto !== undefined) e.textContent = texto;
  if (classe) e.className = classe;
  return e;
}

function tela(...filhos: Node[]) {
  raiz.replaceChildren(...filhos);
}

function telaLogin(msg?: string) {
  const b = el('button', 'Entrar com Google', 'botao');
  b.onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(() => telaLogin('Não foi possível entrar. Tente de novo.'));
  tela(el('h1', 'Jardim Terapêutico'), ...(msg ? [el('p', msg, 'erro')] : []), b);
}

function telaAgenda(nome: string, perfil: string) {
  const lista = el('ul', undefined, 'lista');
  const status = el('p', 'Carregando…', 'discreto');
  const sair = el('button', 'Sair', 'botao secundario');
  sair.onclick = () => signOut(auth);
  tela(el('h1', 'Agenda de hoje'), el('p', `${nome} · ${perfil}`, 'discreto'), status, lista, sair);

  const hoje = diaManaus(Date.now());
  const q = query(
    collection(db, 'atendimentos'),
    where('inicio', '>=', hoje.inicio),
    where('inicio', '<', hoje.fim),
    orderBy('inicio'),
  );
  // "Mostra e atualiza": o snapshot do cache chega primeiro, o do servidor depois.
  onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    lista.replaceChildren(
      ...snap.docs.map((d) => {
        const a = d.data();
        return el('li', `${horaManaus(a.inicio)}–${horaManaus(a.fim)} · ${a.pacienteNome} · ${a.terapeutaNome} · ${a.status}`);
      }),
    );
    if (snap.empty) lista.replaceChildren(el('li', 'Nenhum atendimento hoje.'));
    status.textContent = snap.metadata.fromCache ? 'Sem conexão: mostrando dados salvos no aparelho.' : 'Atualizado.';
  }, () => { status.textContent = 'Não foi possível carregar a agenda. Tente de novo.'; });
}

onAuthStateChanged(auth, async (u) => {
  if (!u) return telaLogin();
  try {
    const perfil = await getDoc(doc(db, 'usuarios', u.uid));
    const p = perfil.data();
    if (!p || p.ativo !== true) {
      await signOut(auth);
      return telaLogin('Seu acesso não está liberado. Fale com a administração.');
    }
    telaAgenda(u.displayName ?? '', p.perfil === 'ADMIN' ? 'Administrador(a)' : 'Coordenador(a) Administrativo(a)');
  } catch {
    telaLogin('Sem conexão e sem dados salvos. Tente de novo quando houver rede.');
  }
});

document.title = AMBIENTE === 'dev' ? 'Jardim (dev)' : 'Jardim Terapêutico';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
