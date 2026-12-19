"""TEST-ONLY stand-in for the AI provider. It is installed by tests/e2e/server.py and is never imported by api/.
It produces schema-valid, internally consistent content derived from the prompt, so the app's mechanics (extraction ->
plan -> lessons -> adaptive practice -> persistence) can be exercised without an API key. It says nothing about the
quality of real model output."""
import json, os, re, sys, time, copy
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "api"))
from _lib import ai

LOG = os.environ.get("FAKE_LOG", "/tmp/fake_model.log")
CHUNK = re.compile(r"\[\[([^\]]+)\]\] \(([^)]*)\)\n(.*?)(?=\n\n\[\[|\n\n###|\Z)", re.S)


def _text(payload):
    return "\n".join(b.get("text", "") for m in payload["messages"] for b in m["content"] if b.get("type") == "text")


def _words(s, n=5):
    w = re.findall(r"[A-Za-z][A-Za-z\-']+", s)
    return " ".join(w[:n]).capitalize() or "Core idea"


def plan(text):
    chunks = [(cid, lab, t.strip()) for cid, lab, t in CHUNK.findall(text)]
    req = re.search(r"STUDENT REQUEST:\n(.*?)\n\nPREFERENCES", text, re.S)
    topic = _words(req.group(1), 4) if req else "This topic"
    names = []
    for cid, lab, t in chunks[:6]:
        n = _words(re.split(r"[.\n:]", t)[0], 4)
        if n.lower() not in [x[0].lower() for x in names]:
            names.append((n, cid, t))
    if len(names) < 2:
        names = [(f"Basics of {topic}", None, ""), (f"Core ideas in {topic}", None, ""), (f"Practice with {topic}", None, "")][:3] if not names else names + [(f"Applying {names[0][0]}", None, "")]
    concepts = []
    for i, (n, cid, t) in enumerate(names):
        cid_ = re.sub(r"[^a-z0-9]+", "-", n.lower()).strip("-")[:40] + f"-{i}"
        c = {"id": cid_, "name": n, "description": f"Understand {n.lower()} and use it correctly.", "prerequisites": [concepts[-1]["id"]] if concepts else [], "familiarity": "unknown",
             "misconceptions": [{"id": f"slip-{i}", "summary": f"Mixes up the setup of {n.lower()}", **({"prerequisiteConceptId": concepts[-1]["id"]} if concepts else {})}],
             "sourceRefs": [{"chunkId": cid, "quote": t[:70]}] if cid else []}
        concepts.append(c)
    lessons = [{"id": f"lesson-{i}", "title": c["name"], "objective": c["description"], "conceptIds": [c["id"]]} for i, c in enumerate(concepts)]
    units = [{"id": f"unit-{k}", "title": f"Unit {k + 1}", "summary": "Ideas that belong together.", "lessons": lessons[k * 2:k * 2 + 2]} for k in range((len(lessons) + 1) // 2)]
    return {"title": topic if topic != "This topic" else "My plan", "subject": topic, "summary": f"A plan for {topic.lower()}, built from your materials." if chunks else f"A plan for {topic.lower()}.", "units": units, "concepts": concepts,
            "coverageNotes": "" if chunks else "Built without materials."}


def mc(i, d, q=None):
    return {"id": f"mc{i}", "format": "mc", "difficulty": d, "prompt": q or f"Which statement about the idea is true? (variant {i})",
            "options": [{"id": "a", "text": "Linked quantities change together", "feedback": ""}, {"id": "b", "text": "Quantities never depend on each other", "misconceptionId": "slip-1", "feedback": "Think about what connects the two quantities in the setup."}, {"id": "c", "text": "Only the first quantity can change", "misconceptionId": "slip-1", "feedback": "Look at the setup again: can both change?"}],
            "correctOptionIds": ["a"], "hints": ["Think about how the quantities are connected.", "Write down the relationship first."], "explanation": "The quantities are linked, so a change in one changes the other.",
            "walkthrough": [{"title": "Name them", "markdown": "List the quantities."}, {"title": "Link them", "markdown": "Write the relationship."}]}


def num(i, d, a=None, b=None):
    a = a or (3 + i); b = b or (4 + d)
    return {"id": f"num{i}", "format": "numeric", "difficulty": d, "prompt": f"Compute ${a} \\times {b}$.", "answer": a * b, "expr": f"{a}*{b}", "tolerance": 0.001,
            "wrongPatterns": [{"value": a + b, "misconceptionId": "slip-0", "feedback": "That looks like adding. Is the operation a product?"}], "hints": ["It is a product."], "explanation": f"{a} times {b} is {a * b}.",
            "walkthrough": [{"title": "Multiply", "markdown": f"{a} x {b}"}, {"title": "Result", "markdown": str(a * b)}]}


def lesson(text, concept_id):
    name = re.search(r"CONCEPT: id=\S+ \| (.*?)\n", text)
    name = name.group(1) if name else "the idea"
    chunks = [(cid, lab, t.strip()) for cid, lab, t in CHUNK.findall(text)]
    ref = [{"chunkId": chunks[0][0], "quote": chunks[0][2][:60]}] if chunks else []
    qs = [mc(1, 1), mc(2, 2), num(3, 2), {"id": "math4", "format": "math", "difficulty": 3, "prompt": "Differentiate $x^2 \\cdot 3$ with respect to $x$.", "answerExpr": "6*x", "variables": ["x"], "wrongExprs": [{"expr": "3*x", "misconceptionId": "slip-0", "feedback": "Did the 2 from the power come down?"}], "hints": ["Power rule."], "explanation": "$3x^2$ differentiates to $6x$.", "walkthrough": [{"title": "Bring the 2 down", "markdown": "2*3x"}, {"title": "Reduce the power", "markdown": "6x"}]},
          {"id": "fill5", "format": "fill", "difficulty": 2, "prompt": "Complete the sentence.", "template": "A rate of change is a {{1}} with respect to {{2}}.", "blanks": [{"accept": ["derivative"]}, {"accept": ["time", "t"]}], "hints": ["Calculus word."], "explanation": "A rate is a derivative with respect to time.", "walkthrough": [{"title": "Think", "markdown": "Rates are derivatives."}, {"title": "Time", "markdown": "Usually time."}]},
          {"id": "ord6", "format": "order", "difficulty": 3, "prompt": "Put the steps in order.", "items": ["Draw and label", "Write the relationship", "Differentiate", "Substitute and solve"], "hints": ["Start with a picture."], "explanation": "Setup comes before calculus.", "walkthrough": [{"title": "Picture", "markdown": "First."}, {"title": "Solve", "markdown": "Last."}]},
          {"id": "mat7", "format": "match", "difficulty": 3, "prompt": "Match each term.", "pairs": [{"left": "Rate", "right": "Derivative"}, {"left": "Quantity", "right": "Variable"}, {"left": "Relationship", "right": "Equation"}], "hints": ["Think."], "explanation": "Each term has one partner.", "walkthrough": [{"title": "Match", "markdown": "Pair them."}, {"title": "Check", "markdown": "Each once."}]},
          num(8, 4, 12, 7),
          {"id": "free9", "format": "free", "difficulty": 4, "prompt": "In your own words, why must we differentiate with respect to time?", "rubric": {"keyPoints": ["rates are changes over time", "all quantities depend on time"], "sampleAnswer": "Because each quantity changes with time, so we differentiate both sides with respect to time."}, "hints": ["What is being asked for?"], "explanation": "Rates are changes over time.", "walkthrough": [{"title": "Rate", "markdown": "Change per time."}, {"title": "So", "markdown": "Differentiate in time."}]},
          {"id": "steps10", "format": "steps", "difficulty": 3, "prompt": "Work through this in two steps.", "steps": [num(11, 2, 6, 7), mc(12, 2)], "hints": ["Go in order."], "explanation": "Two steps.", "walkthrough": [{"title": "One", "markdown": "First."}, {"title": "Two", "markdown": "Second."}]},
          mc(13, 5), num(14, 5, 15, 9)]
    for q in qs:
        q["id"] = f"{concept_id[:20]}-{q['id']}"[:60]
        for s in q.get("steps", []): s["id"] = f"{q['id']}-{s['id']}"[:60]
    return {"conceptId": concept_id, "intro": {"keyIdea": f"{name} is about how connected quantities change together.", "markdown": f"Here is the idea behind **{name}**. When quantities are linked, their rates are linked too."},
            "explanation": {"steps": [{"title": "The relationship", "markdown": "If $x^2 + y^2 = 100$, then both $x$ and $y$ can change while the equation stays true.",
                                       "diagram": {"xRange": [0, 11], "yRange": [0, 11], "axes": True, "grid": True, "caption": "A circle of radius r", "elements": [{"t": "fn", "expr": "sqrt(r^2-x^2)", "domain": [0, 10], "color": "accent"}, {"t": "point", "x": 6, "y": 8, "label": "(6, 8)"}], "params": [{"name": "r", "min": 5, "max": 10, "step": 1, "value": 10}]},
                                       "check": {"prompt": "If x grows, what must happen to y?", "options": ["y shrinks", "y grows", "y stays fixed"], "correctIndex": 0, "feedback": "The equation forces y to shrink as x grows."}},
                                      {"title": "Differentiate", "markdown": "Differentiate both sides with respect to time: $2x\\,x' + 2y\\,y' = 0$."}]},
            "workedExample": {"problem": "A 10 ft ladder slides down a wall. When the base is 6 ft out, it moves at 2 ft/s. How fast does the top fall?", "steps": [{"title": "Relate", "markdown": "$x^2+y^2=100$", "why": "The ladder length is fixed."}, {"title": "Differentiate", "markdown": "$2x x' + 2y y' = 0$", "why": "Both change with time."}, {"title": "Solve", "markdown": "$y' = -\\frac{x x'}{y} = -1.5$", "why": "Substitute the values."}], "answer": "$-1.5$ ft/s"},
            "guided": {"problem": "Now try one with guidance.", "steps": [num(91, 1, 5, 4), mc(92, 1)]},
            "questions": qs, "misconceptions": [{"id": "slip-0", "summary": "Mixes up the setup", "correction": "Start from the relationship, then differentiate."}, {"id": "slip-1", "summary": "Treats quantities as independent", "correction": "They are linked by the equation."}],
            "review": {"summary": f"You can now work with **{name}**.", "nextSteps": "Try a harder example."}, "sourceRefs": ref}


def activity(text):
    kind = re.search(r"ACTIVITY KIND: (\w+)", text).group(1)
    base = {"kind": kind, "title": {"explain": "Another way to see it", "example": "A fresh example", "breakdown": "Smaller pieces", "question": "Try this", "misconception": "Let us look at this closely", "intro": "A quick foundation"}[kind], "markdown": f"({kind}) Here is the idea explained a new way."}
    if "APPROACH TO USE:" in text: base["markdown"] = "Approach: " + re.search(r"APPROACH TO USE: (\S+)", text).group(1) + ". Imagine two linked gears."
    if kind in ("example", "breakdown", "intro"): base["steps"] = [{"title": "Step one", "markdown": "Name the quantities."}, {"title": "Step two", "markdown": "Link them."}, {"title": "Step three", "markdown": "Differentiate."}]
    if kind in ("misconception", "intro"): base["check"] = mc(77, 2)
    if kind == "question":
        d = int(re.search(r"DIFFICULTY: (\d)", text).group(1)); f = re.search(r"FORMAT: (\w+)", text).group(1)
        q = num(int(time.time() * 1000) % 1000, d) if f in ("numeric", "math", "fill", "free", "order", "match", "steps") else mc(int(time.time() * 1000) % 1000, d)
        base["question"] = q
    return base


def transport(payload, timeout):
    name = payload["tool_choice"]["name"] if "tool_choice" in payload else None
    text = _text(payload)
    with open(LOG, "a") as f:
        f.write(json.dumps({"tool": name, "text": text[:6000], "system": payload["system"][0]["text"][:60]}) + "\n")
    if name is None:   # plain text (OCR/scanned pdf) -- tests never rely on the fake for this
        return {"stop_reason": "end_turn", "content": [{"type": "text", "text": "[fake model: no OCR]"}]}
    if os.path.exists("/tmp/fake_delay"): time.sleep(float(open("/tmp/fake_delay").read() or 0))
    if name == "submit_plan": out = plan(text)
    elif name == "submit_lesson": out = lesson(text, re.search(r"CONCEPT: id=(\S+) \|", text).group(1))
    elif name == "submit_activity": out = activity(text)
    elif name == "submit_evaluation":
        ans = text.split("STUDENT ANSWER:\n", 1)[1].lower(); hit = [k for k in re.findall(r"- ([^\n]+)", text.split("KEY POINTS")[1].split("SAMPLE")[0]) if any(w in ans for w in k.lower().split()[:2])]
        out = {"verdict": "correct" if len(hit) >= 2 else "partial" if hit else "incorrect", "matchedKeyPoints": hit, "missingKeyPoints": [], "misconceptionId": "", "misconceptionNote": "", "feedback": "Good: that covers the main ideas." if len(hit) >= 2 else "You are on the right track. What does a rate measure?"}
    elif name == "submit_reply": out = {"reply": "Think of it as two linked quantities. What changes first? (stub tutor)", "suggestions": [{"label": "Show me an example", "kind": "example"}]}
    else: raise RuntimeError("unknown tool " + str(name))
    return {"stop_reason": "tool_use", "content": [{"type": "tool_use", "name": name, "input": out}]}


def install():
    ai.transport = transport
    os.environ.setdefault("ANTHROPIC_API_KEY", "fake-key-for-tests")
