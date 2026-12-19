from .. import ai, prompts, schemas
from ..http import ApiError, Req, Res
from .lesson import chunk_text


def handle(req: Req):
    b = req.json()
    msgs = [m for m in (b.get("messages") or []) if isinstance(m, dict) and m.get("role") in ("user", "assistant") and str(m.get("content", "")).strip()][-12:]
    if not msgs or msgs[-1]["role"] != "user":
        raise ApiError("bad_request", "Ask a question first.", 400)
    ctx = b.get("context") or {}
    q = ctx.get("question") or {}
    lines = [f"COURSE: {ctx.get('planTitle', '')}", f"CURRENT OBJECTIVE: {ctx.get('objective', '')}", f"CURRENT CONCEPT: {(ctx.get('concept') or {}).get('name', '')}"]
    if q.get("prompt"):
        lines.append(f"CURRENT QUESTION: {q['prompt']}\nanswerRevealed: {bool(q.get('answerRevealed'))}" + (f"\nCORRECT ANSWER (only share if revealed): {q.get('correctAnswer')}" if q.get("answerRevealed") else ""))
    if ctx.get("recentResponses"):
        lines.append("RECENT RESPONSES: " + "; ".join(f"{'correct' if r.get('correct') else 'not yet'}" + (f" (hints {r['hints']})" if r.get("hints") else "") + (f" [{r['misconception']}]" if r.get("misconception") else "") for r in ctx["recentResponses"][-6:]))
    if ctx.get("explanationsGiven"):
        lines.append("ALREADY EXPLAINED: " + ", ".join(str(e) for e in ctx["explanationsGiven"][-6:]))
    if ctx.get("mastery"):
        lines.append("UNDERSTANDING SO FAR: " + str(ctx["mastery"])[:400])
    chunks = [x for x in (b.get("chunks") or []) if isinstance(x, dict) and x.get("id")]
    context_block = "\n".join(lines) + ("\n\nRETRIEVED EXCERPTS FROM THE STUDENT'S MATERIALS:\n" + chunk_text(chunks) if chunks else "")
    # Conversation is sent as one transcript so the structured-output call keeps a single user turn.
    convo = "\n".join(f"{'STUDENT' if m['role'] == 'user' else 'TUTOR'}: {str(m['content'])[:1500]}" for m in msgs)
    out = ai.call_structured(system=prompts.TUTOR, user_blocks=[ai.text_block("LESSON CONTEXT\n" + context_block), ai.text_block("CONVERSATION\n" + convo + "\n\nWrite the tutor's next reply.")],
                             tool_name="submit_reply", tool_description="Submit the tutor reply.", schema=schemas.TUTOR_REPLY, max_tokens=1500, temperature=0.4, fast=True)
    if (ctx.get("question") or {}).get("prompt") and not q.get("answerRevealed") and q.get("correctAnswer") and str(q["correctAnswer"]).strip().lower() in out["reply"].lower() and len(str(q["correctAnswer"]).strip()) > 3:
        out["reply"] += "\n\n(Try the next step yourself first. I can walk through it with you if you'd like.)"
    out["ok"] = True
    return Res(200, out)
