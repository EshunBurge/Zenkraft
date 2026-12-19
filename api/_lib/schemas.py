"""JSON Schemas for everything the model returns, plus semantic checks that go beyond the schema
(numeric answers are recomputed, quotes are looked up in the source, diagrams are bounds-checked)."""
import re

from . import mathcheck
from .grounding import clean_refs

STR = {"type": "string"}
def s(max_len=None, min_len=None):
    d = {"type": "string"}
    if max_len: d["maxLength"] = max_len
    if min_len: d["minLength"] = min_len
    return d
def arr(items, mn=None, mx=None):
    d = {"type": "array", "items": items}
    if mn is not None: d["minItems"] = mn
    if mx is not None: d["maxItems"] = mx
    return d
def obj(props, required=None):
    return {"type": "object", "properties": props, "required": required if required is not None else list(props), "additionalProperties": False}
NUM = {"type": "number"}

SOURCE_REF = obj({"chunkId": s(80), "quote": s(300)}, ["chunkId"])

DIAGRAM_EL = obj({
    "t": {"type": "string", "enum": ["fn", "point", "segment", "arrow", "circle", "polygon", "text", "vline", "hline"]},
    "expr": s(200), "x": NUM, "y": NUM, "x1": NUM, "y1": NUM, "x2": NUM, "y2": NUM, "cx": NUM, "cy": NUM, "r": NUM,
    "points": arr(arr(NUM, 2, 2), 3, 12), "text": s(80), "label": s(60), "domain": arr(NUM, 2, 2),
    "style": {"type": "string", "enum": ["solid", "dashed", "dotted"]},
    "color": {"type": "string", "enum": ["primary", "accent", "muted", "highlight"]},
}, ["t"])
DIAGRAM = obj({
    "xRange": arr(NUM, 2, 2), "yRange": arr(NUM, 2, 2), "axes": {"type": "boolean"}, "grid": {"type": "boolean"},
    "caption": s(200), "elements": arr(DIAGRAM_EL, 1, 40),
    "params": arr(obj({"name": s(8), "min": NUM, "max": NUM, "step": NUM, "value": NUM}), 0, 3),
}, ["xRange", "yRange", "elements"])

HINTS = arr(s(600), 1, 3)
STEP_MD = obj({"title": s(120), "markdown": s(1800)})

def question_schema(allow_steps=True):
    props = {
        "id": s(60), "format": {"type": "string", "enum": ["mc", "free", "numeric", "math", "fill", "match", "order"] + (["steps"] if allow_steps else [])},
        "difficulty": {"type": "integer", "minimum": 1, "maximum": 5}, "prompt": s(1800), "diagram": DIAGRAM,
        "hints": HINTS, "explanation": s(1800), "walkthrough": arr(STEP_MD, 2, 7),
        "options": arr(obj({"id": s(20), "text": s(400), "misconceptionId": s(60), "feedback": s(500)}, ["id", "text"]), 2, 6),
        "correctOptionIds": arr(s(20), 1, 3),
        "rubric": obj({"keyPoints": arr(s(300), 1, 6), "sampleAnswer": s(900)}),
        "answer": NUM, "expr": s(300), "tolerance": NUM, "unit": s(30),
        "wrongPatterns": arr(obj({"value": NUM, "expr": s(300), "misconceptionId": s(60), "feedback": s(600)}, ["misconceptionId", "feedback"]), 0, 5),
        "answerExpr": s(300), "variables": arr(s(8), 0, 3),
        "wrongExprs": arr(obj({"expr": s(300), "misconceptionId": s(60), "feedback": s(600)}), 0, 5),
        "template": s(900), "blanks": arr(obj({"accept": arr(s(80), 1, 6), "numeric": {"type": "boolean"}}, ["accept"]), 1, 6),
        "pairs": arr(obj({"left": s(160), "right": s(160)}), 3, 6), "items": arr(s(240), 3, 7),
    }
    if allow_steps:
        props["steps"] = arr(question_schema(False), 2, 6)
    return {"type": "object", "properties": props, "required": ["id", "format", "difficulty", "prompt", "hints", "explanation"], "additionalProperties": False}

