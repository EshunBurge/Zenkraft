import re

from .. import ai, prompts, schemas
from ..grounding import clean_refs, format_materials, index_chunks
from ..http import ApiError, Req, Res

BUDGET_CHARS = 320_000
KEBAB = re.compile(r"[^a-z0-9-]+")


def kebab(s, fallback="item"):
    return KEBAB.sub("-", str(s).lower()).strip("-")[:48] or fallback


def prefs_text(p):
    p = p or {}
    lines = []
    for k, label in [("level", "Current understanding"), ("depth", "Desired depth"), ("style", "Preferred explanation style"),
                     ("sessionSize", "Material per session"), ("difficulties", "Areas of difficulty"),
                     ("practiceFormats", "Preferred practice formats"), ("assessmentDate", "Assessment date")]:
        v = p.get(k)
        if v:
            lines.append(f"- {label}: {', '.join(v) if isinstance(v, list) else v}")
    return "\n".join(lines) or "- (none given)"


def validate_plan(out, idx, existing_ids=()):
    """Repairs structure the schema cannot express: ids, prerequisite graph (no cycles, no unknowns), lesson coverage, source refs."""
    warnings = []
    cmap, order = {}, []
    for c in out["concepts"]:
        cid = kebab(c["id"], "concept")
        base, n = cid, 2
        while cid in cmap or cid in existing_ids:
            cid, n = f"{base}-{n}", n + 1
        cmap[c["id"]] = cid
        c["id"] = cid
        order.append(c)
    known = {c["id"] for c in order} | set(existing_ids)
    remap = lambda x: cmap.get(x, kebab(x)) if x else x
    for c in order:
        c["prerequisites"] = [p for p in dict.fromkeys(remap(p) for p in c["prerequisites"]) if p in known and p != c["id"]]
        for m in c.get("misconceptions", []):
            m["id"] = kebab(m["id"], "misc")
            if m.get("prerequisiteConceptId"):
                m["prerequisiteConceptId"] = remap(m["prerequisiteConceptId"])
                if m["prerequisiteConceptId"] not in known or m["prerequisiteConceptId"] == c["id"]:
                    m.pop("prerequisiteConceptId")
        c["sourceRefs"] = clean_refs(c.get("sourceRefs"), idx, warnings, f"for '{c['name']}'")
    # break cycles: drop the edge that closes a loop
    state = {}
    def dfs(cid, byid):
        state[cid] = 1
        for p in list(byid[cid]["prerequisites"]):
            if p not in byid:
                continue
            if state.get(p) == 1:
                byid[cid]["prerequisites"].remove(p); warnings.append(f"Removed a circular prerequisite between '{byid[cid]['name']}' and '{byid[p]['name']}'.")
            elif state.get(p) is None:
                dfs(p, byid)
        state[cid] = 2
    byid = {c["id"]: c for c in order}
    for cid in byid:
        if state.get(cid) is None:
            dfs(cid, byid)
    # units and lessons
    used, uids, lids = set(), set(), set()
    for u in out["units"]:
        u["id"] = kebab(u["id"], "unit")
        while u["id"] in uids: u["id"] += "-x"
        uids.add(u["id"])
        keep = []
        for l in u["lessons"]:
            l["id"] = kebab(l["id"], "lesson")
            while l["id"] in lids: l["id"] += "-x"
            lids.add(l["id"])
            l["conceptIds"] = [x for x in dict.fromkeys(remap(x) for x in l["conceptIds"]) if x in byid]
            if l["conceptIds"]:
                used.update(l["conceptIds"]); keep.append(l)
        u["lessons"] = keep
    out["units"] = [u for u in out["units"] if u["lessons"]]
    orphans = [c for c in order if c["id"] not in used]
    if orphans:  # every concept must be teachable
        out["units"].append({"id": "more-topics", "title": "More topics", "summary": "Additional ideas from your materials.",
                             "lessons": [{"id": kebab("lesson-" + c["id"]), "title": c["name"], "objective": c["description"][:300], "conceptIds": [c["id"]]} for c in orphans]})
        warnings.append(f"{len(orphans)} concept(s) were not assigned to a lesson and were added at the end.")
    # lesson order vs prerequisites (report, do not silently reshuffle the student's plan)
    seen = set(existing_ids)
    for u in out["units"]:
        for l in u["lessons"]:
            for cid in l["conceptIds"]:
                late = [p for p in byid[cid]["prerequisites"] if p not in seen and p not in l["conceptIds"]]
                if late:
                    warnings.append(f"'{l['title']}' builds on ideas that come later in the plan; the tutor will revisit them as needed.")
            seen.update(l["conceptIds"])
    out["warnings"] = warnings
    return out


def handle(req: Req):
    b = req.json()
    prompt = str(b.get("prompt", "")).strip()[:4000]
    materials = [m for m in (b.get("materials") or [])[:25] if isinstance(m, dict)]
    if not prompt and not materials:
        raise ApiError("empty_request", "Tell Zenkraft what you want to learn, or add some material.", 400)
    mode = b.get("mode", "new")
    existing = b.get("existing") or {}
    material_text, truncated = format_materials(materials, BUDGET_CHARS)
    idx = index_chunks(materials)
    blocks = []
    if materials:
        blocks.append(ai.text_block("STUDY MATERIALS (read carefully; cite only these chunk ids)\n\n" + material_text))
    req_text = f"STUDENT REQUEST:\n{prompt or '(No written request; build a plan from the materials.)'}\n\nPREFERENCES:\n{prefs_text(b.get('preferences'))}\n"
    if not materials:
        req_text += "\nNo materials were provided. Build the plan from well-established knowledge of the subject and leave sourceRefs empty.\n"
    if mode == "extend":
        req_text += ("\nEXTEND an existing plan. Return ONLY new units/concepts that the new materials add. Existing concepts you may use as prerequisites:\n" +
                     "\n".join(f"- {c['id']}: {c['name']}" for c in existing.get("concepts", [])[:80]) + "\nDo not repeat existing concepts.\n")
    blocks.append(ai.text_block(req_text))
    existing_ids = {c["id"] for c in existing.get("concepts", [])} if mode == "extend" else set()
    out = ai.call_structured(system=prompts.PLAN, user_blocks=blocks, tool_name="submit_plan", tool_description="Submit the learning plan.",
                             schema=schemas.PLAN, max_tokens=7000, temperature=0.2,
                             validate=lambda o: validate_plan(o, idx, existing_ids), cache_user_prefix=1 if materials else 0)
    if truncated:
        out["warnings"].append("Some of your material was very long, so only the beginning of each part was used to build the outline.")
    out["ok"] = True
    return Res(200, out)
