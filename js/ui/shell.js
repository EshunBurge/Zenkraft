import { html, icon, esc, raw } from '../core/html.js';
import { logoSVG } from './logo.js';
import { state } from '../core/store.js';
import { on } from '../core/actions.js';

export const NAV = [['home', 'Home', 'house', '/home'], ['learning', 'My Learning', 'book-open', '/learning'], ['create', 'Create', 'circle-plus', '/create'], ['library', 'Library', 'library', '/library'], ['progress', 'Progress', 'chart-no-axes-column', '/progress'], ['settings', 'Settings', 'settings', '/settings']];

export function layout(route, content, { banner = '' } = {}) {
  const u = state.user, collapsed = !!state.prefs?.sidebarCollapsed;
  const cur = route.name === 'plan' ? 'learning' : route.name;
  const link = ([n, label, ic, href]) => html`<a href="#${href}" ${cur === n ? raw('aria-current="page"') : ''} title="${label}">${icon(ic)}<span class="lbl">${label}</span></a>`;
  return html`<div class="app" data-collapsed="${collapsed}" data-session="false">
    <aside class="sidebar" aria-label="Main">
      <a class="brand" href="#/home" aria-label="Zenkraft home">${logoSVG(34)}<span class="lbl">Zenkraft</span></a>
      <nav class="nav" aria-label="Primary">${NAV.map(link)}</nav>
      <div class="side-foot">
        <button class="nav-item" data-action="toggle-sidebar" aria-label="${collapsed ? 'Expand' : 'Collapse'} sidebar" title="${collapsed ? 'Expand' : 'Collapse'} sidebar">${icon(collapsed ? 'panel-left-open' : 'panel-left-close')}<span class="lbl">Collapse</span></button>
        ${u ? html`<div class="side-user"><span class="avatar" aria-hidden="true">${esc((u.name || '?')[0].toUpperCase())}</span><span class="lbl">${u.guest ? 'Guest' : u.name}</span></div>` : ''}
      </div>
    </aside>
    <div class="main" id="main" tabindex="-1">
      <header class="topbar-m"><a class="brand" href="#/home" style="font-size:1.15rem">${logoSVG(28)}<span>Zenkraft</span></a><a class="btn quiet sm icon-only" href="#/settings" aria-label="Settings">${icon('settings')}</a></header>
      ${banner}${content}
    </div>
    <nav class="bottom-nav" aria-label="Primary mobile">${NAV.slice(0, 5).map(([n, label, ic, href]) => html`<a href="#${href}" ${cur === n ? raw('aria-current="page"') : ''}>${icon(ic)}<span>${label.replace('My Learning', 'Learning')}</span></a>`)}</nav>
  </div>`;
}

/* toasts */
export function toast(message, { action, onAction, ms = 5200 } = {}) {
  const host = document.getElementById('toasts'), el = document.createElement('div');
  el.className = 'toast'; el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { onAction?.(); el.remove(); };
  host.appendChild(el); setTimeout(() => el.remove(), ms);
}

/* dialogs */
function dlg(inner) {
  const d = document.createElement('dialog'); d.innerHTML = `<div class="dlg">${inner}</div>`; document.body.appendChild(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d;
}
export function confirmDialog({ title, body = '', confirm = 'Confirm', danger = false, cancel = 'Cancel' }) {
  return new Promise((res) => {
    const d = dlg(`<h3>${esc(title)}</h3><p class="muted">${esc(body)}</p><div class="dlg-actions"><button class="btn secondary" value="no">${esc(cancel)}</button><button class="btn" value="yes">${esc(confirm)}</button></div>`);
    d.addEventListener('click', (e) => { const v = e.target.closest('button')?.value; if (v) { d.close(); res(v === 'yes'); } });
    d.addEventListener('cancel', () => res(false));
  });
}
export function promptDialog({ title, label, value = '', confirm = 'Save', multiline = false, placeholder = '' }) {
  return new Promise((res) => {
    const f = multiline ? `<textarea class="input" id="pd" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="input" id="pd" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
    const d = dlg(`<h3>${esc(title)}</h3><div class="field"><label for="pd">${esc(label)}</label>${f}</div><div class="dlg-actions"><button class="btn secondary" value="no">Cancel</button><button class="btn" value="yes">${esc(confirm)}</button></div>`);
    const input = d.querySelector('#pd'); input.focus(); input.select?.();
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    d.addEventListener('click', (e) => { const v = e.target.closest('button')?.value; if (v) { d.close(); fin(v === 'yes' ? input.value : null); } });
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); d.close(); fin(input.value); } });
    d.addEventListener('cancel', () => fin(null));
  });
}
export function modal(inner, { wide = false } = {}) {
  const d = dlg(inner); if (wide) d.style.width = 'min(96vw, 760px)';
  d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
  return d;
}
export function openMenu(btn, items) {
  document.querySelectorAll('.menu-pop').forEach((m) => m.remove());
  const pop = document.createElement('div'); pop.className = 'menu-pop'; pop.setAttribute('role', 'menu');
  pop.innerHTML = items.map((it, i) => `<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? `<svg class="icon" aria-hidden="true"><use href="vendor/icons.svg#i-${it.icon}"/></svg>` : ''}${esc(it.label)}</button>`).join('');
  btn.parentElement.classList.add('menu'); btn.parentElement.appendChild(pop);
  pop.querySelector('button')?.focus();
  const close = () => { pop.remove(); document.removeEventListener('click', away, true); document.removeEventListener('keydown', key, true); };
  const away = (e) => { if (!pop.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { close(); btn.focus(); } };
  setTimeout(() => document.addEventListener('click', away, true));
  document.addEventListener('keydown', key, true);
  pop.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { close(); items[+b.dataset.i].run(); } });
}
on('toggle-sidebar', async () => { const { savePrefs } = await import('../services/settings.js'); await savePrefs({ sidebarCollapsed: !state.prefs.sidebarCollapsed }, state.prefs); document.querySelector('.app')?.setAttribute('data-collapsed', String(state.prefs.sidebarCollapsed)); const b = document.querySelector('[data-action="toggle-sidebar"]'); if (b) b.setAttribute('aria-label', state.prefs.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'); });
