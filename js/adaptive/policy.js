// The decision layer. nextActivity() is a pure function of (model, ctx, session): it never mutates and never reads time or Math.random.
// The LLM writes content for whatever this chooses; it is never asked to "make it easier".
import { PARAMS } from './params.js';
import { hash, rng } from './rng.js';
import { conceptById, conceptOrder } from './model.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function struggling(cs) {
  return cs.streakWrong >= PARAMS.struggleWrongStreak || (cs.firstTries >= 3 && cs.p < PARAMS.struggleP);
}
export function difficultyCeiling(cs) { return cs.p < 0.3 ? 2 : cs.p < 0.5 ? 3 : cs.p < 0.75 ? 4 : 5; }

export function targetDifficulty(cs) {
  let d = cs.lastD || (cs.assist >= 2 ? 1 : cs.p >= 0.6 ? 3 : 2);
  if (cs.streakWrong >= PARAMS.struggleWrongStreak) d = d - 1;                       // quietly step down
  else if (cs.streakRight >= 2 && cs.lastHints === 0) d = d + 1;                      // raise gradually on success
  return clamp(d, 1, difficultyCeiling(cs));
}

export function activeMisconception(cs) {
  let best = null;
  for (const [id, n] of Object.entries(cs.misc)) if (n >= 2 && !cs.addressed[id] && (!best || n > best.n || (n === best.n && id < best.id))) best = { id, n };
  return best && best.id;
}

function weakPrereq(model, plan, c) {
  let best = null;
  for (const id of c.prerequisites || []) {
    const t = model.concepts[id];
    if (!t || t.deferred) continue;
    if ((t.suspect >= 0.5 || t.p < 0.4) && (cs0(model, c.id).detours[id] || 0) < PARAMS.maxDetoursPerPrereq) {
      const score = t.suspect + (1 - t.p);
      if (!best || score > best.score || (score === best.score && id < best.id)) best = { id, score };
    }
  }
  return best && best.id;
}
const cs0 = (model, id) => model.concepts[id];

function nextApproach(cs) {
  const unused = PARAMS.approaches.filter((a) => !cs.approaches.includes(a));
  const list = unused.length ? unused : PARAMS.approaches;
  // First re-explanation after a stepwise/formal first pass should be visual or analogy; rotate deterministically.
  return list[cs.approachIdx % list.length];
}

function isMasteredNow(cs) { return cs.stage === 'mastered'; }

export function recommend(model, ctx) {
  const plan = ctx.plan, order = conceptOrder(plan), out = { next: null, revisit: [], review: [] };
  for (const id of order) {
    const cs = model.concepts[id]; if (!cs) continue;
    const unresolved = Object.entries(cs.misc).some(([, n]) => n >= 2);
    if (cs.stage !== 'new' && (cs.needsReview || unresolved || (cs.stage === 'practice' && cs.firstTries >= 3 && cs.p < PARAMS.revisitP))) out.revisit.push(id);
    if (isMasteredNow(cs)) {
      const interval = PARAMS.reviewIntervals[Math.min(cs.reviewCount, PARAMS.reviewIntervals.length - 1)];
      if (model.tick - cs.masteredTick >= interval) out.review.push(id);
    }
  }
  const open = order.filter((id) => model.concepts[id] && !isMasteredNow(model.concepts[id]));
  const ready = (id) => (conceptById(plan, id)?.prerequisites || []).every((p) => !model.concepts[p] || model.concepts[p].p >= 0.4 || model.concepts[p].deferred);
  out.next = open.find((id) => !model.concepts[id].deferred && ready(id)) || open.find((id) => !model.concepts[id].deferred) || open[0] || null;
  return out;
}

function pickQuestion(model, ctx, cid, d, scaffold, activeMisc, r) {
  const cs = model.concepts[cid];
  const bank = (ctx.bank && ctx.bank(cid)) || [];
  const prefs = new Set(model.prefs?.formats || []);
  const cands = [];
  for (const q of bank) {
    const a = cs.answered[q.id];
    let s = 2 * Math.abs((q.difficulty || 2) - d);
    if (a) {
      const gap = model.tick - a.tick;
      if (gap < PARAMS.reviewCooldown) continue;
      s += 3;
    }
    if (q.format === cs.lastFormat) s += 1.2;
    if (prefs.has(q.format)) s -= 0.4;
    if (activeMisc && (q.probes || []).includes(activeMisc)) s -= 1.5;
    if (q.format === 'free' && cs.p < 0.4) s += 2;
    if (scaffold >= 2 && q.format === 'steps') s -= 0.8;
    if (scaffold < 2 && q.format === 'steps' && cs.p >= 0.7) s += 0.5;
    s += r() * 0.3;
    cands.push({ q, s });
  }
  cands.sort((a, b) => a.s - b.s || (a.q.id < b.q.id ? -1 : 1));
  const best = cands[0];
  if (best && Math.abs((best.q.difficulty || 2) - d) <= 1) return { type: 'question', conceptId: cid, source: 'bank', questionId: best.q.id, difficulty: best.q.difficulty, format: best.q.format, scaffold };
  const avoid = bank.map((q) => q.prompt).filter(Boolean).slice(-10);
  let fmts = PARAMS.formats.filter((f) => f !== cs.lastFormat && !(f === 'free' && cs.p < 0.4));
  if (scaffold >= 2) fmts = ['steps', 'mc'].filter((f) => f !== cs.lastFormat).concat(['mc']);
  const pref = fmts.filter((f) => prefs.has(f));
  const pool = pref.length ? pref : fmts;
  return { type: 'question', conceptId: cid, source: 'generate', difficulty: d, format: pool[Math.floor(r() * pool.length)], scaffold, targetMisconception: activeMisc || null, avoidPrompts: avoid };
}

