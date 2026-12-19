// Turns one student response into a learner-model update. Pure with respect to its inputs except that it mutates `model` in place.
import { PARAMS } from './params.js';
import { updateP } from './bkt.js';
import { conceptById } from './model.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * ev: { conceptId, questionId, format, difficulty, firstTryCorrect, eventuallyCorrect, attempts, hintsUsed,
 *       confidence (1 unsure .. 3 sure | null), misconceptionId | null, probes: [misconceptionIds the question tests], revealed }
 */
export function observe(model, plan, ev) {
  const cs = model.concepts[ev.conceptId];
  if (!cs) return model;
  model.tick += 1;
  const afterExplanation = cs.sinceExplain <= 1;
  const correct = !!ev.firstTryCorrect;
  const hints = ev.hintsUsed || 0;
  cs.p = updateP(cs.p, ev, afterExplanation);
  cs.attempts += Math.max(1, ev.attempts || 1);
  cs.firstTries += 1;
  cs.completed += 1;
  cs.hints += hints;
  if (ev.confidence) cs.conf = [...cs.conf.slice(-9), ev.confidence];
  cs.lastD = ev.difficulty || cs.lastD; cs.lastFormat = ev.format || cs.lastFormat; cs.lastHints = hints;
  cs.sinceExplain = Math.min(99, cs.sinceExplain + 1);
  if (ev.questionId) cs.answered[ev.questionId] = { correct, tick: model.tick };
  for (const id of ev.probes || []) cs.probesSeen[id] = (cs.probesSeen[id] || 0) + 1;

  if (correct) {
    cs.firstCorrect += 1; cs.streakWrong = 0;
    if (hints === 0) cs.streakRight += 1; else cs.streakRight = 0;
    if (hints === 0 && cs.assist === 0 && (ev.difficulty || 0) >= 3) cs.independentCorrect += 1;
    if (cs.streakRight >= PARAMS.fadeAfterSuccesses && cs.assist > 0) { cs.assist -= 1; cs.streakRight = 0; }   // fade support after success
    for (const id of ev.probes || []) if (cs.misc[id]) cs.misc[id] = Math.max(0, cs.misc[id] - 1);
  } else {
    cs.streakRight = 0; cs.streakWrong += 1;
    if (ev.misconceptionId) cs.misc[ev.misconceptionId] = (cs.misc[ev.misconceptionId] || 0) + (ev.confidence === 3 ? 2 : 1);  // sure-but-wrong is the clearest misconception signal
    if (cs.streakWrong >= PARAMS.struggleWrongStreak && cs.assist < 3) cs.assist += 1;
  }
  if (cs.stage === 'new' || cs.stage === 'taught') cs.stage = 'practice';

  if (cs.diag) { cs.diag.n += 1; if (correct && hints === 0) cs.diag.correct += 1; }

  propagatePrereqs(model, plan, cs, ev, correct);

  if (cs.stage === 'mastered' && cs.p < PARAMS.revisitP) { cs.stage = 'practice'; cs.needsReview = true; }   // earned stones are never removed; only the label changes
  if (cs.stage !== 'mastered' && isMastered(cs)) master(model, ev.conceptId, cs);
  model.log = [...model.log, { t: model.tick, c: ev.conceptId, q: ev.questionId || null, ok: correct, h: hints, m: ev.misconceptionId || null }].slice(-PARAMS.logLimit);
  return model;
}

export function isMastered(cs) {
  return cs.p >= PARAMS.masteryP && cs.independentCorrect >= PARAMS.masteryIndependent && cs.streakWrong === 0 && cs.firstTries >= PARAMS.masteryMinFirstTries;
}
export function master(model, id, cs) {
  cs.stage = 'mastered'; cs.masteredTick = model.tick; cs.needsReview = false; cs.deferred = false;
  model.earned[id] = true;
}

function propagatePrereqs(model, plan, cs, ev, correct) {
  const c = conceptById(plan, ev.conceptId);
  if (!c) return;
  const prereqs = (c.prerequisites || []).filter((id) => model.concepts[id]);
  if (!correct) {
    const m = (c.misconceptions || []).find((x) => x.id === ev.misconceptionId);
    if (m && m.prerequisiteConceptId && model.concepts[m.prerequisiteConceptId]) {
      const t = model.concepts[m.prerequisiteConceptId]; t.suspect = clamp(t.suspect + (ev.confidence === 3 ? 0.4 : 0.25), 0, 1);
    } else {
      for (const id of prereqs) { const t = model.concepts[id]; if (t.p < 0.6) t.suspect = clamp(t.suspect + 0.12, 0, 1); }
    }
  } else if ((ev.difficulty || 0) >= 3 && (ev.hintsUsed || 0) === 0) {
    for (const id of prereqs) { const t = model.concepts[id]; t.suspect = clamp(t.suspect - PARAMS.suspectDecay, 0, 1); t.p = clamp(t.p + (1 - t.p) * 0.03, 0.02, 0.98); }
  }
}

export function recordTaught(model, conceptId) {
  const cs = model.concepts[conceptId];
  if (cs && cs.stage === 'new') { cs.stage = 'taught'; cs.taughtTick = model.tick; cs.sinceExplain = 0; }
  return model;
}
export function recordExplanation(model, conceptId, approach) {
  const cs = model.concepts[conceptId];
  if (!cs) return model;
  cs.explainRequests += 1; cs.sinceExplain = 0;
  if (approach && !cs.approaches.includes(approach)) cs.approaches.push(approach);
  return model;
}
export function recordMisconceptionAddressed(model, conceptId, miscId) {
  const cs = model.concepts[conceptId];
  if (cs) cs.addressed[miscId] = model.tick; cs && (cs.sinceExplain = 0);
  return model;
}
// "I already understand this": start a short, unscaffolded check instead of taking the claim on faith or ignoring it.
export function claimKnown(model, conceptId) {
  const cs = model.concepts[conceptId];
  if (cs && cs.stage !== 'mastered') { cs.claimedKnown = true; cs.diag = { n: 0, correct: 0 }; cs.assist = 0; if (cs.stage === 'new') cs.stage = 'taught'; }
  return model;
}
// "Come back to this later": no evidence, no penalty.
export function defer(model, conceptId) {
  const cs = model.concepts[conceptId];
  if (cs) cs.deferred = true;
  return model;
}
export function undefer(model, conceptId) { const cs = model.concepts[conceptId]; if (cs) cs.deferred = false; return model; }
