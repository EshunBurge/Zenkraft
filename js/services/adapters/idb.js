// IndexedDB adapter: path-addressed JSON documents, namespaced per user. Used for on-device mode and as the offline cache of nothing else.
const DB = 'zenkraft', STORE = 'docs';
let dbp = null;
function open() {
  return (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out && typeof out === 'object' && 'result' in out && 'readyState' in out ? out.result : out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
const key = (uid, path) => `${uid}/${path}`;

export const idb = {
  async get(uid, path) { return (await tx('readonly', (s) => s.get(key(uid, path)))) ?? null; },
  async set(uid, path, data) { await tx('readwrite', (s) => s.put(data, key(uid, path))); },
  async remove(uid, path) { await tx('readwrite', (s) => s.delete(key(uid, path))); },
  async list(uid, path) { // direct children documents of a collection path
    const prefix = key(uid, path) + '/';
    const db = await open();
    return new Promise((res, rej) => {
      const out = [], t = db.transaction(STORE, 'readonly'), c = t.objectStore(STORE).openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); const rest = cur.key.slice(prefix.length); if (!rest.includes('/')) out.push({ id: rest, ...cur.value }); cur.continue(); };
      c.onerror = () => rej(c.error);
    });
  },
  async removeTree(uid, path) {
    const prefix = key(uid, path);
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(IDBKeyRange.bound(prefix, prefix + '\uffff')); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  },
};
export async function moveUserData(from, to) {
  const db = await open();
  const entries = await new Promise((res, rej) => { const out = [], t = db.transaction(STORE, 'readonly'), c = t.objectStore(STORE).openCursor(IDBKeyRange.bound(from + '/', from + '/\uffff')); c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); out.push([cur.key, cur.value]); cur.continue(); }; c.onerror = () => rej(c.error); });
  await new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'), s = t.objectStore(STORE); for (const [k, v] of entries) { s.put(v, to + k.slice(from.length)); s.delete(k); } t.oncomplete = res; t.onerror = () => rej(t.error); });
}