export function nextActivity(model, ctx, session) {
  const plan = ctx.plan;
  const cid = session.conceptId || recommend(model, ctx).next;
  if (!cid) return { type: 'plan_complete' };
  const c = conceptById(plan, cid), cs = model.concepts[cid];
  if (!c || !cs) return { type: 'plan_complete' };
  const r = rng(hash(`${model.seed}|${model.tick}|${cid}`));
  const top = session.detourStack[session.detourStack.length - 1];
  const onDetour = !!top && top.conceptId === cid;

  if (onDetour) {
    const ready = cs.p >= PARAMS.detourReturnP && top.n >= PARAMS.detourMinQuestions;
    if (ready || top.n >= PARAMS.detourMaxQuestions) return { type: 'return', conceptId: top.returnTo, fromConceptId: cid };
  }
  if (cs.stage === 'new') return { type: 'teach', conceptId: cid, detour: onDetour, forConceptId: onDetour ? top.returnTo : null };
  if (cs.diag) {
    if (cs.diag.n >= PARAMS.diagnosticQuestions) return { type: 'diagnostic_result', conceptId: cid, passed: cs.diag.correct >= PARAMS.diagnosticQuestions };
    return pickQuestion(model, ctx, cid, 3 + cs.diag.n, 0, null, r);
  }
  if (cs.stage === 'mastered') return { type: 'concept_complete', conceptId: cid, recommend: recommend(model, ctx) };

  if (struggling(cs)) {
    const miscId = activeMisconception(cs);
    if (miscId) return { type: 'misconception', conceptId: cid, misconceptionId: miscId };
    const pre = !onDetour && weakPrereq(model, plan, c);
    if (pre) return { type: 'prerequisite', conceptId: pre, forConceptId: cid };
    if (cs.sinceExplain >= 2) return { type: 'explain', conceptId: cid, approach: nextApproach(cs) };
  }
  if (cs.stage === 'taught' && cs.assist >= 2 && !cs.guidedDone) return { type: 'guided', conceptId: cid };
  const d = targetDifficulty(cs);
  return pickQuestion(model, ctx, cid, d, cs.assist, activeMisconception(cs) || Object.keys(cs.misc).find((k) => cs.misc[k] > 0) || null, r);
}

// Applies the state changes that go with *starting* a decision (kept out of nextActivity so that stays pure).
export function commit(model, session, decision) {
  const cs = model.concepts[decision.conceptId];
  switch (decision.type) {
    case 'prerequisite': {
      const from = model.concepts[decision.forConceptId];
      from.detours[decision.conceptId] = (from.detours[decision.conceptId] || 0) + 1;
      session.detourStack.push({ conceptId: decision.conceptId, returnTo: decision.forConceptId, n: 0 });
      session.conceptId = decision.conceptId;
      break;
    }
    case 'return': {
      session.detourStack.pop(); session.conceptId = decision.conceptId;
      const back = model.concepts[decision.conceptId]; back.assist = Math.min(back.assist, 2); back.streakWrong = 0;   // resume the original objective with support that then fades
      break;
    }
    case 'explain': cs.approachIdx += 1; cs.approaches.push(decision.approach); cs.explainRequests += 1; cs.sinceExplain = 0; break;
    case 'misconception': cs.addressed[decision.misconceptionId] = model.tick; cs.sinceExplain = 0; break;
    case 'guided': cs.guidedDone = true; break;
    case 'teach': session.conceptId = decision.conceptId; break;
    case 'question': {
      session.lastQuestionId = decision.questionId || null;
      const top = session.detourStack[session.detourStack.length - 1];
      if (top && top.conceptId === decision.conceptId) top.n += 1;
      break;
    }
    case 'diagnostic_result': {
      cs.diag = null;
      if (decision.passed) { cs.p = Math.max(cs.p, 0.88); cs.independentCorrect = Math.max(cs.independentCorrect, 3); cs.stage = 'mastered'; cs.masteredTick = model.tick; model.earned[decision.conceptId] = true; }
      else { cs.claimedKnown = false; cs.assist = Math.max(cs.assist, 1); cs.stage = 'practice'; }
      break;
    }
    default:
  }
  if (!session.conceptId) session.conceptId = decision.conceptId;
  return decision;
}

// Student-initiated controls that need an algorithmic answer rather than a UI toggle.
export function onStudentRequest(model, ctx, session, request) {
  const cid = session.conceptId, cs = model.concepts[cid];
  if (!cs) return null;
  switch (request) {
    case 'explain_differently': { const a = nextApproach(cs); cs.approachIdx += 1; cs.approaches.push(a); cs.explainRequests += 1; cs.sinceExplain = 0; return { type: 'explain', conceptId: cid, approach: a }; }
    case 'show_example': return { type: 'example', conceptId: cid };
    case 'break_down': return { type: 'breakdown', conceptId: cid };
    case 'already_understand': { cs.claimedKnown = true; cs.diag = { n: 0, correct: 0 }; cs.assist = 0; if (cs.stage === 'new') cs.stage = 'taught'; return nextActivity(model, ctx, session); }
    case 'come_back_later': { cs.deferred = true; session.conceptId = null; const nx = recommend(model, ctx).next; session.conceptId = nx; return nx ? nextActivity(model, ctx, session) : { type: 'plan_complete' }; }
    default: return null;
  }
}
