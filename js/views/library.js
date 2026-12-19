import { html, icon, raw, esc } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { fmtDate, friendlyError } from '../core/util.js';
import { listMaterials, kindIcon, loadChunks, updateMaterial, deleteMaterial, retrieve, invalidateIndex } from '../services/materials.js';
import { listPlans } from '../services/plans.js';
import { confirmDialog, promptDialog, toast, modal, openMenu } from '../ui/shell.js';

export async function render(page) {
  page.dataset.title = 'Library';
  let mats = [], plans = [], subj = 'All', q = '', hits = null;
  const load = async () => { [mats, plans] = await Promise.all([listMaterials(), listPlans()]); draw(); };
  const subjects = () => ['All', ...new Set(mats.map((m) => m.subject).filter(Boolean)), ...(mats.some((m) => !m.subject) ? ['Unsorted'] : [])];
  const draw = () => {
    const shown = mats.filter((m) => subj === 'All' || (subj === 'Unsorted' ? !m.subject : m.subject === subj));
    page.innerHTML = String(html`<div class="page"><div class="page-head"><div><h1>Library</h1><p>Everything you have added. Reuse any of it in a new plan.</p></div><a class="btn" href="#/create">${icon('upload')} Add material</a></div>
      ${mats.length ? html`<form class="row" data-submit="lib-search" style="flex-wrap:nowrap;margin-bottom:1rem"><label class="sr-only" for="lq">Search your materials</label><input class="input" id="lq" name="q" value="${q}" placeholder="Search inside your materials" style="flex:1"><button class="btn secondary" type="submit">${icon('search')} Search</button>${hits ? html`<button class="btn quiet" type="button" data-action="lib-clear">Clear</button>` : ''}</form>` : ''}
      ${hits ? html`<section class="stack" aria-live="polite"><h2 style="font-size:1.15rem">${hits.length ? `${hits.length} passage${hits.length > 1 ? 's' : ''} found` : 'Nothing matched that'}</h2>${hits.map((h) => html`<div class="card flat"><div class="tiny muted">${h.mat.name} · ${h.chunk.label}</div><p style="margin-top:.3rem">${snippet(h.chunk.text, q)}</p></div>`)}</section>`
      : mats.length ? html`<div class="row" style="margin-bottom:1rem" role="group" aria-label="Subject">${subjects().map((s) => html`<button class="btn sm ${subj === s ? '' : 'secondary'}" data-action="lib-subj" data-s="${s}" aria-pressed="${subj === s}">${s}</button>`)}</div>
        <div class="mat-list">${shown.map((m) => html`<div class="mat">${icon(kindIcon(m.kind))}<div style="min-width:0"><b>${m.name}</b><div class="hint-text">${m.kind} · ${m.stats?.words?.toLocaleString() || 0} words · added ${fmtDate(m.addedAt)}${m.subject ? ` · ${m.subject}` : ''}${plans.some((p) => p.materialIds?.includes(m.id)) ? ` · used in ${plans.filter((p) => p.materialIds?.includes(m.id)).length} plan(s)` : ''}</div>${(m.warnings || []).slice(0, 2).map((w) => html`<div class="hint-text" style="color:var(--c-sand-ink)">${w}</div>`)}</div><div class="row" style="flex-wrap:nowrap"><button class="btn quiet sm" data-action="lib-view" data-id="${m.id}">Preview</button><button class="btn quiet sm icon-only" data-action="lib-menu" data-id="${m.id}" aria-label="More for ${m.name}" aria-haspopup="menu">${icon('ellipsis')}</button></div></div>`)}</div>`
      : html`<div class="empty"><p>Nothing here yet. Materials you add while creating a plan are kept here.</p><a class="btn" href="#/create">Add your first material</a></div>`}</div>`);
  };
  const snippet = (text, query) => { const t = query.toLowerCase().split(/\s+/).find((w) => w.length > 2 && text.toLowerCase().includes(w)); const i = t ? text.toLowerCase().indexOf(t) : 0; const s = text.slice(Math.max(0, i - 90), i + 260); const r = esc(s); return raw((i > 90 ? '…' : '') + (t ? r.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>') : r) + '…'); };
  on('lib-subj', (el) => { subj = el.dataset.s; draw(); });
  on('lib-clear', () => { hits = null; q = ''; draw(); });
  on('lib-search', async (f) => { q = new FormData(f).get('q').trim(); if (!q) { hits = null; draw(); return; } const found = await retrieve(mats.map((m) => m.id), q, 12); const byId = Object.fromEntries(mats.map((m) => [m.id, m])); hits = found.map((c) => ({ chunk: c, mat: byId[c.id.split(':')[0]] })).filter((h) => h.mat); draw(); });
  on('lib-view', async (el) => { const m = mats.find((x) => x.id === el.dataset.id); const chunks = await loadChunks(m.id); const shown = chunks.slice(0, 40); modal(`<h3>${esc(m.name)}</h3><p class="hint-text">This is the text Zenkraft read from it. ${chunks.length > 40 ? `Showing the first 40 of ${chunks.length} passages.` : ''}</p><div class="stack" style="max-height:55vh;overflow:auto">${shown.map((c) => `<div class="card flat"><div class="tiny muted">${esc(c.label)}</div><p style="white-space:pre-wrap">${esc(c.text)}</p></div>`).join('')}</div><div class="dlg-actions"><button class="btn" data-close>Close</button></div>`, { wide: true }); });
  on('lib-menu', (el) => {
    const id = el.dataset.id, m = mats.find((x) => x.id === id), act = async (fn, msg) => { try { await fn(); invalidateIndex(); if (msg) toast(msg); await load(); } catch (e) { toast(friendlyError(e).message); } };
    openMenu(el, [
      { label: 'Use in a new plan', icon: 'circle-plus', run: () => go('/create?use=' + id) },
      { label: 'Rename', icon: 'pencil', run: async () => { const t = await promptDialog({ title: 'Rename', label: 'Name', value: m.name }); if (t) act(() => updateMaterial(id, { name: t.trim() })); } },
      { label: 'Set subject', icon: 'folder', run: async () => { const t = await promptDialog({ title: 'Subject', label: 'Subject', value: m.subject || '', placeholder: 'AP Calculus' }); if (t !== null) act(() => updateMaterial(id, { subject: t.trim() })); } },
      { label: 'Delete…', icon: 'trash-2', danger: true, run: async () => { const used = plans.filter((p) => p.materialIds?.includes(id)).length; if (await confirmDialog({ title: `Delete “${m.name}”?`, body: used ? `${used} plan(s) were built from it. Those plans keep working, but their lessons can no longer be grounded in this file.` : 'This cannot be undone.', confirm: 'Delete', danger: true })) act(() => deleteMaterial(id), 'Deleted.'); } },
    ]);
  });
  page.innerHTML = '<div class="page"><div class="skeleton" style="height:120px"></div></div>';
  await load();
}
