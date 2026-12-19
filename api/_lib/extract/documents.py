"""PDF, Word and PowerPoint text extraction. Everything returned is text that was actually read from the file;
anything that could not be read (scanned pages, embedded pictures) is reported in `warnings`, never silently skipped."""
import base64
import io

from ..http import ApiError
from .common import require_text, result, segments_from_sections

MAX_PAGES = int(__import__("os").environ.get("ZENKRAFT_MAX_PDF_PAGES", 300))


def pdf(data, name):
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError
    try:
        r = PdfReader(io.BytesIO(data))
        if r.is_encrypted and not r.decrypt(""):
            raise ApiError("encrypted_pdf", "This PDF is password-protected.", 422, recovery="Remove the password (print to a new PDF), then upload it again.")
        n = len(r.pages)
    except ApiError:
        raise
    except (PdfReadError, Exception) as e:
        raise ApiError("corrupt_file", "This PDF could not be opened. It may be damaged.", 422, recovery="Try re-exporting it, or upload photos of the pages instead.")
    warnings, sections, empty, images = [], [], [], 0
    for i, page in enumerate(r.pages[:MAX_PAGES]):
        try:
            t = (page.extract_text() or "").strip()
        except Exception:
            t = ""
        try:
            images += len(page.images)
        except Exception:
            pass
        if len(t) < 20:
            empty.append(i + 1)
        else:
            sections.append((f"p.{i + 1}", t, {"page": i + 1}))
    if n > MAX_PAGES:
        warnings.append(f"Only the first {MAX_PAGES} of {n} pages were read.")
    if len(empty) == min(n, MAX_PAGES):
        return _scanned_pdf(data, name, n)
    if empty:
        shown = ", ".join(map(str, empty[:12])) + ("…" if len(empty) > 12 else "")
        warnings.append(f"{len(empty)} page(s) had no selectable text (likely scans or pictures) and were not read: {shown}. Upload those pages as images to read them.")
    if images:
        warnings.append(f"{images} embedded picture(s) were not analyzed; only text was read.")
    title = (r.metadata.title if r.metadata and r.metadata.title else None) or name.rsplit(".", 1)[0]
    return result(title, "pdf", segments_from_sections(sections), warnings, pages=n)


def _scanned_pdf(data, name, n):
    """No text layer anywhere: ask the vision model to transcribe the PDF itself. Needs the AI key."""
    from .. import ai
    if not ai.configured() or len(data) > 24_000_000 or n > 100:
        raise ApiError("no_text_found", "This PDF has no selectable text (it looks scanned).", 422,
                       recovery="Upload the pages as images, paste the text, or use a PDF with selectable text." if ai.configured() else
                       "Scanned PDFs need the server's AI key for reading. Paste the text, or ask the admin to add ANTHROPIC_API_KEY.")
    text = ai.call_text(
        system="You transcribe scanned documents exactly. Output plain text. Write mathematics in LaTeX between $...$. "
               "Before each page's text write a line '=== PAGE N ==='. Describe diagrams in one line as [Figure: ...]. Never add commentary or guess unreadable words (write [illegible]).",
        user_blocks=[{"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": base64.b64encode(data).decode()}},
                     {"type": "text", "text": "Transcribe every page."}], max_tokens=12000, fast=True)
    import re
    sections = []
    parts = re.split(r"=== PAGE (\d+) ===", text)
    for i in range(1, len(parts) - 1, 2):
        if parts[i + 1].strip():
            sections.append((f"p.{parts[i]}", parts[i + 1].strip(), {"page": int(parts[i])}))
    segs = segments_from_sections(sections or [("p.1", text, {"page": 1})])
    require_text(segs, "this scanned PDF", "Upload clearer images of the pages.")
    return result(name.rsplit(".", 1)[0], "pdf", segs, ["This PDF was scanned, so its text was transcribed by AI vision and may contain small errors."], pages=n, ocr="model")


def docx(data, name):
    import docx as D
    try:
        d = D.Document(io.BytesIO(data))
    except Exception:
        raise ApiError("corrupt_file", "This Word file could not be opened.", 422, recovery="Open it in Word and save it again as .docx, or export it as PDF.")
    from docx.oxml.ns import qn
    heading, buf, sections, order = "Start", [], [], 0

    def flush():
        nonlocal buf, order
        if "".join(buf).strip():
            order += 1
            sections.append((heading if heading != "Start" else f"Part {order}", "\n\n".join(buf), {"section": heading}))
        buf = []

    def para_text(p):
        return "".join(t.text or "" for t in p._p.iter() if t.tag in (qn("w:t"), "{http://schemas.openxmlformats.org/officeDocument/2006/math}t")).strip()

    from docx.table import Table
    from docx.text.paragraph import Paragraph
    for el in d.element.body.iterchildren():
        if el.tag == qn("w:p"):
            p = Paragraph(el, d)
            t = para_text(p)
            if not t:
                continue
            if (p.style.name or "").lower().startswith(("heading", "title")):
                flush(); heading = t[:80]
            buf.append(t)
        elif el.tag == qn("w:tbl"):
            rows = [" | ".join(c.text.strip() for c in row.cells) for row in Table(el, d).rows]
            buf.append("\n".join(r for r in rows if r.strip(" |")))
    flush()
    warnings = []
    pics = len(d.inline_shapes)
    if pics:
        warnings.append(f"{pics} embedded picture(s) were not analyzed; only text was read.")
    segs = segments_from_sections(sections)
    require_text(segs, "this document", "Paste the text instead, or export the document as PDF.")
    title = (d.core_properties.title or "").strip() or name.rsplit(".", 1)[0]
    return result(title, "docx", segs, warnings)


def pptx(data, name):
    from pptx import Presentation
    try:
        prs = Presentation(io.BytesIO(data))
    except Exception:
        raise ApiError("corrupt_file", "This presentation could not be opened.", 422, recovery="Save it again as .pptx, or export it as PDF.")
    sections, pics = [], 0

    def walk(shapes, out):
        nonlocal pics
        for sh in shapes:
            if sh.shape_type == 6:  # group
                walk(sh.shapes, out); continue
            if sh.shape_type == 13:
                pics += 1
            if getattr(sh, "has_text_frame", False) and sh.has_text_frame:
                t = "\n".join(p.text.strip() for p in sh.text_frame.paragraphs if p.text.strip())
                if t: out.append(t)
            if getattr(sh, "has_table", False) and sh.has_table:
                out.append("\n".join(" | ".join(c.text.strip() for c in r.cells) for r in sh.table.rows))

    for i, slide in enumerate(prs.slides, 1):
        parts = []
        walk(slide.shapes, parts)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            nt = slide.notes_slide.notes_text_frame.text.strip()
            if nt: parts.append("Speaker notes: " + nt)
        if parts:
            sections.append((f"Slide {i}", "\n\n".join(parts), {"slide": i}))
    segs = segments_from_sections(sections)
    require_text(segs, "this presentation", "Export the slides as PDF or paste the text.")
    warnings = [f"{pics} picture(s) on slides were not analyzed; only text was read."] if pics else []
    return result(name.rsplit(".", 1)[0], "pptx", segs, warnings, pages=len(prs.slides))
