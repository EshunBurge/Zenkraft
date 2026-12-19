from .. import ai, prompts, schemas
from ..http import ApiError, Req, Res


def handle(req: Req):
    b = req.json()
    q, answer = b.get("question") or {}, str(b.get("answer", "")).strip()[:4000]
    rub = q.get("rubric") or {}
    if not answer:
        raise ApiError("empty_answer", "Write an answer first.", 400)
    if not rub.get("keyPoints"):
        raise ApiError("bad_request", "This question has no rubric to check against.", 400)
    miscs = "\n".join(f"- {m.get('id')}: {m.get('summary')}" for m in (q.get("misconceptions") or [])[:8]) or "- none listed"
    text = (f"QUESTION: {q.get('prompt', '')}\nKEY POINTS (all needed for 'correct'):\n" + "\n".join(f"- {k}" for k in rub["keyPoints"][:8]) +
            f"\nSAMPLE ANSWER: {rub.get('sampleAnswer', '')}\nKNOWN MISCONCEPTIONS:\n{miscs}\nATTEMPT: {int(b.get('attempt', 1))}\n\nSTUDENT ANSWER:\n{answer}")
    out = ai.call_structured(system=prompts.CHECK, user_blocks=[ai.text_block(text)], tool_name="submit_evaluation", tool_description="Submit the evaluation.",
                             schema=schemas.CHECK_RESULT, max_tokens=1200, temperature=0.1, fast=True)
    known = {m.get("id") for m in (q.get("misconceptions") or [])}
    if out.get("misconceptionId") and out["misconceptionId"] not in known:
        out["misconceptionNote"] = out.get("misconceptionNote") or out["misconceptionId"]
        out["misconceptionId"] = ""
    out["ok"] = True
    return Res(200, out)
