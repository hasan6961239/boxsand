// IndexedDB wrapper. Media blobs live in their own store so listing the
// library never pulls megabytes of audio into memory.
const NAME = 'dandana';
const VERSION = 1;
let dbp = null;

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('media')) d.createObjectStore('media', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('art')) d.createObjectStore('art', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('playlists')) d.createObjectStore('playlists', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('history')) {
        const s = d.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
        s.createIndex('at', 'at');
      }
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'k' });
    };
    r.onsuccess = () => {
      const d = r.result;
      d.onversionchange = () => { d.close(); dbp = null; };
      // iOS can drop the connection while the app is in the background
      d.onclose = () => { dbp = null; };
      resolve(d);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('قاعدة البيانات مقفولة من نافذة أخرى'));
  });
}

export function db() {
  if (!dbp) {
    const p = open();
    dbp = p;
    p.catch(() => { if (dbp === p) dbp = null; }); // a failed open must not stick: the next call tries again
  }
  return dbp;
}

/**
 * Run fn(database). When iOS has closed the connection behind our back
 * ("Connection to Indexed Database server lost"), open it again and retry once.
 */
async function withDB(fn) {
  const first = db();
  try { return await fn(await first); } catch (e) {
    const lost = e && (e.name === 'InvalidStateError' || e.name === 'UnknownError' || /connection|closing/i.test(e.message || ''));
    if (!lost) throw e;
    if (dbp === first) { first.then((d) => d.close()).catch(() => {}); dbp = null; }
    return fn(await db());
  }
}

// Told about every change, so the iPhone app can keep its copy on disk current.
let onWrite = null;
export const setWriteListener = (fn) => { onWrite = fn; };
export const wrote = (store, key) => { if (onWrite) onWrite(store, key); };

const p = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); });

export const get = (store, key) => withDB((d) => p(d.transaction(store).objectStore(store).get(key)));
export const all = (store) => withDB((d) => p(d.transaction(store).objectStore(store).getAll()));

async function write(stores, fn) {
  await withDB((d) => {
    const tx = d.transaction(stores, 'readwrite');
    fn(tx);
    return done(tx);
  });
}
export async function put(store, value) {
  await write(store, (tx) => tx.objectStore(store).put(value));
  wrote(store, store === 'kv' ? value.k : value.id);
}
export async function putMany(store, values) {
  await write(store, (tx) => { const s = tx.objectStore(store); for (const v of values) s.put(v); });
  wrote(store);
}
export async function del(store, key) {
  await write(store, (tx) => tx.objectStore(store).delete(key));
  wrote(store, key);
}
export async function clear(store) {
  await write(store, (tx) => tx.objectStore(store).clear());
  wrote(store);
}
/** Write several stores atomically: ops = [[store, value], ...] */
export async function putAtomic(ops) {
  const stores = [...new Set(ops.map((o) => o[0]))];
  await write(stores, (tx) => { for (const [s, v] of ops) tx.objectStore(s).put(v); });
  stores.forEach((s) => wrote(s));
}
/** Delete keys from several stores in one go: ops = [[store, key], ...] */
export async function deleteAtomic(ops) {
  const stores = [...new Set(ops.map((o) => o[0]))];
  if (!stores.length) return;
  await write(stores, (tx) => { for (const [s, k] of ops) tx.objectStore(s).delete(k); });
  stores.forEach((s) => wrote(s));
}
export const historySince = (ts) => withDB((d) => {
  const idx = d.transaction('history').objectStore('history').index('at');
  return p(idx.getAll(IDBKeyRange.lowerBound(ts)));
});

const kvCache = new Map();
export async function kvGet(k, def = null) {
  if (kvCache.has(k)) return kvCache.get(k);
  const r = await get('kv', k);
  const v = r ? r.v : def;
  kvCache.set(k, v);
  return v;
}
export async function kvSet(k, v) {
  kvCache.set(k, v);
  return put('kv', { k, v });
}
