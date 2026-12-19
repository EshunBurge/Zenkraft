"""Keeps generated content tied to what the learner actually uploaded."""
import re


def norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", (s or "").lower())).strip()


def quote_supported(quote, text):
    """A quote counts as supported if it appears (ignoring case/punctuation) or nearly all of its words appear in order-agnostic form."""
    q, t = norm(quote), norm(text)
    if len(q) < 8:
        return False
    if q in t:
        return True
    qw = q.split()
    tw = set(t.split())
    return len(qw) >= 5 and sum(1 for w in qw if w in tw) / len(qw) >= 0.9


def index_chunks(materials):
    """materials: [{id,name,kind,chunks:[{id,label,text}]}] -> {chunkId: {text,label,material}}"""
    out = {}
    for m in materials or []:
        for c in m.get("chunks", []):
            out[c["id"]] = {"text": c.get("text", ""), "label": c.get("label", ""), "material": m.get("name", m.get("id", ""))}
    return out


def clean_refs(refs, idx, warnings, where=""):
    """Drops references to chunks that do not exist and marks whether each quote was verified in its chunk."""
    out = []
    for r in refs or []:
        cid = r.get("chunkId")
        if cid not in idx:
            warnings.append(f"Dropped a source reference to unknown material {where}".strip())
            continue
        ref = {"chunkId": cid, "label": idx[cid]["label"], "material": idx[cid]["material"]}
        if r.get("quote"):
            ok = quote_supported(r["quote"], idx[cid]["text"])
            ref["quote"], ref["verified"] = (r["quote"] if ok else None), ok
            if not ok:
                warnings.append(f"A quoted passage could not be found in {idx[cid]['label'] or cid} and was removed {where}".strip())
        out.append(ref)
    return out


def format_materials(materials, budget_chars):
    """Renders materials with [[chunkId]] markers; shrinks proportionally when over budget and reports what was cut."""
    total = sum(len(c.get("text", "")) for m in materials for c in m.get("chunks", []))
    scale = min(1.0, budget_chars / total) if total else 1.0
    parts, truncated = [], total > budget_chars
    for m in materials:
        parts.append(f"### MATERIAL {m.get('id')}: {m.get('name')} ({m.get('kind', 'document')})")
        for c in m.get("chunks", []):
            t = c.get("text", "")
            if scale < 1.0:
                t = t[: max(200, int(len(t) * scale))]
            parts.append(f"[[{c['id']}]] ({c.get('label', '')})\n{t}")
    return "\n\n".join(parts), truncated
