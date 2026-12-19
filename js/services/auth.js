// Authentication facade. Firebase Auth when configured; otherwise accounts that live on this device (salted PBKDF2, no server).
import { config } from './config.js';
import { set, state } from '../core/store.js';

const listeners = new Set();
let impl = null, user = null;
export const getUser = () => user;
export const mode = () => (impl === firebaseImpl ? 'firebase' : 'local');
export const onAuth = (f) => { listeners.add(f); return () => listeners.delete(f); };
function emit(u) { user = u; set({ user: u }); listeners.forEach((f) => f(u)); }
export async function currentToken() { return impl ? impl.token() : null; }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const friendly = (m) => Object.assign(new Error(m), { friendly: true });
function check(name, email, pw, needName) {
  if (needName && !name.trim()) throw friendly('What should we call you? A first name is fine.');
  if (!EMAIL.test(email)) throw friendly("That email doesn't look quite right.");
  if (pw.length < 8) throw friendly('Please choose a password with at least 8 characters.');
}

/* ---------------- on-device accounts ---------------- */
const ACC = 'zenkraft:accounts', SES = 'zenkraft:session';
const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
async function derive(pw, salt, iter) {
  if (!crypto?.subtle) throw friendly("This browser can't create secure accounts here. Try the guest option, or open Zenkraft over https.");
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, k, 256));
}
const localImpl = {
  async init() {
    const s = ls.get(SES, null);
    if (s) {
      if (String(s.uid).startsWith('guest-')) emit({ uid: s.uid, name: 'Guest', email: '', guest: true, mode: 'local' });
      else { const accs = ls.get(ACC, {}); const e = Object.keys(accs).find((k) => accs[k].uid === s.uid); if (e) emit({ uid: s.uid, name: accs[e].name, email: e, mode: 'local' }); }
    }
  },
  async signUp(name, email, pw) {
    email = email.trim().toLowerCase(); check(name, email, pw, true);
    const accs = ls.get(ACC, {});
    if (accs[email]) throw friendly("There's already an account with that email. Try signing in instead.");
    const salt = crypto.getRandomValues(new Uint8Array(16)), iter = 150000, hash = await derive(pw, salt, iter), uid = 'u-' + rid();
    accs[email] = { uid, name: name.trim(), salt: b64(salt), iter, hash };
    if (!ls.set(ACC, accs)) throw friendly("This browser won't let us save an account (private browsing?). Try the guest option.");
    if (user?.guest) await migrateGuest(user.uid, uid);
    ls.set(SES, { uid }); emit({ uid, name: name.trim(), email, mode: 'local' });
  },
  async signIn(email, pw) {
    email = email.trim().toLowerCase();
    const acc = ls.get(ACC, {})[email], wrong = friendly("That email and password don't match. Take your time and try again.");
    if (!acc) { await derive(pw || 'x', new Uint8Array(16), 1000); throw wrong; }
    if ((await derive(pw, unb64(acc.salt), acc.iter)) !== acc.hash) throw wrong;
    ls.set(SES, { uid: acc.uid }); emit({ uid: acc.uid, name: acc.name, email, mode: 'local' });
  },
  async guest() { const uid = 'guest-' + rid(); ls.set(SES, { uid }); emit({ uid, name: 'Guest', email: '', guest: true, mode: 'local' }); },
  async google() { throw friendly('Google sign-in needs the cloud version of Zenkraft (Firebase). See docs/SETUP.md.'); },
  async reset() { throw friendly("Accounts on this device can't be reset by email. If you've forgotten the password, you can start a new account."); },
  async signOut() { ls.del(SES); emit(null); },
  async remove() { const u = user; if (!u) return; const accs = ls.get(ACC, {}); if (u.email) delete accs[u.email]; ls.set(ACC, accs); ls.del(SES); emit(null); },
  // On-device accounts cannot be verified by a server. Only a server started in explicit development mode accepts them.
  async token() { return state.health?.auth?.mode === 'dev' && user ? 'dev:' + user.uid : null; },
};
async function migrateGuest(from, to) {
  const { moveUserData } = await import('./adapters/idb.js');
  await moveUserData(from, to);
}

