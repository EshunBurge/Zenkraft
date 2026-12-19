from .. import ai, prompts, schemas
from ..grounding import index_chunks
from ..http import ApiError, Req, Res


def chunk_text(chunks):
    return "\n\n".join(f"[[{c['id']}]] ({c.get('label', '')})\n{c.get('text', '')[:1600]}" for c in chunks[:10])


def learner_text(l, prefs=None):
    l = {**(prefs or {}), **(l or {})}
    out = []
    for k, label in [("level", "Current understanding"), ("style", "Preferred explanation style"), ("depth", "Depth"), ("difficulties", "Stated difficulties"),
                     ("practiceFormats", "Preferred practice formats")]:
        if l.get(k):
            out.append(f"- {label}: {', '.join(l[k]) if isinstance(l[k], list) else l[k]}")
    return "\n".join(out) or "- (no preferences given)"


def handle(req: Req):
    b = req.json()
    c = b.get("concept") or {}
    if not c.get("id") or not c.get("name"):
        raise ApiError("bad_request", "A concept is required.", 400)
    chunks = [x for x in (b.get("chunks") or []) if isinstance(x, dict) and x.get("id")]
    idx = index_chunks([{"id": "m", "name": "materials", "chunks": chunks}])
    blocks = []
    if chunks:
        blocks.append(ai.text_block("RELEVANT EXCERPTS FROM THE STUDENT'S MATERIALS (cite only these chunk ids)\n\n" + chunk_text(chunks)))
    prereq = "\n".join(f"- {p.get('id')}: {p.get('name')}" for p in c.get("prerequisites", [])) or "- none"
    miscs = "\n".join(f"- {m.get('id')}: {m.get('summary')}" + (f" (often from prerequisite {m['prerequisiteConceptId']})" if m.get("prerequisiteConceptId") else "") for m in c.get("misconceptions", [])) or "- none listed; identify the real ones"
    blocks.append(ai.text_block(
        f"COURSE: {b.get('planTitle', '')} ({b.get('subject', '')})\nLESSON OBJECTIVE: {b.get('objective', '')}\n"
        f"CONCEPT: id={c['id']} | {c['name']}\nDESCRIPTION: {c.get('description', '')}\nPREREQUISITES:\n{prereq}\nKNOWN MISCONCEPTIONS (reuse these ids where they fit):\n{miscs}\n\n"
        f"STUDENT:\n{learner_text(b.get('learner'), b.get('preferences'))}\n"
        + ("" if chunks else "\nNo excerpts were provided: write from well-established knowledge and leave sourceRefs empty.\n")
        + (f"\nFix these problems from the previous attempt: {b['feedback']}\n" if b.get("feedback") else "")))
    out = ai.call_structured(system=prompts.CONCEPT, user_blocks=blocks, tool_name="submit_lesson", tool_description="Submit the lesson content for this concept.",
                             schema=schemas.CONCEPT_CONTENT, max_tokens=14000, temperature=0.4,
                             validate=lambda o: schemas.validate_concept(o, c["id"], idx), cache_user_prefix=1 if chunks else 0)
    out["ok"] = True
    return Res(200, out)
