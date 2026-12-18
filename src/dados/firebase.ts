// Única porta de entrada do Firebase no app.
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { firebaseConfig } from '../config';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Cache persistente: os dados lidos ficam no aparelho e aparecem mesmo sem rede.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
