import { html, icon, raw, esc } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { fmtDate } from '../core/util.js';
import { cairnSVG } from '../ui/cairn.js';
import { listPlans, loadLearner, renamePlan, archivePlan, duplicatePlan, deletePlan } from '../services/plans.js';
import { confirmDialog, promptDialog, toast, openMenu } from '../ui/shell.js';
import * as Adaptive from '../adaptive/index.js';
import { friendlyError } from '../core/util.js';

export async function render(page) {
  page.dataset.title = 'My Learning';
  let tab = 'active', plans = [], sums = {};
  const load = async () => { plans = await listPlans(); sums = {}; await Promise.all(plans.map(async (p) => { const m = await loadLearner(p).catch(() => null); if (m) sums[p.id] = Adaptive.summary(m, { plan: p }); })); draw(); };
  const draw = () => {
    const list = plans.filter((p) => (tab === 'active') === (p.status !== 'archived'));
    page.innerHTML = String(html`<div class="page"><div class="page-head"><div><h1>My Learning</h1><p>Everything you are working on. Open one whenever you like.</p></div><a class="btn" href="#/create">${icon('circle-plus')} New plan</a></div>
      <div class="seg" role="group" aria-label="Show" style="margin-bottom:1.2rem"><button data-action="ml-tab" data-tab="active" aria-pressed="${tab === 'active'}">Active</button><button data-action="ml-tab" data-tab="archived" aria-pressed="${tab === 'archived'}">Archived</button></div>
      ${list.length ? html`<div class="grid">${list.map((p) => { const s = sums[p.id]; return html`<article class="card plan-card"><div class="row" style="align-items:flex-start"><div class="grow"><h3><a href="#/session/${p.id}${p.lastConceptId ? '/' + p.lastConceptId : ''}" style="color:inherit;text-decoration:none">${p.title}</a></h3><p class="muted small">${p.subject || ''}</p></div><div><button class="btn quiet sm icon-only" data-action="ml-menu" data-id="${p.id}" aria-label="More actions for ${p.title}" aria-haspopup="menu">${icon('ellipsis')}</button></div></div>
        <div class="meta"><span class="chip">${p.units.reduce((n, u) => n + u.lessons.length, 0)} lessons</span>${s ? html`<span class="chip sage">${s.understood} of ${s.total} ideas settled</span>` : ''}<span class="chip">Opened ${fmtDate(p.updatedAt)}</span></div>
        <div class="row"><a class="btn sage sm" href="#/session/${p.id}${p.lastConceptId ? '/' + p.lastConceptId : ''}">${icon('play')} ${s && s.exploring + s.understood > 0 ? 'Resume' : 'Start'}</a><a class="btn quiet sm" href="#/plan/${p.id}">Outline</a></div></article>`; })}</div>`
        : html`<div class="empty">${tab === 'active' ? html`<p>No plans yet. Start with something you are studying.</p><a class="btn" href="#/create">Create a plan</a>` : html`<p>Nothing archived.</p>`}</div>`}</div>`);
  };
  on('ml-tab', (el) => { tab = el.dataset.tab; draw(); });
  on('ml-menu', (el) => {
    const id = el.dataset.id, p = plans.find((x) => x.id === id), act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); await load(); } catch (e) { toast(friendlyError(e).message); } };
    openMenu(el, [
      { label: 'Open outline', icon: 'route', run: () => go('/plan/' + id) },
      { label: 'Add materials', icon: 'upload', run: () => go('/create/' + id) },
      { label: 'Rename', icon: 'pencil', run: async () => { const t = await promptDialog({ title: 'Rename plan', label: 'Name', value: p.title }); if (t) act(() => renamePlan(id, t)); } },
      { label: 'Duplicate (starts fresh)', icon: 'copy', run: () => act(() => duplicatePlan(id), 'Duplicated.') },
      { label: p.status === 'archived' ? 'Restore' : 'Archive', icon: p.status === 'archived' ? 'archive-restore' : 'archive', run: () => act(() => archivePlan(id, p.status !== 'archived'), p.status === 'archived' ? 'Restored.' : 'Archived. You can restore it any time.') },
      { label: 'Delete…', icon: 'trash-2', danger: true, run: async () => { if (await confirmDialog({ title: `Delete “${p.title}”?`, body: 'This removes the plan, its lessons, your progress and your tutor conversation. Your uploaded materials stay in the Library. This cannot be undone.', confirm: 'Delete plan', danger: true })) act(() => deletePlan(id), 'Plan deleted.'); } },
    ]);
  });
  page.innerHTML = '<div class="page"><div class="skeleton" style="height:120px"></div></div>';
  await load();
}