QUESTION = question_schema()
QUESTION_LITE = question_schema(False)

MISCONCEPTION = obj({"id": s(60), "summary": s(300), "correction": s(1200), "prerequisiteConceptId": s(60)}, ["id", "summary", "correction"])

CONCEPT_CONTENT = obj({
    "conceptId": s(60),
    "intro": obj({"keyIdea": s(260), "markdown": s(2000)}),
    "explanation": obj({"steps": arr(obj({
        "title": s(120), "markdown": s(1800), "diagram": DIAGRAM,
        "check": obj({"prompt": s(400), "options": arr(s(200), 2, 4), "correctIndex": {"type": "integer", "minimum": 0, "maximum": 3}, "feedback": s(500)}),
    }, ["title", "markdown"]), 2, 6)}),
    "workedExample": obj({"problem": s(900), "diagram": DIAGRAM, "steps": arr(obj({"title": s(120), "markdown": s(1500), "why": s(400)}, ["title", "markdown"]), 2, 8), "answer": s(500)},
                         ["problem", "steps", "answer"]),
    "guided": obj({"problem": s(900), "diagram": DIAGRAM, "steps": arr(QUESTION_LITE, 2, 5)}, ["problem", "steps"]),
    "questions": arr(QUESTION, 7, 14),
    "misconceptions": arr(MISCONCEPTION, 1, 6),
    "review": obj({"summary": s(1200), "nextSteps": s(600)}),
    "sourceRefs": arr(SOURCE_REF, 0, 6),
}, ["conceptId", "intro", "explanation", "workedExample", "guided", "questions", "misconceptions", "review"])

PLAN = obj({
    "title": s(100), "subject": s(60), "summary": s(500),
    "units": arr(obj({"id": s(40), "title": s(100), "summary": s(300), "lessons": arr(obj({
        "id": s(40), "title": s(120), "objective": s(300), "conceptIds": arr(s(60), 1, 3)}), 1, 12)}), 1, 14),
    "concepts": arr(obj({
        "id": s(60), "name": s(100), "description": s(500), "prerequisites": arr(s(60), 0, 5),
        "familiarity": {"type": "string", "enum": ["unknown", "likely_known", "needs_work"]},
        "misconceptions": arr(obj({"id": s(60), "summary": s(240), "prerequisiteConceptId": s(60)}, ["id", "summary"]), 0, 4),
        "sourceRefs": arr(SOURCE_REF, 0, 4),
    }, ["id", "name", "description", "prerequisites", "familiarity"]), 2, 60),
    "coverageNotes": s(600),
}, ["title", "subject", "summary", "units", "concepts"])

CHECK_RESULT = obj({
    "verdict": {"type": "string", "enum": ["correct", "partial", "incorrect"]},
    "matchedKeyPoints": arr(s(300), 0, 8), "missingKeyPoints": arr(s(300), 0, 8),
    "misconceptionId": s(60), "misconceptionNote": s(300),
    "feedback": s(1200),
}, ["verdict", "matchedKeyPoints", "missingKeyPoints", "feedback"])

TUTOR_REPLY = obj({
    "reply": s(3500),
    "suggestions": arr(obj({"label": s(60), "kind": {"type": "string", "enum": ["example", "hint", "breakdown", "explain_differently", "practice", "none"]}}), 0, 3),
}, ["reply"])

ACTIVITY = obj({
    "kind": {"type": "string", "enum": ["explain", "example", "breakdown", "question", "misconception", "intro"]},
    "title": s(140), "markdown": s(2400), "diagram": DIAGRAM,
    "steps": arr(STEP_MD, 0, 8), "question": QUESTION, "check": QUESTION_LITE,
}, ["kind", "title", "markdown"])


# ---------------------------------------------------------------- semantic validation
ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,60}$")


