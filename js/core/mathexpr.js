// Small, safe math-expression engine (no eval). Parses student-friendly input (implicit multiplication, ^, unicode symbols),
// evaluates it, tests equivalence by sampling, and converts to TeX for a live preview.
const FUNCS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, ln: Math.log, log: Math.log10, exp: Math.exp, abs: Math.abs, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, cbrt: Math.cbrt, sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x) };
const CONSTS = { pi: Math.PI, e: Math.E };
export class MathError extends Error {}

export function normalize(s) {
  return String(s).replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/\*\*/g, '^')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/\s+/g, ' ').trim().replace(/,/g, '.');
}
function tokenize(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ') { i++; continue; }
    if (/[0-9.]/.test(c)) { const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i)); if (!m || m[0] === '.') throw new MathError('number'); let t = m[0]; if (/e/i.test(t) && /^e[+-]?\d+/i.test(src.slice(i + m[1].length)) === false) t = m[1]; out.push({ t: 'num', v: parseFloat(t) }); i += t.length; continue; }
    if (/[a-z]/i.test(c)) { const m = /^[a-z_][a-z0-9_]*/i.exec(src.slice(i))[0]; out.push({ t: 'id', v: m }); i += m.length; continue; }
    if ('+-*/^()'.includes(c)) { out.push({ t: c }); i++; continue; }
    if (c === '|') throw new MathError('Use abs(x) for absolute value.');
    throw new MathError(`Unexpected character "${c}"`);
  }
  return out;
}
export function parse(input) {
  const toks = tokenize(normalize(input)); let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const startsFactor = (t) => t && (t.t === 'num' || t.t === 'id' || t.t === '(');
  function additive() { let l = multiplicative(); while (peek() && (peek().t === '+' || peek().t === '-')) { const op = next().t; l = { k: 'bin', op, l, r: multiplicative() }; } return l; }
  function multiplicative() {
    let l = unary();
    for (;;) {
      const t = peek();
      if (t && (t.t === '*' || t.t === '/')) { next(); l = { k: 'bin', op: t.t, l, r: unary() }; }
      else if (startsFactor(t) && !(t.t === 'num' && l.k === 'num')) l = { k: 'bin', op: '*', l, r: power(), implicit: true };   // 3x, 2(x+1), x(x+1)
      else return l;
    }
  }
  function unary() { const t = peek(); if (t && t.t === '-') { next(); return { k: 'neg', a: unary() }; } if (t && t.t === '+') { next(); return unary(); } return power(); }
  function power() { const base = atom(); if (peek() && peek().t === '^') { next(); const t = peek(); const ex = t && t.t === '-' ? (next(), { k: 'neg', a: power() }) : power(); return { k: 'bin', op: '^', l: base, r: ex }; } return base; }
  function atom() {
    const t = next();
    if (!t) throw new MathError('The expression ends too early.');
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === '(') { const e = additive(); if (!peek() || next().t !== ')') throw new MathError('A bracket is not closed.'); return e; }
    if (t.t === 'id') {
      const name = t.v.toLowerCase();
      if (FUNCS[name]) { if (!peek() || peek().t !== '(') throw new MathError(`${name} needs brackets, like ${name}(x).`); next(); const a = additive(); if (!peek() || next().t !== ')') throw new MathError('A bracket is not closed.'); return { k: 'fn', name, a }; }
      if (name in CONSTS) return { k: 'const', name };
      if (t.v.length > 1 && /^[a-z]+$/i.test(t.v)) { // "xy" -> x*y
        const letters = [...t.v].map((v) => ({ k: 'var', name: v })); return letters.reduce((l, r) => ({ k: 'bin', op: '*', l, r, implicit: true }));
      }
      return { k: 'var', name: t.v };
    }
    throw new MathError(`Unexpected "${t.t}".`);
  }
  const ast = additive();
  if (p < toks.length) throw new MathError(`Unexpected "${toks[p].t === 'num' ? toks[p].v : toks[p].v || toks[p].t}".`);
  return ast;
}
export function variables(ast, out = new Set()) {
  if (ast.k === 'var') out.add(ast.name); else for (const k of ['l', 'r', 'a']) if (ast[k]) variables(ast[k], out);
  return out;
}
export function evalAst(ast, env = {}) {
  switch (ast.k) {
    case 'num': return ast.v;
    case 'const': return CONSTS[ast.name];
    case 'var': { if (!(ast.name in env)) throw new MathError(`Unknown variable ${ast.name}`); return env[ast.name]; }
    case 'neg': return -evalAst(ast.a, env);
    case 'fn': return FUNCS[ast.name](evalAst(ast.a, env));
    case 'bin': { const a = evalAst(ast.l, env), b = evalAst(ast.r, env); return ast.op === '+' ? a + b : ast.op === '-' ? a - b : ast.op === '*' ? a * b : ast.op === '/' ? a / b : Math.pow(a, b); }
    default: throw new MathError('bad node');
  }
}
export const compile = (expr) => { const ast = parse(expr); return (env) => evalAst(ast, env); };
export function evaluate(expr, env = {}) { return evalAst(parse(expr), env); }

