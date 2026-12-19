// Per-user, path-addressed document storage. Same API over Firestore (signed-in cloud accounts) or IndexedDB (on-device accounts).
import { getUser, mode } from './auth.js';
import { idb } from './adapters/idb.js';
import { firestore } from './adapters/firestore.js';

const be = () => (mode() === 'firebase' ? firestore : idb);
const uid = () => { const u = getUser(); if (!u) throw Object.assign(new Error('Sign in to continue.'), { code: 'sign_in_required' }); return u.uid; };
export const db = {
  get: (path) => be().get(uid(), path),
  set: (path, data) => be().set(uid(), path, data),
  remove: (path) => be().remove(uid(), path),
  list: (path) => be().list(uid(), path),
  removeTree: (path) => be().removeTree(uid(), path),
};
export async function wipeUser() {
  for (const c of ['plans', 'materials']) for (const d of await db.list(c)) await db.removeTree(`${c}/${d.id}`);
  await db.remove('settings/prefs').catch(() => {});
}
