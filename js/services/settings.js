import { db } from './db.js';
import { set } from '../core/store.js';

export const DEFAULTS = { fontSize: 100, reducedMotion: false, highContrast: false, mascot: true, focusDefault: false, sidebarCollapsed: false };
const LS = 'zenkraft:prefs';
export const localPrefs = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { return { ...DEFAULTS }; } };
export function applyPrefs(p) {
  const r = document.documentElement;
  r.style.setProperty('--font-scale', String(p.fontSize / 100));
  r.dataset.motion = p.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
  r.dataset.contrast = p.highContrast ? 'high' : 'normal';
  r.dataset.mascot = p.mascot ? 'on' : 'off';
}
export async function loadPrefs() { let p = localPrefs(); try { p = { ...p, ...((await db.get('settings/prefs')) || {}) }; } catch {} set({ prefs: p }); applyPrefs(p); return p; }
export async function savePrefs(patch, cur) {
  const p = { ...cur, ...patch }; set({ prefs: p }); applyPrefs(p);
  try { localStorage.setItem(LS, JSON.stringify(p)); } catch {}
  try { await db.set('settings/prefs', p); } catch {}
  return p;
}
