# Zenkraft adaptive engine

Code: `js/adaptive/` (pure ES modules, no DOM, no network). Tests: `node --test tests/js/`.

**Division of labour.** The engine decides *what kind of activity comes next* (teach, guided, question at difficulty d / format f / scaffold s, targeted misconception explanation, alternative explanation with approach X, prerequisite detour, return, review advice). The model only *writes the content* for that decision through `/api/activity`. The model is never asked to "make it easier".

## Learner model (per concept, persisted per plan)
| Field | Meaning |
|---|---|
| `p` | Probability the concept is understood (Bayesian knowledge tracing, guess/slip by question format) |
| `assist` 0-3 | Support level: hints offered up front, `steps` format, smaller chunks |
| `misc` | Counts per misconception id (a confident wrong answer counts double) |
| `suspect` | Suspicion that a *prerequisite* is the real problem (raised by misconception→prerequisite links and by failures on a concept whose prerequisites look weak) |
| `streakRight/Wrong`, `lastD`, `lastFormat`, `answered` | Short-term path state |
| `approaches` | Explanation styles already used (visual, analogy, stepwise, example-first, formal, plain) |
| `stage` | new → taught → practice → mastered |

**Evidence.** First-attempt correctness; hint count (each hint makes a correct answer weaker evidence); self-reported confidence ("not sure" + correct is weaker; "sure" + wrong is a misconception signal); question format; difficulty (a miss on a hard item says little); explanations requested; prerequisite performance. **There is no time input.** Speed is never recorded or used (a test scans the source for clocks).

## Rules
- Success twice in a row without hints → difficulty +1; the ceiling follows `p`.
- Two misses in a row → difficulty −1 and support +1, silently. Nothing in a decision or the UI says difficulty changed.
- Two successes → support fades by one level.
- A misconception seen twice → one targeted explanation (acknowledges the correct part, names the slip) plus a question probing it.
- Continued struggle → a different explanation approach; a weak prerequisite → a short detour (max twice per prerequisite), then return to the original objective with support that fades.
- Mastery: `p ≥ 0.85`, ≥3 unsupported correct answers at difficulty ≥3, no current miss streak. Earns a stone. Stones are never removed; later struggle only changes the label to "worth revisiting".
- Review of mastered concepts is *recommended* on a logical clock (answered questions, not days); the student chooses.
- "I already understand this" runs two unsupported difficulty 3-4 questions: pass → mastered; otherwise carry on normally. "Come back later" records no evidence and moves on.

`nextActivity()` is pure and deterministic (seeded by learner seed, tick, concept). `commit()` applies the state change for starting a decision. `serialize/restore` persist the model; a test proves a resumed session follows the same path as an uninterrupted one.

## Tunables
All constants are in `js/adaptive/params.js`. They are reasoned defaults, **not fitted to real learner data**. Replace them with parameters fitted from logged sessions when available.
