import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from '../../js/adaptive/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FORMATS = ['mc', 'numeric', 'math', 'fill', 'order'];

const plan = {
  concepts: [
    { id: 'A', name: 'Relating quantities', prerequisites: [], familiarity: 'unknown', misconceptions: [] },
    { id: 'B', name: 'Differentiating the relation', prerequisites: ['A'], familiarity: 'unknown', misconceptions: [{ id: 'm_B', summary: 'Forgets the chain rule on the changing variable', prerequisiteConceptId: 'A' }, { id: 'm_B2', summary: 'Mixes up the rates' }] },
    { id: 'C', name: 'Solving for the rate', prerequisites: ['B'], familiarity: 'unknown', misconceptions: [] },
  ],
  units: [{ id: 'u', lessons: [{ id: 'l1', conceptIds: ['A', 'B'] }, { id: 'l2', conceptIds: ['C'] }] }],
};
const bankFor = (cid) => Array.from({ length: 12 }, (_, i) => ({ id: `${cid}${i}`, format: FORMATS[i % FORMATS.length], difficulty: 1 + (i % 5), prompt: `${cid} question ${i}`, probes: [`m_${cid}`] }));
const banks = Object.fromEntries(plan.concepts.map((c) => [c.id, bankFor(c.id)]));
const ctx = { plan, bank: (id) => banks[id] };

// A simulated student answers whatever the engine asks, according to a behaviour function.
function run(student, { steps = 60, start = null, seed = 7, model = null, session = null } = {}) {
  model = model || A.createLearner(plan, { seed });
  session = session || A.createSession(); if (start) session.conceptId = start;
  const path = [];
  for (let i = 0; i < steps; i++) {
    const d = A.nextActivity(model, ctx, session);
    A.commit(model, session, d);
    path.push(d);
    if (d.type === 'plan_complete') break;
    if (d.type === 'teach') A.recordTaught(model, d.conceptId);
    else if (d.type === 'question') {
      const q = banks[d.conceptId].find((x) => x.id === d.questionId) || { id: `gen${model.tick}`, format: d.format, difficulty: d.difficulty, probes: [`m_${d.conceptId}`] };
      const r = student({ d, q, model, step: i });
      A.observe(model, plan, { conceptId: d.conceptId, questionId: q.id, format: q.format, difficulty: q.difficulty, probes: q.probes, attempts: 1, ...r });
    } else if (d.type === 'concept_complete') { if (path.filter((p) => p.type === 'concept_complete').length > 2) break; session.conceptId = d.recommend.next; }
    else if (d.type === 'explain') A.recordExplanation(model, d.conceptId, d.approach);
  }
  return { model, session, path };
}
const types = (p) => p.map((d) => d.type);
const strong = () => ({ firstTryCorrect: true, hintsUsed: 0, confidence: 3 });
const misconceptionB = ({ d }) => d.conceptId === 'B'
  ? { firstTryCorrect: false, hintsUsed: 1, confidence: 3, misconceptionId: 'm_B' }
  : { firstTryCorrect: true, hintsUsed: 0, confidence: 2 };
const unsureButCorrect = () => ({ firstTryCorrect: true, hintsUsed: 2, confidence: 1 });

test('strong learner and a learner with a recurring misconception follow different paths', () => {
  const a = run(strong, { start: 'B' });
  const b = run(misconceptionB, { start: 'B' });
  assert.notDeepEqual(types(a.path), types(b.path));
  assert.ok(a.model.concepts.B.stage === 'mastered' || types(a.path).includes('concept_complete'), 'strong learner completes B');
  assert.ok(!types(a.path).includes('misconception') && !types(a.path).includes('prerequisite'), 'strong learner is never re-routed');
  assert.ok(Math.max(...a.path.filter((d) => d.type === 'question').map((d) => d.difficulty)) >= 4, 'difficulty rises for the strong learner');
  assert.ok(types(b.path).includes('misconception'), 'targeted misconception explanation is chosen');
  assert.ok(types(b.path).includes('prerequisite'), 'continued struggle revisits the prerequisite');
  assert.ok(types(b.path).indexOf('misconception') < types(b.path).indexOf('prerequisite'), 'misconception is addressed before sending the learner backwards');
  assert.ok(b.model.concepts.B.stage !== 'mastered');
});

