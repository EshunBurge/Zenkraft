import { html, icon, raw } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { cairnSVG } from '../ui/cairn.js';
import { listPlans, loadLearner } from '../services/plans.js';
import * as Adaptive from '../adaptive/index.js';

const WORDS = { understood: 'Settled', exploring: 'Exploring', revisit: 'Worth another look', next: 'Suggested next', new: 'Not started' };
export async function render(page, { planId }) {
  page.dataset.title = 'Progress';
  const plans = (await listPlans()).filter((p) => p.status !== 'archived');
  if (!plans.length) { page.innerHTML = String(html`<div class="page"><div class="page-head"><h1>Progress</h1></div><div class="empty"><p>Once you start learning, your stones appear here, one for each idea you settle.</p><a class="btn" href="#/create">Create a plan</a></div></div>`); return; }
  let cur = plans.find((p) => p.id === planId) || plans[0], detail = false;
  const draw = async () => {
    const model = await loadLearner(cur), ctx = { plan: cur }, sum = Adaptive.summary(model, ctx), byId = Object.fromEntries(sum.stones.map((s) => [s.id, s]));
    page.innerHTML = String(html`<div class="page"><div class="page-head"><div><h1>Progress</h1><p>${sum.understood ? `You have settled ${sum.understood} idea${sum.understood > 1 ? 's' : ''}${sum.exploring ? ` and are exploring ${sum.exploring} more` : ''}.` : sum.exploring ? `You are exploring ${sum.exploring} idea${sum.exploring > 1 ? 's' : ''}.` : 'Nothing started yet, and that is fine.'} Stones you earn stay.</p></div>
      <div class="field"><label class="sr-only" for="pp">Plan</label><select id="pp" class="input" data-change="pg-plan">${plans.map((p) => html`<option value="${p.id}" ${p.id === cur.id ? raw('selected') : ''}>${p.title}</option>`)}</select></div></div>
      <div class="cairn-row">${cur.units.map((u) => { const st = u.lessons.flatMap((l) => l.conceptIds).filter((v, i, a) => a.indexOf(v) === i).map((id) => byId[id]).filter(Boolean); return html`<div class="cairn-col">${cairnSVG(st, { label: `Stones for ${u.title}` })}<div class="name">${u.title}</div></div>`; })}</div>
      <div class="legend" style="margin:1.4rem 0"><span><i style="background:#293E50"></i>Settled</span><span><i style="background:#DCECF5"></i>Exploring</span><span><i style="background:#E8DCC4"></i>Worth another look</span><span><i style="background:none;border-style:dashed"></i>Next / not started</span></div>
      ${sum.next ? html`<div class="card soft row"><div class="grow"><b>Suggested next:</b> ${byId[sum.next].name}</div><a class="btn sage sm" href="#/session/${cur.id}/${sum.next}">${icon('play')} Open</a></div>` : ''}
      <div style="margin-top:1.2rem"><button class="btn quiet sm" data-action="pg-detail" aria-expanded="${detail}">${detail ? 'Hide' : 'Show'} detail for each idea</button></div>
      ${detail ? html`<div class="stack" style="margin-top:.6rem">${sum.stones.map((s) => { const d = Adaptive.describeConcept(model, ctx, s.id); return html`<div class="card flat row"><div class="grow"><b>${s.name}</b><div class="small muted">${d.headline}. ${d.detail}</div></div><span class="chip ${s.state === 'understood' ? 'sage' : s.state === 'revisit' ? 'sand' : ''}">${WORDS[s.state]}${s.review && s.state === 'understood' ? ' · quick refresh available' : ''}</span><a class="btn quiet sm" href="#/session/${cur.id}/${s.id}">Open</a></div>`; })}</div>` : ''}</div>`);
  };
  on('pg-plan', (el) => { cur = plans.find((p) => p.id === el.value); draw(); }); on('pg-detail', () => { detail = !detail; draw(); });
  await draw();
}
