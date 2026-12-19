import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate_ as ev, shuffled, initialAnswer } from '../../js/learn/evaluate.js';
import * as M from '../../js/core/mathexpr.js';

const miscs = { indep: { correction: 'The rates are linked by the equation.' } };
test('multiple choice: correct, targeted wrong feedback, select-all', () => {
  const q = { format: 'mc', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B', misconceptionId: 'indep', feedback: 'Think about what links them.' }, { id: 'c', text: 'C', misconceptionId: 'indep' }], correctOptionIds: ['a'] };
  assert.equal(ev(q, ['a']).status, 'correct');
  const w = ev(q, ['b'], miscs); assert.equal(w.status, 'wrong'); assert.equal(w.misconceptionId, 'indep'); assert.equal(w.feedback, 'Think about what links them.');
  assert.equal(ev(q, ['c'], miscs).feedback, 'The rates are linked by the equation.');
  const multi = { ...q, correctOptionIds: ['a', 'b'] };
  assert.equal(ev(multi, ['b', 'a']).status, 'correct'); assert.equal(ev(multi, ['a']).status, 'wrong');
});
test('numeric: tolerance, fractions, units of rounding, wrong patterns, invalid input is not an attempt', () => {
  const q = { format: 'numeric', answer: 39.9987, tolerance: 0.05, wrongPatterns: [{ value: 33.3, misconceptionId: 'atoms', feedback: 'You counted atoms.' }, { expr: '12.01/180.16*100', misconceptionId: 'one-c', feedback: 'Only one carbon.' }] };
  for (const a of ['40', '40.0', '39.99', '4.0e1', '39.9987']) assert.equal(ev(q, a).status, 'correct', a);
  assert.equal(ev(q, '33.3').misconceptionId, 'atoms'); assert.equal(ev(q, '6.67').misconceptionId, 'one-c');
  assert.equal(ev(q, '37').status, 'wrong'); assert.equal(ev(q, 'forty').status, 'invalid'); assert.equal(ev(q, '').status, 'invalid');
  assert.equal(ev({ format: 'numeric', answer: 0.25 }, '1/4').status, 'correct');
  assert.match(ev({ format: 'numeric', answer: 5 }, '-5').feedback, /sign/);
});
test('math: equivalent forms accepted, wrong forms diagnosed, unreadable input is invalid not wrong', () => {
  const q = { format: 'math', answerExpr: '2*x*3', variables: ['x'], wrongExprs: [{ expr: '2*x', misconceptionId: 'chain', feedback: 'Did you apply the chain rule?' }] };
  for (const a of ['6x', '3*2*x', '6 x', '(x+x)*3']) assert.equal(ev(q, a).status, 'correct', a);
  assert.equal(ev(q, '2x').misconceptionId, 'chain'); assert.equal(ev(q, '7x').status, 'wrong');
  const bad = ev(q, '6x+'); assert.equal(bad.status, 'invalid'); assert.ok(bad.feedback);
  assert.equal(ev(q, '__import__("os")').status, 'invalid');
});
test('fill, match, order report which parts are right without revealing answers', () => {
  const f = { format: 'fill', blanks: [{ accept: ['derivative', 'the derivative'] }, { accept: ['0.5'], numeric: true }] };
  assert.equal(ev(f, ['Derivative', '1/2']).status, 'correct');
  const fw = ev(f, ['derivative', '3']); assert.deepEqual(fw.flags, [true, false]); assert.ok(!JSON.stringify(fw).includes('0.5'));
  const m = { format: 'match', pairs: [{ left: 'a', right: 'x' }, { left: 'b', right: 'y' }, { left: 'c', right: 'z' }] };
  assert.equal(ev(m, ['x', 'y', 'z']).status, 'correct'); assert.deepEqual(ev(m, ['x', 'z', 'y']).flags, [true, false, false]);
  const o = { format: 'order', items: ['first', 'second', 'third'] };
  assert.equal(ev(o, ['first', 'second', 'third']).status, 'correct'); assert.equal(ev(o, ['second', 'first', 'third']).status, 'wrong');
});
test('shuffling is deterministic and never leaves the correct order', () => {
  const items = ['a', 'b', 'c', 'd']; assert.deepEqual(shuffled(items, 'q1'), shuffled(items, 'q1')); assert.notDeepEqual(shuffled(items, 'q1'), items);
  assert.notDeepEqual(initialAnswer({ format: 'order', id: 'zz', items }), items);
});
test('feedback never uses harsh words', () => {
  const q = { format: 'numeric', answer: 5 }; const r = ev(q, '9');
  assert.ok(!/incorrect|wrong|fail|error/i.test(JSON.stringify(r.feedback || '')));
});
test('math engine safety and equivalence', () => {
  assert.ok(M.equivalent('sin(x)^2+cos(x)^2', '1')); assert.ok(!M.equivalent('x^2', '2x'));
  for (const bad of ['2+', '(1', 'sin x', 'a.b', '1 2', 'x**2**']) assert.throws(() => M.evaluate(bad, { x: 1 }), M.MathError, bad);
  assert.equal(M.evaluate('3x^2', { x: 2 }), 12); assert.equal(M.evaluate('-x^2', { x: 3 }), -9); assert.equal(M.evaluate('2^-1'), 0.5);
  assert.equal(M.previewTeX('3x^2/(2y)'), '\\frac{3x^{2}}{2y}'); assert.equal(M.previewTeX('2+'), null);
});