test('the prerequisite detour returns to the original objective', () => {
  let phase = 0;
  const student = ({ d }) => {
    if (d.conceptId === 'B' && phase < 6) { phase++; return { firstTryCorrect: false, hintsUsed: 0, confidence: 3, misconceptionId: 'm_B' }; }
    return { firstTryCorrect: true, hintsUsed: 0, confidence: 3 };
  };
  const { path, session } = run(student, { start: 'B', steps: 40 });
  const t = types(path), i = t.indexOf('prerequisite');
  assert.ok(i >= 0, 'detour happened');
  assert.equal(path[i].conceptId, 'A'); assert.equal(path[i].forConceptId, 'B');
  const j = t.indexOf('return'); assert.ok(j > i, 'learner returns');
  assert.equal(path[j].conceptId, 'B'); assert.equal(session.detourStack.length, 0);
  assert.ok(path.slice(i + 1, j).every((d) => d.conceptId === 'A'), 'only prerequisite work happens between leaving and returning');
});

test('struggle quietly lowers difficulty and raises support; success fades support and raises difficulty', () => {
  const m = A.createLearner(plan); const s = A.createSession(); s.conceptId = 'A';
  A.recordTaught(m, 'A');
  const ev = (ok, d, h = 0) => A.observe(m, plan, { conceptId: 'A', questionId: `x${m.tick}`, format: 'mc', difficulty: d, firstTryCorrect: ok, hintsUsed: h, attempts: 1, confidence: 2 });
  ev(false, 3); ev(false, 3);
  assert.ok(A.targetDifficulty(m.concepts.A) < 3, 'step down');
  const supportAfterStruggle = m.concepts.A.assist; assert.ok(supportAfterStruggle >= 2);
  for (let i = 0; i < 8; i++) ev(true, 2);
  assert.ok(m.concepts.A.assist < supportAfterStruggle, 'support fades');
  assert.ok(A.targetDifficulty(m.concepts.A) >= 3, 'difficulty rises again');
  const dec = A.nextActivity(m, ctx, s);
  assert.equal(dec.type, 'question');
  // nothing in any decision tells the UI that anything was lowered
  assert.ok(!JSON.stringify(dec).match(/easier|lower|simplif|reduce/i));
});

test('hints and low confidence weaken positive evidence', () => {
  const mk = (h, conf) => { const m = A.createLearner(plan); A.observe(m, plan, { conceptId: 'A', questionId: 'q', format: 'mc', difficulty: 2, firstTryCorrect: true, hintsUsed: h, confidence: conf, attempts: 1 }); return m.concepts.A.p; };
  assert.ok(mk(0, 3) > mk(2, 3)); assert.ok(mk(0, 3) > mk(0, 1)); assert.ok(mk(0, 3) > 0.35);
  const wrong = (conf) => { const m = A.createLearner(plan); A.observe(m, plan, { conceptId: 'A', questionId: 'q', format: 'numeric', difficulty: 2, firstTryCorrect: false, misconceptionId: 'z', confidence: conf, attempts: 1 }); return m.concepts.A.misc.z; };
  assert.ok(wrong(3) > wrong(1), 'sure-but-wrong counts as a stronger misconception signal');
});

test('no time signal: latency fields are ignored and the source never reads a clock or Math.random', () => {
  const base = { conceptId: 'A', questionId: 'q', format: 'mc', difficulty: 2, firstTryCorrect: true, hintsUsed: 0, confidence: 2, attempts: 1 };
  const m1 = A.createLearner(plan), m2 = A.createLearner(plan);
  A.observe(m1, plan, { ...base, timeMs: 1200 }); A.observe(m2, plan, { ...base, timeMs: 900000, durationSeconds: 4000 });
  assert.deepEqual(m1, m2);
  const dir = path.join(here, '../../js/adaptive');
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/Date\.|Math\.random|performance\.now|setTimeout|setInterval/.test(src), `${f} must not use clocks or randomness`);
  }
});

