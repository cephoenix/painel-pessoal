// Service worker: deixa o app abrir offline e mostra notificações.
// Ao mudar qualquer arquivo do app, aumente o número da versão abaixo.
const CACHE = 'painel-pessoal-v13';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './db.js',
  './app.js',
  './theme.js',
  './manifest.webmanifest',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' busca direto do servidor, para não guardar uma cópia velha do cache HTTP.
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  // Rede primeiro para tudo (página, estilos e scripts), e o cache só quando estiver sem internet.
  // Assim a página nova nunca abre com o estilo velho depois de uma atualização.
  const isPage = req.mode === 'navigate';
  event.respondWith(
    (isPage ? fetch(req) : fetch(req, { cache: 'no-cache' }))
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(isPage ? './index.html' : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(isPage ? './index.html' : req, { ignoreSearch: true }))
  );
});

// Toque na notificação: abre o app no lembrete.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL(data.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        if (data.id) client.postMessage({ type: 'abrir-lembrete', id: data.id });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

// ---------- Verificação em segundo plano (Chrome/Edge com o app instalado) ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('painel-pessoal', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('reminders')) db.createObjectStore('reminders', { keyPath: 'id' }).createIndex('due', 'due');
      if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      if (!db.objectStoreNames.contains('shopping')) db.createObjectStore('shopping', { keyPath: 'id' });
    };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
    req.onerror = () => reject(req.error);
  });
}

async function notifyDue() {
  if (Notification.permission !== 'granted') return;
  const db = await openDB();
  const reminders = await new Promise((resolve, reject) => {
    const r = db.transaction('reminders').objectStore('reminders').getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const now = Date.now();
  const due = reminders.filter((r) => !r.done && typeof r.due === 'number' && r.due <= now && r.notifiedFor !== r.due && now - r.due < 12 * 3600 * 1000);
  for (const r of due) {
    await self.registration.showNotification(r.title, {
      body: r.notes || 'Lembrete',
      tag: `lembrete-${r.id}`,
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-96.png',
      data: { id: r.id, url: './#lembretes' },
      requireInteraction: true,
    });
    r.notifiedFor = r.due;
    await new Promise((resolve, reject) => {
      const t = db.transaction('reminders', 'readwrite');
      t.objectStore('reminders').put(r);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  }
  db.close();
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'verificar-lembretes') event.waitUntil(notifyDue());
});
