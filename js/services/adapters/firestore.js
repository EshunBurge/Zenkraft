// Firestore adapter. Paths are stored under users/{uid}/..., which the security rules restrict to the signed-in owner.
import { firebaseHandles } from '../auth.js';

const segs = (uid, path) => ['users', uid, ...path.split('/')];
const ref = (uid, path) => { const { F, db } = firebaseHandles(); return F.doc(db, ...segs(uid, path)); };
const col = (uid, path) => { const { F, db } = firebaseHandles(); return F.collection(db, ...segs(uid, path)); };
const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));   // Firestore rejects undefined

export const firestore = {
  async get(uid, path) { const { F } = firebaseHandles(); const s = await F.getDoc(ref(uid, path)); return s.exists() ? s.data() : null; },
  async set(uid, path, data) { const { F } = firebaseHandles(); await F.setDoc(ref(uid, path), clean(data)); },
  async remove(uid, path) { const { F } = firebaseHandles(); await F.deleteDoc(ref(uid, path)); },
  async list(uid, path) { const { F } = firebaseHandles(); const s = await F.getDocs(col(uid, path)); return s.docs.map((d) => ({ id: d.id, ...d.data() })); },
  async removeTree(uid, path) {   // path is a document: delete it and its known subcollections
    const { F, db } = firebaseHandles();
    for (const sub of ['content', 'data', 'chunks']) {
      const s = await F.getDocs(F.collection(db, ...segs(uid, path), sub));
      for (let i = 0; i < s.docs.length; i += 400) { const b = F.writeBatch(db); s.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
    }
    await F.deleteDoc(ref(uid, path));
  },
};
