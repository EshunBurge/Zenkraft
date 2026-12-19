"""Dispatch by detected file type. Detection looks at the bytes, not just the extension."""
import zipfile
import io

from ..http import ApiError
from . import documents, media
from .common import require_text, result, segments_from_sections

TEXT_EXT = {"txt", "md", "markdown", "csv", "tsv", "rtf"}
IMG = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "gif": "image/gif"}
AUDIO_EXT = {"mp3", "m4a", "wav", "ogg", "oga", "flac", "webm", "mp4", "mpeg", "mpga", "mov"}
LEGACY = {"doc": "Word 97-2003", "ppt": "PowerPoint 97-2003", "xls": "Excel", "pages": "Pages", "key": "Keynote", "odt": "OpenDocument", "odp": "OpenDocument"}


def detect(name, data):
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if data[:4] == b"%PDF": return "pdf"
    if data[:8] == b"\x89PNG\r\n\x1a\n" or data[:3] == b"\xff\xd8\xff" or data[:4] == b"RIFF" and data[8:12] == b"WEBP" or data[:3] == b"GIF": return "image"
    if data[:2] == b"PK":
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        except Exception:
            return "corrupt"
        if any(n.startswith("word/") for n in names): return "docx"
        if any(n.startswith("ppt/") for n in names): return "pptx"
        return "unsupported"
    if ext in AUDIO_EXT: return "audio"
    if ext in TEXT_EXT: return "text"
    if ext in LEGACY:
        raise ApiError("unsupported_type", f"{LEGACY[ext]} files (.{ext}) can't be read directly.", 415,
                       recovery="Save or export it as .docx, .pptx or PDF, then upload that.")
    if ext in ("html", "htm"): return "html"
    try:
        data[:4000].decode("utf-8"); return "text" if b"\x00" not in data[:4000] else "unsupported"
    except Exception:
        return "unsupported"


def extract_file(name, mime, data):
    if not data:
        raise ApiError("empty_file", "That file is empty.", 422, recovery="Choose a different file.")
    kind = detect(name, data)
    if kind == "pdf": return documents.pdf(data, name)
    if kind == "docx": return documents.docx(data, name)
    if kind == "pptx": return documents.pptx(data, name)
    if kind == "image":
        m = mime if mime in ("image/png", "image/jpeg", "image/webp", "image/gif") else ("image/png" if data[:4] == b"\x89PNG" else "image/jpeg")
        return media.image(data, name, m)
    if kind == "audio": return media.audio(data, name, mime)
    if kind == "html":
        from .web import html_to_sections
        t, secs = html_to_sections(data)
        segs = segments_from_sections([(h, x, {"section": h}) for h, x in secs])
        require_text(segs, "this page", "Paste the text instead.")
        return result(t or name, "html", segs)
    if kind == "text":
        text = data.decode("utf-8", "replace") if data[:3] != b"\xef\xbb\xbf" else data[3:].decode("utf-8", "replace")
        segs = segments_from_sections([(name, text, {"file": name})])
        require_text(segs, "this file", "Check that the file contains text.")
        return result(name.rsplit(".", 1)[0], "text", segs)
    if kind == "corrupt":
        raise ApiError("corrupt_file", "That file could not be opened.", 422, recovery="Try re-exporting it.")
    raise ApiError("unsupported_type", "That file type isn't supported yet.", 415,
                   recovery="Supported: PDF, Word (.docx), PowerPoint (.pptx), images, text/markdown, audio/video, web links and YouTube links.")
