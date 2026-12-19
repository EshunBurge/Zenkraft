import { html, icon, raw, esc } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { friendlyError } from '../core/util.js';
import { getPlan, savePlan, moveLesson, moveUnit, removeLesson, removeUnit, renameLesson, regenerateLesson, lessonConcepts, renamePlan } from '../services/plans.js';
import { hasContent, prefetch } from '../services/content.js';
import { getMaterial } from '../services/materials.js';
import { confirmDialog, promptDialog, toast, openMenu } from '../ui/shell.js';

export async function render(page, { planId }) {
  let plan = await getPlan(planId);
  if (!plan) { page.innerHTML = '<div class="page"><div class="empty"><p>That plan could not be found.</p><a class="btn" href="#/learning">Back to My Learning</a></div></div>'; return; }
  page.dataset.title = plan.title;
  let ready = new Set(), mats = [], busy = null;
  const refresh = async () => { plan = await getPlan(planId); ready = new Set(); for (const c of plan.concepts) if (await hasContent(planId, c.id)) ready.add(c.id); mats = (await Promise.all((plan.materialIds || []).map(getMaterial))).filter(Boolean); draw(); };
  const draw = () => {
    const first = plan.units[0]?.lessons[0], firstC = first?.conceptIds[0];
    page.innerHTML = String(html`<div class="page narrow"><div class="page-head"><div><p class="tiny muted" style="margin:0">Your plan — review and adjust anything before you begin</p><h1 style="margin-top:.2rem">${plan.title}</h1><p>${plan.summary}</p></div>
      <div class="row"><button class="btn quiet sm" data-action="pl-rename">${icon('pencil')} Rename</button><a class="btn secondary sm" href="#/create/${plan.id}">${icon('plus')} Add materials</a><a class="btn" href="#/session/${plan.id}${firstC ? '/' + firstC : ''}">${icon('play')} Start learning</a></div></div>
      ${plan.warnings?.length || plan.coverageNotes ? html`<div class="notice warn" style="margin-bottom:1.2rem">${icon('info')}<div>${plan.coverageNotes ? html`<p>${plan.coverageNotes}</p>` : ''}${(plan.warnings || []).map((w) => html`<p>${w}</p>`)}</div></div>` : ''}
      ${mats.length ? html`<p class="small muted" style="margin-bottom:1.5rem">Built from: ${mats.map((m) => m.name).join(', ')}</p>` : html`<p class="small muted" style="margin-bottom:1.5rem">Built from general knowledge of the subject, since no materials were added.</p>`}
      ${plan.units.map((u, ui) => html`<section class="unit" aria-labelledby="u-${u.id}"><header><div><h2 id="u-${u.id}" style="font-size:1.25rem">${u.title}</h2><p class="small muted">${u.summary}</p></div><div class="row" style="gap:.1rem;flex-wrap:nowrap"><button class="btn quiet sm icon-only" data-action="pl-uup" data-u="${u.id}" aria-label="Move unit up" ${ui === 0 ? raw('disabled') : ''}>${icon('arrow-up')}</button><button class="btn quiet sm icon-only" data-action="pl-udown" data-u="${u.id}" aria-label="Move unit down" ${ui === plan.units.length - 1 ? raw('disabled') : ''}>${icon('arrow-down')}</button><button class="btn quiet sm icon-only" data-action="pl-udel" data-u="${u.id}" aria-label="Remove unit ${u.title}">${icon('trash-2')}</button></div></header>
        ${u.lessons.map((l, li) => html`<div class="lesson"><div><h4>${l.title}</h4><p class="small muted" style="margin:0">${l.objective}</p><div class="row" style="gap:.4rem;margin-top:.4rem">${lessonConcepts(plan, l).map((c) => html`<span class="chip ${ready.has(c.id) ? 'sage' : ''}" title="${c.description}">${c.name}${(c.sourceRefs || []).length ? html` · ${icon('book-marked')}` : ''}</span>`)}</div></div>
          <div class="acts"><button class="btn quiet sm icon-only" data-action="pl-lup" data-u="${u.id}" data-l="${l.id}" aria-label="Move lesson up" ${li === 0 ? raw('disabled') : ''}>${icon('arrow-up')}</button><button class="btn quiet sm icon-only" data-action="pl-ldown" data-u="${u.id}" data-l="${l.id}" aria-label="Move lesson down" ${li === u.lessons.length - 1 ? raw('disabled') : ''}>${icon('arrow-down')}</button><button class="btn quiet sm icon-only" data-action="pl-lmenu" data-u="${u.id}" data-l="${l.id}" aria-label="More for ${l.title}" aria-haspopup="menu">${icon('ellipsis')}</button></div></div>`)}</section>`)}
      <div class="card soft stack" style="margin-top:1rem"><h3 style="font-size:1.05rem">Lessons are written when you open them</h3><p class="small muted">Each lesson is generated from your materials the first time you open it, usually in under a minute. You can prepare them all now so nothing waits later.</p>
        <div class="row"><button class="btn secondary sm" data-action="pl-prep" ${busy ? raw('disabled') : ''}>${busy ? busy : `Prepare all lessons (${plan.concepts.length - ready.size} left)`}</button>${ready.size === plan.concepts.length ? html`<span class="chip sage">All prepared</span>` : ''}</div></div></div>`);
  };
  const edit = (fn) => async (el) => { try { plan = await fn(el); await refresh(); } catch (e) { toast(friendlyError(e).message); } };
  on('pl-uup', edit((el) => moveUnit(planId, el.dataset.u, -1))); on('pl-udown', edit((el) => moveUnit(planId, el.dataset.u, 1)));
  on('pl-lup', edit((el) => moveLesson(planId, el.dataset.u, el.dataset.l, -1))); on('pl-ldown', edit((el) => moveLesson(planId, el.dataset.u, el.dataset.l, 1)));
  on('pl-udel', async (el) => { const u = plan.units.find((x) => x.id === el.dataset.u); if (await confirmDialog({ title: `Remove “${u.title}”?`, body: 'The lessons in this unit are removed from the plan. You can add material again later to bring topics back.', confirm: 'Remove unit', danger: true })) { await removeUnit(planId, u.id); await refresh(); } });
  on('pl-rename', async () => { const t = await promptDialog({ title: 'Rename plan', label: 'Name', value: plan.title }); if (t) { await renamePlan(planId, t); await refresh(); } });
  on('pl-lmenu', (el) => {
    const u = el.dataset.u, l = el.dataset.l, lesson = plan.units.find((x) => x.id === u).lessons.find((x) => x.id === l);
    openMenu(el, [
      { label: 'Rename lesson', icon: 'pencil', run: async () => { const t = await promptDialog({ title: 'Rename lesson', label: 'Title', value: lesson.title }); if (t) { await renameLesson(planId, u, l, t); await refresh(); } } },
      { label: 'Regenerate content…', icon: 'refresh-cw', run: async () => { const note = await promptDialog({ title: 'Regenerate this lesson', label: 'Anything to change? (optional)', multiline: true, placeholder: 'More worked examples, simpler language, focus on…', confirm: 'Regenerate' }); if (note !== null) { await regenerateLesson(planId, l, note); toast('This lesson will be rewritten next time you open it.'); await refresh(); } } },
      { label: 'Remove lesson', icon: 'trash-2', danger: true, run: async () => { if (await confirmDialog({ title: `Remove “${lesson.title}”?`, body: 'It disappears from this plan.', confirm: 'Remove', danger: true })) { await removeLesson(planId, u, l); await refresh(); } } },
    ]);
  });
  on('pl-prep', async () => {
    const todo = plan.concepts.map((c) => c.id).filter((id) => !ready.has(id)); if (!todo.length) return; let done = 0, failed = 0;
    busy = `Preparing… 0 of ${todo.length}`; draw();
    await prefetch(plan, todo, { onDone: (id, err) => { if (err) failed++; else ready.add(id); done++; busy = `Preparing… ${done} of ${todo.length}`; const b = page.querySelector('[data-action="pl-prep"]'); if (b) b.textContent = busy; } });
    busy = null; await refresh(); if (failed) toast(`${failed} lesson${failed > 1 ? 's' : ''} could not be prepared. They will be tried again when you open them.`);
  });
  await refresh();
}