def _finite(*vals):
    return all(isinstance(v, (int, float)) and v == v and abs(v) < 1e9 for v in vals)


def check_diagram(d, where, problems):
    if not d:
        return None
    xr, yr = d["xRange"], d["yRange"]
    if not (_finite(*xr, *yr) and xr[0] < xr[1] and yr[0] < yr[1]):
        problems.append(f"{where}: diagram ranges must be finite and increasing")
        return None
    names = {p["name"] for p in d.get("params", [])}
    for i, el in enumerate(d["elements"]):
        t = el["t"]
        need = {"fn": ["expr"], "point": ["x", "y"], "segment": ["x1", "y1", "x2", "y2"], "arrow": ["x1", "y1", "x2", "y2"],
                "circle": ["cx", "cy", "r"], "polygon": ["points"], "text": ["x", "y", "text"], "vline": ["x"], "hline": ["y"]}[t]
        if any(k not in el for k in need):
            problems.append(f"{where}: diagram element {i} ({t}) is missing {need}")
            return None
        if t == "fn":
            try:
                for n in mathcheck.variables(el["expr"]):
                    if n != "x" and n not in names:
                        raise mathcheck.MathError("unknown variable " + n)
                env = {"x": (xr[0] + xr[1]) / 2, **{p["name"]: p["value"] for p in d.get("params", [])}}
                try:
                    mathcheck.evaluate(el["expr"], env)
                except mathcheck.MathError as e:
                    if "domain" not in str(e) and "zero" not in str(e):
                        raise
            except mathcheck.MathError as e:
                problems.append(f"{where}: diagram function '{el['expr']}' is not valid ({e})")
                return None
    return d


def check_question(q, where, problems, concept_miscs=None):
    """Returns the question if it is sound, else None (and records why)."""
    fmt = q["format"]
    start = len(problems)
    if not ID_RE.match(q["id"]):
        q["id"] = re.sub(r"[^A-Za-z0-9_.:-]", "_", q["id"])[:60] or "q"
    if q.get("diagram") and not check_diagram(q["diagram"], where, problems):
        problems.append(f"{where}: invalid diagram")
    if fmt == "mc":
        opts, correct = q.get("options") or [], q.get("correctOptionIds") or []
        ids = [o["id"] for o in opts]
        if len(opts) < 2 or len(set(ids)) != len(ids) or not correct or any(c not in ids for c in correct):
            problems.append(f"{where}: multiple-choice needs unique option ids and valid correctOptionIds")
        if len({o["text"].strip().lower() for o in opts}) != len(opts):
            problems.append(f"{where}: duplicate option text")
    elif fmt == "numeric":
        a, e = q.get("answer"), q.get("expr")
        if a is None or not e:
            problems.append(f"{where}: numeric question needs both answer and expr (a computable expression)")
        else:
            try:
                v = mathcheck.evaluate(e)
                tol = q.get("tolerance")
                if not mathcheck.close(v, a, rel=max(1e-6, (tol or 0) / max(abs(a), 1e-9)) if tol else 5e-3, abs_=max(1e-9, tol or 0)):
                    problems.append(f"{where}: stated answer {a} does not match expr '{e}' which computes to {round(v, 6)}")
                for w in q.get("wrongPatterns", []):
                    wv = w.get("value")
                    if wv is None and w.get("expr"):
                        wv = mathcheck.evaluate(w["expr"])
                    if wv is not None and mathcheck.close(wv, a, rel=1e-4):
                        problems.append(f"{where}: a wrong pattern equals the correct answer")
            except mathcheck.MathError as ex:
                problems.append(f"{where}: numeric expr '{e}' could not be computed ({ex})")
    elif fmt == "math":
        ae = q.get("answerExpr")
        if not ae:
            problems.append(f"{where}: math question needs answerExpr")
        else:
            try:
                mathcheck.parse(ae)
                for w in q.get("wrongExprs", []):
                    if mathcheck.equivalent(ae, w["expr"]):
                        problems.append(f"{where}: wrong expression '{w['expr']}' is equivalent to the answer")
            except mathcheck.MathError as ex:
                problems.append(f"{where}: answerExpr '{ae}' is not valid ({ex})")
    elif fmt == "fill":
        tpl, blanks = q.get("template") or "", q.get("blanks") or []
        n = len(re.findall(r"\{\{\d+\}\}", tpl))
        if n == 0 or n != len(blanks):
            problems.append(f"{where}: fill-in template markers ({n}) must match blanks ({len(blanks)})")
    elif fmt == "match":
        pairs = q.get("pairs") or []
        if len(pairs) < 3 or len({p["right"].strip().lower() for p in pairs}) != len(pairs):
            problems.append(f"{where}: matching needs 3+ pairs with distinct right-hand items")
    elif fmt == "order":
        items = q.get("items") or []
        if len(items) < 3 or len({i.strip().lower() for i in items}) != len(items):
            problems.append(f"{where}: ordering needs 3+ distinct items")
    elif fmt == "free":
        if not q.get("rubric"):
            problems.append(f"{where}: free-response needs a rubric")
    elif fmt == "steps":
        for i, st in enumerate(q.get("steps") or []):
            check_question(st, f"{where} step {i + 1}", problems)
    if q.get("prompt", "").count("$") % 2:
        problems.append(f"{where}: unbalanced $ in prompt (LaTeX delimiters)")
    return q if len(problems) == start else None