const SAMPLES = [0.37, 1.13, 1.91, 2.53, 0.71, 3.07, -0.83, -1.61, 2.19, 1.49, 0.53, -2.37];
export function equivalent(a, b, vars) {
  const A = parse(a), B = parse(b), names = vars?.length ? vars : [...new Set([...variables(A), ...variables(B)])];
  let ok = 0;
  for (let i = 0; i < SAMPLES.length; i++) {
    const env = Object.fromEntries(names.map((n, j) => [n, SAMPLES[(i + j * 5) % SAMPLES.length] + j * 0.013]));
    let x, y; try { x = evalAst(A, env); y = evalAst(B, env); } catch { return false; }
    if (!Number.isFinite(x) && !Number.isFinite(y)) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x), Math.abs(y))) return false;
    ok++;
  }
  return ok >= 3 || names.length === 0 && ok >= 1;
}

export function toTeX(ast, parent = 0) {
  const wrap = (s, need) => (need ? `\\left(${s}\\right)` : s);
  switch (ast.k) {
    case 'num': return String(Number.isInteger(ast.v) ? ast.v : +ast.v.toPrecision(10));
    case 'const': return ast.name === 'pi' ? '\\pi' : 'e';
    case 'var': return ast.name.length > 1 ? `\\mathit{${ast.name}}` : ast.name;
    case 'neg': return wrap('-' + toTeX(ast.a, 3), parent > 1);
    case 'fn': return ast.name === 'sqrt' ? `\\sqrt{${toTeX(ast.a)}}` : ast.name === 'abs' ? `\\left|${toTeX(ast.a)}\\right|` : `\\${['sin', 'cos', 'tan', 'sinh', 'cosh', 'tanh', 'ln', 'log', 'exp', 'sec', 'csc', 'cot'].includes(ast.name) ? ast.name : 'operatorname{' + ast.name + '}'}\\left(${toTeX(ast.a)}\\right)`;
    case 'bin': {
      if (ast.op === '/') return `\\frac{${toTeX(ast.l)}}{${toTeX(ast.r)}}`;
      if (ast.op === '^') return `${toTeX(ast.l, 4)}^{${toTeX(ast.r)}}`;
      if (ast.op === '*') { const l = toTeX(ast.l, 2), r = toTeX(ast.r, 2); return wrap(ast.implicit && ast.l.k !== 'num' || ast.implicit ? `${l}${ast.r.k === 'num' ? '\\cdot ' : ''}${r}` : `${l}\\cdot ${r}`, parent > 2); }
      const s = `${toTeX(ast.l, 1)}${ast.op}${toTeX(ast.r, ast.op === '-' ? 2 : 1)}`; return wrap(s, parent > 1);
    }
    default: return '';
  }
}
export function previewTeX(expr) { try { return toTeX(parse(expr)); } catch (e) { return null; } }
export const fmtNum = (v, d = 6) => (Number.isFinite(v) ? String(+v.toPrecision(d)) : '');
export function parseNumber(s) {
  const t = normalize(s).replace(/\s/g, '');
  if (!t) return NaN;
  try { return evaluate(t); } catch { return NaN; }    // accepts 12.5, 1/3, 3e-4, 2*pi
}
