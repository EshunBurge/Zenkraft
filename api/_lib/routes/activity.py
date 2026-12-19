from .. import ai, prompts, schemas
from ..grounding import index_chunks
from ..http import ApiError, Req, Res
from .lesson import chunk_text, learner_text

APPROACHES = {"visual", "analogy", "stepwise", "example-first", "formal", "plain"}
KINDS = {"explain", "example", "breakdown", "question", "misconception", "intro"}


def validate_activity(out, kind, expect_question):
    problems = []
    if out["kind"] != kind:
        out["kind"] = kind
    if out.get("diagram"):
        schemas.check_diagram(out["diagram"], "activity", problems)
    if out.get("question"):
        schemas.check_question(out["question"], "question", problems)
    if out.get("check"):
        schemas.check_question(out["check"], "check", problems)
    if expect_question and not out.get("question"):
        problems.append("a 'question' object is required for this activity")
    if kind == "breakdown" and len(out.get("steps", [])) < 3:
        problems.append("a breakdown needs at least 3 steps")
    if out["markdown"].count("$") % 2:
        problems.append("unbalanced $ in markdown")
    if problems:
        raise ValueError("\n".join(problems))
    return out


def handle(req: Req):
    b = req.json()
    kind = b.get("kind")
    if kind not in KINDS:
        raise ApiError("bad_request", "Unknown activity kind.", 400)
    c = b.get("concept") or {}
    if not c.get("id") or not c.get("name"):
        raise ApiError("bad_request", "A concept is required.", 400)
    chunks = [x for x in (b.get("chunks") or []) if isinstance(x, dict) and x.get("id")]
    q = b.get("question") or {}
    lines = [f"ACTIVITY KIND: {kind}", f"CONCEPT: id={c['id']} | {c['name']} | {c.get('description', '')}"]
    if kind == "explain":
        ap = b.get("approach") if b.get("approach") in APPROACHES else "plain"
        lines.append(f"APPROACH TO USE: {ap}")
        lines.append("PREVIOUS EXPLANATIONS (do not repeat these): " + (", ".join(f"{e.get('approach')}: {e.get('title')}" for e in b.get("previousExplanations", [])[:8]) or "none"))
    if kind == "question":
        lines += [f"DIFFICULTY: {int(b.get('difficulty', 2))}", f"FORMAT: {b.get('format', 'mc')}", f"SCAFFOLD: {int(b.get('scaffold', 0))}",
                  "AVOID these prompts: " + " || ".join(str(p)[:140] for p in b.get("avoidPrompts", [])[:10])]
    if kind == "misconception":
        m = b.get("misconception") or {}
        lines.append(f"MISCONCEPTION: {m.get('id')}: {m.get('summary')}")
    if kind == "intro":
        lines.append(f"This is a prerequisite of '{b.get('forConcept', {}).get('name', 'the original concept')}', which the student will return to afterwards.")
    if q.get("prompt"):
        lines.append(f"CURRENT QUESTION (student is working on it): {q['prompt']}" + (f"\nSTUDENT'S LAST ANSWER: {q['studentAnswer']}" if q.get("studentAnswer") else ""))
    lines.append("STUDENT:\n" + learner_text(b.get("learner")))
    blocks = []
    if chunks:
        blocks.append(ai.text_block("RELEVANT EXCERPTS FROM THE STUDENT'S MATERIALS\n\n" + chunk_text(chunks)))
    blocks.append(ai.text_block("\n".join(lines)))
    out = ai.call_structured(system=prompts.ACTIVITY, user_blocks=blocks, tool_name="submit_activity", tool_description="Submit the activity content.",
                             schema=schemas.ACTIVITY, max_tokens=5000, temperature=0.5,
                             validate=lambda o: validate_activity(o, kind, kind == "question"))
    out["ok"] = True
    return Res(200, out)