def validate_concept(out, concept_id, idx, expect_min_questions=7):
    """Raises ValueError listing every problem (triggers one repair round), or returns the cleaned content + report."""
    problems, warnings = [], []
    out["conceptId"] = concept_id
    for i, st in enumerate(out["explanation"]["steps"]):
        if st.get("diagram") and not check_diagram(st["diagram"], f"explanation step {i + 1}", problems):
            problems.append(f"explanation step {i + 1}: invalid diagram")
        c = st.get("check")
        if c and c["correctIndex"] >= len(c["options"]):
            problems.append(f"explanation step {i + 1}: check correctIndex out of range")
        if st["markdown"].count("$") % 2:
            problems.append(f"explanation step {i + 1}: unbalanced $")
    if out["workedExample"].get("diagram"):
        check_diagram(out["workedExample"]["diagram"], "worked example", problems)
    for i, st in enumerate(out["guided"]["steps"]):
        check_question(st, f"guided step {i + 1}", problems)
    good, dropped = [], 0
    for i, q in enumerate(out["questions"]):
        qp = []
        if check_question(q, f"question {i + 1}", qp):
            good.append(q)
        else:
            dropped += 1
            warnings.extend(qp)
    levels = {q["difficulty"] for q in good}
    if len(good) < expect_min_questions - 1 or len(levels) < 3:
        problems.append(f"only {len(good)} valid questions across {len(levels)} difficulty levels remained; need {expect_min_questions}+ across 3+ levels. Problems: " + "; ".join(warnings[:6]))
    if problems:
        raise ValueError("\n".join(problems[:14]))
    out["questions"] = good
    seen = {m["id"] for m in out["misconceptions"]}
    for q in good:  # every misconception referenced by a question must exist so feedback is never orphaned
        for o in q.get("options", []):
            if o.get("misconceptionId") and o["misconceptionId"] not in seen:
                o.pop("misconceptionId")
        for w in q.get("wrongPatterns", []) + q.get("wrongExprs", []):
            if w["misconceptionId"] not in seen:
                w["misconceptionId"] = ""
    out["sourceRefs"] = clean_refs(out.get("sourceRefs"), idx, warnings, f"for {concept_id}")
    out["verification"] = {"questionsKept": len(good), "questionsDropped": dropped, "numericChecked": sum(1 for q in good if q["format"] == "numeric"),
                           "mathChecked": sum(1 for q in good if q["format"] == "math"), "warnings": warnings[:10]}
    return out
