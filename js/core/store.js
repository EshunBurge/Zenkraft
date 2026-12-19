// Small observable state container.
const subs = new Set();
export const state = { user: null, prefs: null, health: null, online: navigator.onLine, route: { name: 'home', params: {} }, sidebarCollapsed: false };
export function set(patch) { Object.assign(state, patch); subs.forEach((f) => { try { f(state, patch); } catch (e) { console.error(e); } }); }
export function subscribe(f) { subs.add(f); return () => subs.delete(f); }