test('decisions are deterministic and nextActivity never mutates state', () => {
  const r1 = run(misconceptionB, { start: 'B', seed: 11 }), r2 = run(misconceptionB, { start: 'B', seed: 11 });
  assert.deepEqual(r1.path, r2.path); assert.deepEqual(r1.model, r2.model);
  const before = JSON.stringify(r1.model), sb = JSON.stringify(r1.session);
  const d1 = A.nextActivity(r1.model, ctx, r1.session), d2 = A.nextActivity(r1.model, ctx, r1.session);
  assert.deepEqual(d1, d2); assert.equal(JSON.stringify(r1.model), before); assert.equal(JSON.stringify(r1.session), sb);
  const r3 = run(misconceptionB, { start: 'B', seed: 12 });
  assert.ok(r3.path.length > 0);   // a different seed may vary item choice but never the learning logic
  assert.deepEqual(types(r3.path).filter((t) => t !== 'question'), types(r1.path).filter((t) => t !== 'question'));
});

test('learner model persists: stop, serialize, restore, continue gives the same path as never stopping', () => {
  const full = run(misconceptionB, { start: 'B', steps: 30, seed: 5 });
  const first = run(misconceptionB, { start: 'B', steps: 12, seed: 5 });
  const model2 = A.restore(A.serialize(first.model), plan);
  const session2 = JSON.parse(JSON.stringify(first.session));
  const rest = run(misconceptionB, { steps: 18, seed: 5, model: model2, session: session2 });
  assert.deepEqual([...first.path, ...rest.path].map((d) => d.type), full.path.map((d) => d.type));
  assert.deepEqual(model2.concepts, full.model.concepts);
  assert.throws(() => A.restore('null'));
});

test('earned stones are monotonic: later struggle changes the label, never removes progress', () => {
  const { model } = run(strong, { start: 'A', steps: 30 });
  assert.ok(model.earned.A, 'A earned');
  const earnedBefore = { ...model.earned };
  for (let i = 0; i < 12; i++) A.observe(model, plan, { conceptId: 'A', questionId: `late${i}`, format: 'numeric', difficulty: 3, firstTryCorrect: false, misconceptionId: 'z', confidence: 3, attempts: 1 });
  for (const k of Object.keys(earnedBefore)) assert.ok(model.earned[k], `${k} still earned`);
  const st = A.stoneStates(model, ctx).find((s) => s.id === 'A');
  assert.equal(st.earned, true); assert.equal(st.state, 'revisit');
  const d = A.describeConcept(model, ctx, 'A'); assert.ok(!/\d+\s*%|score|point|fail|wrong/i.test(d.headline + d.detail));
  let prev = Object.keys(model.earned).length;
  for (let i = 0; i < 10; i++) { A.observe(model, plan, { conceptId: 'C', questionId: `c${i}`, format: 'mc', difficulty: 3, firstTryCorrect: i % 2 === 0, attempts: 1 }); const n = Object.keys(model.earned).length; assert.ok(n >= prev); prev = n; }
});

test('"I already understand this" runs a short check; passing it earns the stone, failing continues normally', () => {
  const answer = (model, session, oks) => {
    let d;
    for (const ok of oks) {
      d = A.nextActivity(model, ctx, session); A.commit(model, session, d);
      assert.equal(d.type, 'question'); assert.equal(d.scaffold, 0);
      A.observe(model, plan, { conceptId: 'A', questionId: d.questionId, format: d.format, difficulty: d.difficulty, firstTryCorrect: ok, hintsUsed: 0, attempts: 1 });
    }
    d = A.nextActivity(model, ctx, session); A.commit(model, session, d); return d;
  };
  let m = A.createLearner(plan), s = A.createSession(); s.conceptId = 'A';
  assert.equal(A.nextActivity(m, ctx, s).type, 'teach');
  let d = A.onStudentRequest(m, ctx, s, 'already_understand'); assert.equal(d.type, 'question');
  d = answer(m, s, [true, true]); assert.equal(d.type, 'diagnostic_result'); assert.equal(d.passed, true);
  assert.equal(m.concepts.A.stage, 'mastered'); assert.ok(m.earned.A);
  m = A.createLearner(plan); s = A.createSession(); s.conceptId = 'A';
  A.onStudentRequest(m, ctx, s, 'already_understand');
  d = answer(m, s, [true, false]); assert.equal(d.passed, false);
  assert.notEqual(m.concepts.A.stage, 'mastered'); assert.ok(!m.earned.A);
  assert.equal(A.nextActivity(m, ctx, s).type, 'question');   // simply carries on
});

