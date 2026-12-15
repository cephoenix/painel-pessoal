// Armazenamento local no IndexedDB. Nada sai do aparelho.
const DB = (() => {
  const NAME = 'painel-pessoal';
  const VERSION = 2;
  let dbPromise;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('reminders')) {
          const s = db.createObjectStore('reminders', { keyPath: 'id' });
          s.createIndex('due', 'due');
        }
        if (!db.objectStoreNames.contains('notes')) {
          const s = db.createObjectStore('notes', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('shopping')) {
          db.createObjectStore('shopping', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Se outra aba ou o service worker precisar atualizar o banco, libera.
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const reqP = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  return {
    all: (store) => tx(store, 'readonly', (s) => reqP(s.getAll())),
    get: (store, id) => tx(store, 'readonly', (s) => reqP(s.get(id))),
    put: (store, value) => tx(store, 'readwrite', (s) => { s.put(value); return value; }),
    remove: (store, id) => tx(store, 'readwrite', (s) => { s.delete(id); }),
    clear: (store) => tx(store, 'readwrite', (s) => { s.clear(); }),
  };
})();

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
