// Answer checking for every locally-checkable question format. Pure functions: no DOM, no network.
// Wrong answers return targeted feedback (from the question's own misconception data) and never reveal the answer.
import { parseNumber, equivalent, parse, MathError, evaluate, normalize } from '../core/mathexpr.js';
import { hash, rng } from '../adaptive/rng.js';

export const GENERIC = [
  'Not quite yet. Look at the question once more and tell yourself what you would try first.',
  'Close the gap one piece at a time. Which part of the problem are you least sure about?',
  'Still not there, and that is fine. A hint or a walk-through is one tap away if you want it.',
];
const norm = (s) => String(s ?? '').toLowerCase().replace(/[\s.,;:!?'"`]+/g, ' ').replace(/\s+/g, ' ').trim();
const close = (a, b, rel) => Math.abs(a - b) <= Math.max(Math.abs(b) * rel, 1e-9);

export function shuffled(items, seed) { const r = rng(hash(seed)), a = items.map((x, i) => [x, i]); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } const out = a.map((x) => x[0]); return out.every((x, i) => x === items[i]) && items.length > 1 ? [...out.slice(1), out[0]] : out; }
export const initialAnswer = (q) => q.format === 'mc' ? [] : q.format === 'fill' ? (q.blanks || []).map(() => '') : q.format === 'match' ? (q.pairs || []).map(() => '') : q.format === 'order' ? shuffled(q.items || [], q.id) : '';

export function isBlank(q, ans) {
  if (q.format === 'mc') return !ans.length;
  if (q.format === 'fill' || q.format === 'match') return ans.every((x) => !String(x).trim());
  if (q.format === 'order') return false;
  return !String(ans || '').trim();
}

export function evaluate_(q, ans, miscs = {}) {
  const wrong = (misconceptionId, feedback, extra = {}) => ({ status: 'wrong', misconceptionId: misconceptionId || null, feedback: feedback || null, ...extra });
  const fromMisc = (id) => miscs[id]?.correction || null;
  switch (q.format) {
    case 'mc': {
      const want = [...q.correctOptionIds].sort().join('|'), got = [...ans].sort().join('|');
      if (want === got) return { status: 'correct' };
      const bad = q.options.find((o) => ans.includes(o.id) && !q.correctOptionIds.includes(o.id));
      if (bad) return wrong(bad.misconceptionId, bad.feedback || fromMisc(bad.misconceptionId));
      return wrong(null, q.correctOptionIds.length > 1 ? 'You have part of it. Is there another option that also fits?' : null);
    }
    case 'numeric': {
      const v = parseNumber(ans);
      if (!Number.isFinite(v)) return { status: 'invalid', feedback: 'Enter a number, such as 12.5 or 3/4.' };
      const tol = Math.max(q.tolerance || 0, Math.abs(q.answer) * 2e-3, 1e-9);
      if (Math.abs(v - q.answer) <= tol) return { status: 'correct' };
      for (const w of q.wrongPatterns || []) { let wv = w.value; if (wv == null && w.expr) { try { wv = evaluate(w.expr); } catch { /* skip */ } } if (wv != null && close(v, wv, 5e-3)) return wrong(w.misconceptionId, w.feedback); }
      if (Math.abs(v + q.answer) <= tol && q.answer !== 0) return wrong(null, 'Check the sign of your answer.');
      return wrong(null, null);
    }
    case 'math': {
      const s = String(ans).trim();
      try { parse(s); } catch (e) { return { status: 'invalid', feedback: e instanceof MathError ? `I could not read that: ${e.message}` : 'I could not read that expression.' }; }
      if (equivalent(s, q.answerExpr, q.variables)) return { status: 'correct' };
      for (const w of q.wrongExprs || []) if (equivalent(s, w.expr, q.variables)) return wrong(w.misconceptionId, w.feedback);
      return wrong(null, null);
    }
    case 'fill': {
      const flags = q.blanks.map((b, i) => { const a = String(ans[i] ?? '').trim(); if (!a) return false; if (b.numeric) { const v = parseNumber(a); return b.accept.some((x) => { const t = parseNumber(x); return Number.isFinite(v) && Number.isFinite(t) && close(v, t, 1e-3); }); } return b.accept.some((x) => norm(x) === norm(a)); });
      return flags.every(Boolean) ? { status: 'correct', flags } : wrong(null, flags.some(Boolean) ? 'Some of these are in place. Take another look at the ones that are not marked.' : null, { flags });
    }
    case 'match': {
      const flags = q.pairs.map((p, i) => norm(ans[i]) === norm(p.right));
      return flags.every(Boolean) ? { status: 'correct', flags } : wrong(null, flags.some(Boolean) ? 'Some pairs fit already. Look again at the others.' : null, { flags });
    }
    case 'order': {
      const flags = q.items.map((it, i) => norm(ans[i]) === norm(it));
      return flags.every(Boolean) ? { status: 'correct', flags } : wrong(null, flags.some(Boolean) ? 'Part of the order is right. Think about what has to come before what.' : null, { flags });
    }
    default: return { status: 'invalid', feedback: 'This question needs a different checker.' };
  }
}
export const correctAnswerText = (q) => q.format === 'mc' ? q.options.filter((o) => q.correctOptionIds.includes(o.id)).map((o) => o.text).join('; ') : q.format === 'numeric' ? `${q.answer}${q.unit ? ' ' + q.unit : ''}` : q.format === 'math' ? q.answerExpr : q.format === 'fill' ? q.blanks.map((b) => b.accept[0]).join(', ') : q.format === 'match' ? q.pairs.map((p) => `${p.left} → ${p.right}`).join('; ') : q.format === 'order' ? q.items.join(' → ') : q.format === 'free' ? q.rubric?.sampleAnswer || '' : '';
