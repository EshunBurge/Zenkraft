// All tunable constants of the adaptive engine, in one place. Nothing here depends on wall-clock time.
export const PARAMS = {
  priors: { unknown: 0.35, likely_known: 0.65, needs_work: 0.2 },
  // [guess, slip] per question format
  guessSlip: { mc: [0.25, 0.1], free: [0.05, 0.12], numeric: [0.03, 0.1], math: [0.03, 0.1], fill: [0.1, 0.1], match: [0.12, 0.08], order: [0.12, 0.08], steps: [0.08, 0.1], diagram: [0.2, 0.1] },
  hintGuessBonus: 0.12,      // each hint used makes a correct answer weaker evidence
  lowConfidenceGuessBonus: 0.1,
  learnRate: 0.1, learnAfterExplanation: 0.18, learnFromWrong: 0.05,
  masteryP: 0.85, masteryIndependent: 3, masteryMinFirstTries: 4,
  revisitP: 0.45,
  struggleWrongStreak: 2, struggleP: 0.3,
  fadeAfterSuccesses: 2,
  maxDetoursPerPrereq: 2, detourReturnP: 0.6, detourMinQuestions: 2, detourMaxQuestions: 4,
  suspectDecay: 0.1,
  reviewIntervals: [8, 20, 45, 90],   // measured in answered questions (a logical clock), never in minutes or days
  reviewCooldown: 6,                  // questions before a previously answered item may be reused
  diagnosticQuestions: 2,
  approaches: ['visual', 'analogy', 'stepwise', 'example-first', 'formal', 'plain'],
  formats: ['mc', 'numeric', 'math', 'fill', 'order', 'match', 'steps', 'free'],
  logLimit: 200,
};
