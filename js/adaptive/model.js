import { PARAMS } from './params.js';

export const MODEL_VERSION = 1;

export function newConcept(c) {
  const fam = c.familiarity || 'unknown';
  return {
    p: PARAMS.priors[fam] ?? PARAMS.priors.unknown, stage: 'new', assist: fam === 'needs_work' ? 2 : fam === 'likely_known' ? 0 : 1,
    attempts: 0, firstTries: 0, firstCorrect: 0, independentCorrect: 0, hints: 0, explainRequests: 0, conf: [], completed: 0,
    streakWrong: 0, streakRight: 0, lastD: 0, lastFormat: '', lastHints: 0, answered: {}, misc: {}, addressed: {}, probesSeen: {},
    approaches: [], approachIdx: 0, sinceExplain: 99, suspect: 0, detours: {}, deferred: false, claimedKnown: false, diag: null,
    guidedDone: false, masteredTick: -1, reviewCount: 0, needsReview: false, taughtTick: -1,
  };
}

export function createLearner(plan, { seed = 1, prefs = {} } = {}) {
  const m = { v: MODEL_VERSION, seed: seed >>> 0, tick: 0, concepts: {}, earned: {}, log: [], prefs: { formats: prefs.practiceFormats || prefs.formats || [] } };
  ensureConcepts(m, plan);
  return m;
}

export function ensureConcepts(model, plan) {
  for (const c of plan.concepts || []) if (!model.concepts[c.id]) model.concepts[c.id] = newConcept(c);
  return model;
}

export function serialize(model) { return JSON.stringify(model); }

export function restore(json, plan) {
  const raw = typeof json === 'string' ? JSON.parse(json) : json;
  if (!raw || typeof raw !== 'object') throw new Error('Invalid learner model');
  const m = { v: MODEL_VERSION, seed: raw.seed >>> 0, tick: raw.tick | 0, concepts: {}, earned: { ...(raw.earned || {}) }, log: (raw.log || []).slice(-PARAMS.logLimit), prefs: raw.prefs || { formats: [] } };
  for (const [id, cs] of Object.entries(raw.concepts || {})) m.concepts[id] = { ...newConcept({}), ...cs };
  if (plan) ensureConcepts(m, plan);
  return m;
}

export function createSession() { return { conceptId: null, detourStack: [], lastQuestionId: null }; }

// Plan helpers
export function conceptOrder(plan) {
  const out = [];
  for (const u of plan.units || []) for (const l of u.lessons || []) for (const id of l.conceptIds || []) if (!out.includes(id)) out.push(id);
  for (const c of plan.concepts || []) if (!out.includes(c.id)) out.push(c.id);
  return out;
}
export const conceptById = (plan, id) => (plan.concepts || []).find((c) => c.id === id);
