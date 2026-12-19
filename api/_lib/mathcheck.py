"""Safe math evaluation used to VERIFY model-written questions before a student ever sees them.

A numeric question must ship with an `expr` the server can compute; if it does not match the stated answer, the question is dropped.
Grammar: numbers, + - * / ** (and ^), parentheses, constants pi/e, variables, and a whitelist of functions. No attribute access, no calls to anything else.
"""
import ast
import math
import random

FUNCS = {
    "sin": math.sin, "cos": math.cos, "tan": math.tan, "asin": math.asin, "acos": math.acos, "atan": math.atan,
    "sqrt": math.sqrt, "ln": math.log, "log": math.log10, "log10": math.log10, "exp": math.exp, "abs": abs,
    "sec": lambda x: 1 / math.cos(x), "csc": lambda x: 1 / math.sin(x), "cot": lambda x: 1 / math.tan(x),
    "sinh": math.sinh, "cosh": math.cosh, "tanh": math.tanh, "floor": math.floor, "ceil": math.ceil,
}
CONSTS = {"pi": math.pi, "e": math.e}
MAX_LEN = 400


class MathError(ValueError):
    pass


def _check_len(s):
    if not isinstance(s, str) or not s.strip() or len(s) > MAX_LEN:
        raise MathError("empty or too long")


def parse(expr):
    _check_len(expr)
    try:
        tree = ast.parse(expr.replace("^", "**").replace("×", "*").replace("÷", "/").strip(), mode="eval")
    except SyntaxError:
        raise MathError("syntax error")
    return tree


def variables(expr):
    return sorted({n.id for n in ast.walk(parse(expr)) if isinstance(n, ast.Name) and n.id not in CONSTS and n.id not in FUNCS})


def _ev(node, env):
    if isinstance(node, ast.Expression):
        return _ev(node.body, env)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id in env:
            return float(env[node.id])
        if node.id in CONSTS:
            return CONSTS[node.id]
        raise MathError("unknown name " + node.id)
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        v = _ev(node.operand, env)
        return v if isinstance(node.op, ast.UAdd) else -v
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)):
        a, b = _ev(node.left, env), _ev(node.right, env)
        if isinstance(node.op, ast.Add): return a + b
        if isinstance(node.op, ast.Sub): return a - b
        if isinstance(node.op, ast.Mult): return a * b
        if isinstance(node.op, ast.Div):
            if b == 0: raise MathError("division by zero")
            return a / b
        if abs(b) > 400 or (a == 0 and b < 0): raise MathError("bad power")
        r = a ** b
        if isinstance(r, complex): raise MathError("complex result")
        return r
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUNCS and len(node.args) == 1 and not node.keywords:
        try:
            return float(FUNCS[node.func.id](_ev(node.args[0], env)))
        except (ValueError, ZeroDivisionError, OverflowError):
            raise MathError("domain error")
    raise MathError("unsupported syntax")


def evaluate(expr, env=None):
    v = _ev(parse(expr), env or {})
    if v != v or v in (float("inf"), float("-inf")):
        raise MathError("not finite")
    return v


def close(a, b, rel=1e-6, abs_=1e-9):
    return abs(a - b) <= max(abs_, rel * max(abs(a), abs(b)))


def equivalent(a, b, samples=12, seed=7):
    """True when two expressions agree at many random points (a sound practical test for algebraic equivalence)."""
    names = sorted(set(variables(a)) | set(variables(b)))
    rng, ok = random.Random(seed), 0
    for _ in range(samples * 6):
        env = {n: rng.uniform(0.3, 3.7) * rng.choice([1, 1, -1]) for n in names}
        try:
            x, y = evaluate(a, env), evaluate(b, env)
        except MathError:
            continue
        if not close(x, y, 1e-7, 1e-9):
            return False
        ok += 1
        if ok >= samples:
            return True
    return ok >= max(3, samples // 3) if names else True
