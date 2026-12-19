// Presentation-neutral progress for the balancing-stones view. Earned stones only ever accumulate.
import { conceptById, conceptOrder } from './model.js';
import { recommend } from './policy.js';
import { PARAMS } from './params.js';

export function stoneStates(model, ctx) {
  const plan = ctx.plan, rec = recommend(model, ctx);
  return conceptOrder(plan).map((id) => {
    const cs = model.concepts[id], c = conceptById(plan, id);
    let state = 'new';
    if (cs) {
      if (cs.stage === 'mastered') state = 'understood';
      else if (rec.revisit.includes(id)) state = 'revisit';
      else if (cs.stage !== 'new') state = 'exploring';
    }
    if (state === 'new' && rec.next === id) state = 'next';
    return { id, name: c?.name || id, state, earned: !!model.earned[id], review: rec.review.includes(id) };
  });
}

export function summary(model, ctx) {
  const stones = stoneStates(model, ctx), n = (s) => stones.filter((x) => x.state === s).length;
  return { total: stones.length, understood: n('understood'), exploring: n('exploring'), revisit: n('revisit'), next: stones.find((s) => s.state === 'next')?.id || null, earnedCount: Object.keys(model.earned).length, stones };
}

// Descriptive, never numeric. Names what the student can do and what is still worth another look.
export function describeConcept(model, ctx, id) {
  const cs = model.concepts[id], c = conceptById(ctx.plan, id);
  if (!cs || !c) return { headline: '', detail: '' };
  const miscs = Object.entries(cs.misc).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]).map(([mid]) => (c.misconceptions || []).find((m) => m.id === mid)?.summary).filter(Boolean);
  if (cs.stage === 'new') return { headline: 'Not started yet', detail: 'Open this whenever you like; it starts with a short explanation.' };
  if (cs.stage === 'mastered') return { headline: 'You have this one', detail: cs.needsReview ? 'A quick revisit would keep it fresh.' : 'You worked through it without support.' };
  if (miscs.length) return { headline: 'Making progress', detail: `Worth another look: ${miscs[0].charAt(0).toLowerCase()}${miscs[0].slice(1)}` };
  if (cs.p >= 0.6) return { headline: 'Getting steady', detail: 'More practice on harder problems will settle it.' };
  return { headline: 'Still exploring', detail: 'A couple more examples will help this click.' };
}
export const _params = PARAMS;
