// Thin IndexedDB wrapper. Everything lives on the phone; nothing is sent anywhere.

const DB_NAME = 'gagyebu';
const DB_VERSION = 1;
export const STORES = ['tx', 'assets', 'groups', 'categories', 'tags', 'recurring', 'budgets', 'meta'];

let dbp = null;

export function openDb(idb = globalThis.indexedDB) {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (db.objectStoreNames.contains(s)) continue;
        const os = db.createObjectStore(s, { keyPath: s === 'meta' ? 'key' : 'id' });
        if (s === 'tx') os.createIndex('date', 'date');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

export function resetDbHandle() { dbp = null; }

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('저장이 취소됐어요'));
  });
}

export async function getAll(store) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putMany(store, items) {
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  const os = t.objectStore(store);
  for (const it of items) os.put(it);
  return done(t);
}

export async function put(store, item) { return putMany(store, [item]); }

export async function del(store, ids) {
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  const os = t.objectStore(store);
  for (const id of [].concat(ids)) os.delete(id);
  return done(t);
}

/** Replace the whole database in one transaction (used by restore and import). */
export async function replaceAll(data) {
  const db = await openDb();
  const t = db.transaction(STORES, 'readwrite');
  for (const s of STORES) {
    const os = t.objectStore(s);
    os.clear();
    for (const it of data[s] || []) os.put(it);
  }
  return done(t);
}

/** Ask the browser not to evict our data. Home-screen web apps usually get a yes. */
export async function requestPersist() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}

export async function storageEstimate() {
  try { return await navigator.storage?.estimate?.(); } catch { return null; }
}