test('"come back to this later" changes nothing about understanding and moves on', () => {
  const m = A.createLearner(plan), s = A.createSession(); s.conceptId = 'A'; A.recordTaught(m, 'A');
  const p0 = m.concepts.A.p, miscs = JSON.stringify(m.concepts.A.misc);
  const d = A.onStudentRequest(m, ctx, s, 'come_back_later');
  assert.equal(m.concepts.A.p, p0); assert.equal(JSON.stringify(m.concepts.A.misc), miscs); assert.ok(m.concepts.A.deferred);
  assert.notEqual(s.conceptId, 'A'); assert.ok(d && d.type !== 'plan_complete');
  assert.ok(A.recommend(m, ctx).next !== 'A');
});

test('"explain it differently" rotates genuinely different approaches', () => {
  const m = A.createLearner(plan), s = A.createSession(); s.conceptId = 'A'; A.recordTaught(m, 'A');
  const seen = [1, 2, 3, 4].map(() => A.onStudentRequest(m, ctx, s, 'explain_differently').approach);
  assert.equal(new Set(seen).size, 4);
});

test('bank exhaustion asks for generated content with the right parameters; recent items are not repeated', () => {
  const tiny = { plan, bank: () => [{ id: 'only', format: 'mc', difficulty: 1, prompt: 'p', probes: [] }] };
  const m = A.createLearner(plan), s = A.createSession(); s.conceptId = 'A'; A.recordTaught(m, 'A');
  m.concepts.A.lastD = 4; m.concepts.A.streakRight = 0;
  const d = A.nextActivity(m, tiny, s);
  assert.equal(d.source, 'generate'); assert.ok(d.difficulty >= 2); assert.ok(d.format && Array.isArray(d.avoidPrompts));
  A.observe(m, plan, { conceptId: 'A', questionId: 'only', format: 'mc', difficulty: 1, firstTryCorrect: true, attempts: 1 });
  const d2 = A.nextActivity(m, { plan, bank: () => [{ id: 'only', format: 'mc', difficulty: 1 }] }, s);
  assert.notEqual(d2.questionId, 'only');
});

test('a hint-reliant but cheerful learner is supported, not pushed to mastery', () => {
  const { model, path } = run(unsureButCorrect, { start: 'A', steps: 25 });
  assert.notEqual(model.concepts.A.stage, 'mastered');
  assert.ok(!types(path).includes('prerequisite'), 'correct answers never trigger remediation');
});

test('mastered concepts become review recommendations on a logical clock, never forced', () => {
  const model = A.createLearner(plan), session = A.createSession(); session.conceptId = 'A';
  for (let i = 0; i < 6; i++) A.observe(model, plan, { conceptId: 'A', questionId: `a${i}`, format: 'numeric', difficulty: 3 + (i % 2), firstTryCorrect: true, attempts: 1 });
  assert.equal(model.concepts.A.stage, 'mastered');
  assert.ok(!A.recommend(model, ctx).review.includes('A'), 'not due immediately');
  for (let i = 0; i < 12; i++) A.observe(model, plan, { conceptId: 'C', questionId: `k${i}`, format: 'mc', difficulty: 2, firstTryCorrect: true, attempts: 1 });
  assert.ok(A.recommend(model, ctx).review.includes('A'), 'due after enough practice elsewhere');
  session.conceptId = 'C'; assert.notEqual(A.nextActivity(model, ctx, session).type, 'review');   // advice only
});

test('every learner trace stays within valid ranges', () => {
  for (const st of [strong, misconceptionB, unsureButCorrect, () => ({ firstTryCorrect: false, hintsUsed: 3, confidence: 1 })]) {
    const { model } = run(st, { start: 'A', steps: 80 });
    for (const cs of Object.values(model.concepts)) { assert.ok(cs.p > 0 && cs.p < 1); assert.ok(cs.assist >= 0 && cs.assist <= 3); assert.ok(cs.suspect >= 0 && cs.suspect <= 1); }
  }
});
