// Knowledge tracing for one concept. Evidence is built from correctness, hints, confidence, format and difficulty.
// There is deliberately no time/latency input: a slow answer is never evidence of anything.
import { PARAMS } from './params.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function evidenceParams(ev) {
  const [g0, s0] = PARAMS.guessSlip[ev.format] || PARAMS.guessSlip.mc;
  let guess = g0, slip = s0;
  const hints = Math.min(3, ev.hintsUsed || 0);
  guess += PARAMS.hintGuessBonus * hints;
  if (ev.confidence === 1) guess += PARAMS.lowConfidenceGuessBonus;          // "not sure" + correct: weaker evidence
  const d = ev.difficulty || 2;
  if (d >= 4) { slip += 0.08 * (d - 3); guess *= 0.85; }                       // hard items: a miss says little, a hit says more
  return { guess: clamp(guess, 0.01, 0.65), slip: clamp(slip, 0.01, 0.4) };
}

export function posterior(p, correct, guess, slip) {
  const num = correct ? p * (1 - slip) : p * slip;
  const den = correct ? p * (1 - slip) + (1 - p) * guess : p * slip + (1 - p) * (1 - guess);
  return clamp(num / den, 0.02, 0.98);
}

export function learn(p, rate) { return clamp(p + (1 - p) * rate, 0.02, 0.98); }

export function updateP(p, ev, afterExplanation) {
  const { guess, slip } = evidenceParams(ev);
  let q = ev.revealed && !ev.firstTryCorrect ? p : posterior(p, !!ev.firstTryCorrect, guess, slip);  // a revealed solution gives no negative evidence
  const rate = afterExplanation ? PARAMS.learnAfterExplanation : ev.firstTryCorrect ? PARAMS.learnRate : PARAMS.learnFromWrong;
  return learn(q, rate);
}
