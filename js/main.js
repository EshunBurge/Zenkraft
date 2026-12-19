import { install } from './core/actions.js';
import { start, setGuard, go } from './core/router.js';
import { set, state } from './core/store.js';
import { html, raw, icon } from './core/html.js';
import { initAuth, getUser } from './services/auth.js';
import { health } from './services/api.js';
import { loadPrefs, localPrefs, applyPrefs } from './services/settings.js';
import { layout, toast } from './ui/shell.js';
import { installDiagramInteractions } from './ui/diagram.js';
import { config } from './services/config.js';

const VIEWS = {
  home: () => import('./views/home.js'), learning: () => import('./views/learning.js'), create: () => import('./views/create.js'), library: () => import('./views/library.js'),
  progress: () => import('./views/progress.js'), settings: () => import('./views/settings.js'), auth: () => import('./views/auth.js'), plan: () => import('./views/plan.js'), session: () => import('./views/session.js'),
};
const root = document.getElementById('app');
let cleanup = null, token = 0;

install(document); installDiagramInteractions(document);
applyPrefs(localPrefs());
addEventListener('online', () => set({ online: true })); addEventListener('offline', () => { set({ online: false }); toast('You are offline. Your work is saved on this device.'); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

setGuard(async (r) => {
  const u = getUser();
  if (!u && r.name !== 'auth') { sessionStorage.setItem('zenkraft:after', r.path); return '/auth'; }
  if (u && r.name === 'auth') { const next = sessionStorage.getItem('zenkraft:after'); sessionStorage.removeItem('zenkraft:after'); return next && next !== '/auth' ? next : '/home'; }
  return null;
});

function banner() {
  const h = state.health;
  if (state.authFallback) return html`<div class="banner">${icon('info')}<span>Cloud sign-in could not start, so this session uses an account on this device.</span></div>`;
  if (h === 'unreachable') return html`<div class="banner">${icon('triangle-alert')}<span>${config.staticHost ? 'This site has no server attached, so building new plans is unavailable here.' : 'The Zenkraft server could not be reached.'} Existing plans keep working.</span>${config.staticHost ? html`<a href="docs/SETUP.md">How to connect one</a>` : ''}</div>`;
  if (h && h.ai && !h.ai.configured) return html`<div class="banner">${icon('info')}<span>The server is running but has no AI key yet, so new plans and lessons cannot be generated.</span></div>`;
  return '';
}

async function render(route) {
  const my = ++token;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  const mod = await VIEWS[route.name]().catch((e) => { console.error(e); return null; });
  if (my !== token) return;
  if (!mod) { root.innerHTML = '<div class="page"><p>This page could not be loaded. Check your connection and reload.</p></div>'; return; }
  if (route.name === 'auth') { root.innerHTML = ''; cleanup = (await mod.render(root, route.params)) || null; return; }
  if (route.name === 'session') { root.innerHTML = '<div class="app" data-session="true"><div class="main" id="main"></div></div>'; cleanup = (await mod.render(root.querySelector('#main'), route.params)) || null; return; }
  root.innerHTML = String(layout(route, html`<main class="page-host" id="page"></main>`, { banner: banner() }));
  const page = root.querySelector('#page');
  cleanup = (await mod.render(page, route.params)) || null;
  if (my === token) { document.title = (page.dataset.title ? page.dataset.title + ' · ' : '') + 'Zenkraft'; }
}

(async () => {
  await Promise.all([initAuth().catch((e) => console.error(e)), health().then((h) => set({ health: h })).catch(() => set({ health: 'unreachable' }))]);
  if (getUser()) await loadPrefs().catch(() => {});
  await start(render);
  const { onAuth } = await import('./services/auth.js');
  onAuth(async (u) => { if (u) await loadPrefs().catch(() => {}); else go('/auth'); });
})();
