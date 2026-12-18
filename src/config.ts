// Configuração pública do Firebase. Pode ficar no front-end: a segurança está nas Rules.
// O ambiente é escolhido no build (scripts/build.mjs define __AMBIENTE__).

declare const __AMBIENTE__: 'dev' | 'prod';

const DEV = {
  apiKey: 'AIzaSyBdE_jhpfUZWegm5kpudwVu3HlFKI6o5pE',
  authDomain: 'sistema-jardim-dev.firebaseapp.com',
  projectId: 'sistema-jardim-dev',
  storageBucket: 'sistema-jardim-dev.firebasestorage.app',
  messagingSenderId: '477098184328',
  appId: '1:477098184328:web:6af9b87b25a6c857b9193d',
};

// Preenchido quando o app web for registrado no projeto de produção.
const PROD = { ...DEV, apiKey: '', authDomain: 'sistema-jardim.firebaseapp.com', projectId: 'sistema-jardim', appId: '' };

export const AMBIENTE = __AMBIENTE__;
export const firebaseConfig = AMBIENTE === 'prod' ? PROD : DEV;

// Ponte Apps Script (web app da conta da clínica). Só age com login válido e usuário ativo.
const PONTE_DEV = 'https://script.google.com/macros/s/AKfycbzxsyl0i5RbwR7wEqNWlqrbsGOBBCrzKd7tT1-HQCOLFO7jKrTGasRgWw-An9hgS6vuyQ/exec';
export const PONTE_URL = AMBIENTE === 'prod' ? '' : PONTE_DEV;
