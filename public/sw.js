// Service worker: guarda a "casca" do app para abrir sem rede.
// Os dados vêm do cache do Firestore (IndexedDB), não daqui.
const VERSAO = 'jardim-__VERSAO__';
const CASCA = ['./', 'index.html', 'app.js', 'estilo.css', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Arquivos do próprio app: rede primeiro, cache se estiver offline.
// 'no-cache' faz o navegador conferir com o servidor; sem isso, após publicar,
// o cache HTTP do Pages (10 min) podia entregar um app.js antigo.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => {
        const copia = r.clone();
        caches.open(VERSAO).then((c) => c.put(e.request, copia));
        return r;
      })
      // ignoreSearch: o index.html pede "app.js?v=…"; offline vale a cópia guardada sem o "?v".
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
