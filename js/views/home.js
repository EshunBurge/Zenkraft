import { html, icon, esc, raw, when } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { state } from '../core/store.js';
import { greeting, fmtDate } from '../core/util.js';
import { mascotSVG } from '../ui/mascot.js';
import { listPlans, loadLearner } from '../services/plans.js';
import { listMaterials, kindIcon } from '../services/materials.js';
import * as Adaptive from '../adaptive/index.js';

export async function render(page) {
  page.dataset.title = 'Home';
  const name = state.user?.guest ? '' : (state.user?.name || '').split(' ')[0];
  page.innerHTML = String(html`<div class="page"><div class="hero"><div><h1>${greeting(name)}</h1><p class="lead">What would you like to understand today?</p></div><span class="mascot-slot">${mascotSVG('idle', 96)}</span></div>
    <form class="ask" data-submit="home-ask"><label class="sr-only" for="ask">What do you want to learn?</label><textarea id="ask" class="input" name="q" placeholder="For example: AP Calculus related rates, or the causes of the French Revolution" rows="2"></textarea>
      <div class="row"><span class="hint-text">Next you can add notes, links or videos.</span><button class="btn" type="submit">Start a plan ${icon('arrow-right')}</button></div></form>
    <div id="cont" class="section"></div><div id="revisit"></div><div id="recent"></div></div>`);
  page.querySelector('#ask').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) page.querySelector('form').requestSubmit(); });
  on('home-ask', (f) => { const q = new FormData(f).get('q').trim(); if (q) sessionStorage.setItem('zenkraft:draft', q); go('/create'); });

  const [plans, mats] = await Promise.all([listPlans().catch(() => []), listMaterials().catch(() => [])]);
  const active = plans.filter((p) => p.status !== 'archived');
  const models = await Promise.all(active.slice(0, 6).map(async (p) => ({ p, m: await loadLearner(p).catch(() => null) })));

  const last = active[0], cont = page.querySelector('#cont');
  if (last) {
    const m = models.find((x) => x.p.id === last.id)?.m, ctx = { plan: last };
    const next = m ? Adaptive.recommend(m, ctx).next : null, cid = last.lastConceptId || next, c = last.concepts.find((x) => x.id === cid);
    cont.innerHTML = String(html`<h2>Continue</h2><a class="card link plan-card" href="#/session/${last.id}${cid ? '/' + cid : ''}"><div class="row"><div class="grow"><h3>${last.title}</h3><p class="muted small">${c ? `Next: ${c.name}` : 'Ready when you are'}</p></div><span class="btn sage">${icon('play')} Resume</span></div></a>`);
  } else cont.remove();

  const rev = [];
  for (const { p, m } of models) { if (!m) continue; const r = Adaptive.recommend(m, { plan: p }); for (const id of [...r.revisit, ...r.review].slice(0, 3)) rev.push({ p, id, name: p.concepts.find((c) => c.id === id)?.name, kind: r.revisit.includes(id) ? 'revisit' : 'review' }); }
  const rv = page.querySelector('#revisit');
  if (rev.length) rv.innerHTML = String(html`<div class="section"><h2>Worth another look</h2><div class="grid">${rev.slice(0, 4).map((r) => html`<a class="card link flat" href="#/session/${r.p.id}/${r.id}"><h4>${r.name}</h4><p class="muted small">${r.p.title}</p><span class="chip ${r.kind === 'revisit' ? 'sand' : 'sage'}">${r.kind === 'revisit' ? 'Could use another pass' : 'Quick refresh'}</span></a>`)}</div></div>`);
  const rc = page.querySelector('#recent');
  if (mats.length) rc.innerHTML = String(html`<div class="section"><h2>Recent materials <a class="btn quiet sm" href="#/library">See all</a></h2><div class="grid">${mats.slice(0, 4).map((m) => html`<a class="card link flat" href="#/library"><div class="row">${icon(kindIcon(m.kind))}<h4 class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.name}</h4></div><p class="muted small">${m.stats?.words?.toLocaleString() || 0} words · ${fmtDate(m.addedAt)}</p></a>`)}</div></div>`);
  if (!last && !mats.length) page.querySelector('#cont')?.remove();
}