/* ---------------- Firebase ---------------- */
let fb = null;
const FB_MSG = {
  'auth/email-already-in-use': "There's already an account with that email. Try signing in instead.", 'auth/invalid-credential': "That email and password don't match. Take your time and try again.",
  'auth/wrong-password': "That email and password don't match. Take your time and try again.", 'auth/user-not-found': "That email and password don't match. Take your time and try again.",
  'auth/weak-password': 'Please choose a password with at least 8 characters.', 'auth/invalid-email': "That email doesn't look quite right.",
  'auth/too-many-requests': "Lots of tries in a row. Let's pause a few minutes, then try again.", 'auth/network-request-failed': "We couldn't reach the internet. Check your connection and try again.",
  'auth/popup-closed-by-user': 'The Google window was closed. Try again whenever you like.', 'auth/requires-recent-login': 'For safety, please sign in again, then retry.',
  'auth/credential-already-in-use': 'That account already exists. Sign in with it instead.', 'auth/operation-not-allowed': 'This sign-in method is not turned on for this project yet.',
  'auth/unauthorized-domain': "This website's address is not on the Firebase authorised-domains list yet.",
};
const fbErr = (e) => friendly(FB_MSG[e?.code] || 'Something did not work. Please try again.');
const toUser = (u) => (u ? { uid: u.uid, name: u.displayName || (u.isAnonymous ? 'Guest' : (u.email || '').split('@')[0]), email: u.email || '', guest: u.isAnonymous, mode: 'firebase' } : null);
export const firebaseHandles = () => fb;
const firebaseImpl = {
  async init() {
    const F = await import('../../vendor/firebase.js');
    const app = F.initializeApp(config.firebase), auth = F.getAuth(app);
    await F.setPersistence(auth, F.browserLocalPersistence).catch(() => {});
    const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentSingleTabManager() }) });
    const storage = config.firebase.storageBucket ? F.getStorage(app) : null;
    fb = { F, app, auth, db, storage };
    await new Promise((res) => { let first = true; F.onAuthStateChanged(auth, (u) => { emit(toUser(u)); if (first) { first = false; res(); } }); });
  },
  async signUp(name, email, pw) {
    check(name, email.trim(), pw, true);
    const { F, auth } = fb, cu = auth.currentUser;
    try {
      const cred = cu?.isAnonymous ? await F.linkWithCredential(cu, F.EmailAuthProvider.credential(email.trim(), pw)) : await F.createUserWithEmailAndPassword(auth, email.trim(), pw);
      await F.updateProfile(cred.user, { displayName: name.trim() }); emit(toUser(auth.currentUser));
    } catch (e) { throw fbErr(e); }
  },
  async signIn(email, pw) { try { await fb.F.signInWithEmailAndPassword(fb.auth, email.trim(), pw); } catch (e) { throw fbErr(e); } },
  async guest() { try { await fb.F.signInAnonymously(fb.auth); } catch (e) { throw fbErr(e); } },
  async google() {
    try { const p = new fb.F.GoogleAuthProvider(), cu = fb.auth.currentUser; if (cu?.isAnonymous) await fb.F.linkWithPopup(cu, p); else await fb.F.signInWithPopup(fb.auth, p); emit(toUser(fb.auth.currentUser)); }
    catch (e) { throw fbErr(e); }
  },
  async reset(email) { if (!EMAIL.test(email.trim())) throw friendly('Enter your email above first.'); try { await fb.F.sendPasswordResetEmail(fb.auth, email.trim()); } catch (e) { throw fbErr(e); } },
  async signOut() { await fb.F.signOut(fb.auth); },
  async remove() {
    const u = fb.auth.currentUser; if (!u) return;
    try { const { wipeUser } = await import('./db.js'); await wipeUser(); await fb.F.deleteUser(u); emit(null); } catch (e) { throw fbErr(e); }
  },
  async token() { const u = fb?.auth.currentUser; return u ? u.getIdToken() : null; },
};

export async function initAuth() {
  impl = config.firebase ? firebaseImpl : localImpl;
  try { await impl.init(); }
  catch (e) { console.warn('Firebase unavailable, using on-device accounts', e); impl = localImpl; await impl.init(); set({ authFallback: true }); }
  return user;
}
export const signUp = (...a) => impl.signUp(...a);
export const signIn = (...a) => impl.signIn(...a);
export const continueAsGuest = () => impl.guest();
export const signInWithGoogle = () => impl.google();
export const resetPassword = (...a) => impl.reset(...a);
export const signOut = () => impl.signOut();
export const deleteAccount = () => impl.remove();
export const googleAvailable = () => impl === firebaseImpl;
