import re
from ..http import ApiError

MAX_SEGMENT = 1400


def split_text(text, max_chars=MAX_SEGMENT):
    """Splits on paragraph boundaries into segments of at most ~max_chars."""
    text = re.sub(r"[ \t]+\n", "\n", text.replace("\r", "")).strip()
    paras, out, cur = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()], [], ""
    for p in paras:
        while len(p) > max_chars:  # very long paragraph: cut at a sentence end if possible
            cut = max(p.rfind(". ", 0, max_chars), p.rfind("\n", 0, max_chars))
            cut = cut + 1 if cut > max_chars // 3 else max_chars
            if cur: out.append(cur); cur = ""
            out.append(p[:cut].strip()); p = p[cut:].strip()
        if len(cur) + len(p) + 2 > max_chars and cur:
            out.append(cur); cur = p
        else:
            cur = (cur + "\n\n" + p) if cur else p
    if cur:
        out.append(cur)
    return [s for s in out if s.strip()]


def segments_from_sections(sections):
    """sections: [(label, text, locator_dict)] -> flat segment list, each <= MAX_SEGMENT."""
    segs = []
    for label, text, loc in sections:
        parts = split_text(text)
        for i, p in enumerate(parts):
            segs.append({"label": label if len(parts) == 1 else f"{label} ({i + 1}/{len(parts)})", "locator": loc, "text": p})
    return segs


def result(title, kind, segments, warnings=None, **extra):
    chars = sum(len(s["text"]) for s in segments)
    return {"title": title, "kind": kind, "segments": segments, "warnings": warnings or [],
            "stats": {"segments": len(segments), "chars": chars, "words": sum(len(s["text"].split()) for s in segments)}, **extra}


def require_text(segments, what, recovery):
    if sum(len(s["text"].strip()) for s in segments) < 20:
        raise ApiError("no_text_found", f"No readable text was found in {what}.", 422, recovery=recovery)
