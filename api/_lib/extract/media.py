"""Images (OCR) and audio/video (speech-to-text)."""
import base64
import io
import mimetypes
import os
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
import uuid
import json

from ..http import ApiError
from .common import require_text, result, segments_from_sections

OCR_PROMPT = ("Transcribe all text in this image exactly as written, in reading order. Write mathematics and chemical formulas in LaTeX between $...$ "
              "(for example $\\frac{dy}{dx}$ or $\\mathrm{H_2O}$). Keep tables as lines with ' | ' between cells. Describe each diagram or graph in one line as "
              "[Figure: ...] including any labels and numbers it shows. Do not explain, solve, or add anything that is not in the image. Write [illegible] for anything you cannot read.")


def _tesseract(data):
    exe = shutil.which("tesseract")
    if not exe:
        return None
    from PIL import Image, ImageOps
    im = Image.open(io.BytesIO(data)).convert("L")
    if max(im.size) < 1600:
        f = 1600 / max(im.size); im = im.resize((int(im.width * f), int(im.height * f)))
    im = ImageOps.autocontrast(im)
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "in.png"); im.save(p)
        out = subprocess.run([exe, p, "stdout", "-l", "eng", "--psm", "6"], capture_output=True, text=True, timeout=45)
    return out.stdout.strip()


def image(data, name, mime):
    from .. import ai
    if len(data) > 5_000_000:
        raise ApiError("too_large", "That image is larger than 5 MB.", 413, recovery="Resize or crop the image, then upload it again.")
    order = os.environ.get("OCR_PROVIDER", "auto")
    text, provider, warns = "", None, []
    if order in ("auto", "model") and ai.configured():
        text = ai.call_text(system="You are a precise OCR engine.", user_blocks=[
            {"type": "image", "source": {"type": "base64", "media_type": mime, "data": base64.b64encode(data).decode()}},
            {"type": "text", "text": OCR_PROMPT}], max_tokens=4000, fast=True)
        provider = "model"
        warns.append("Text was read from the image with AI vision. Check equations and numbers for small errors.")
    elif order in ("auto", "tesseract") and shutil.which("tesseract"):
        text, provider = _tesseract(data) or "", "tesseract"
        warns.append("Text was read with basic OCR. Handwriting, equations and diagrams may be read poorly.")
    else:
        raise ApiError("ocr_unavailable", "Reading text from images is not set up on the server.", 503,
                       recovery="Type or paste the text from the image, or ask the admin to set ANTHROPIC_API_KEY (AI vision) or install Tesseract.")
    segs = segments_from_sections([("Image", text, {"image": True})]) if text else []
    require_text(segs, "that image", "Try a sharper, well-lit photo, or type the text.")
    return result(name.rsplit(".", 1)[0], "image", segs, warns, ocr=provider)


def audio(data, name, mime):
    key, base = os.environ.get("STT_API_KEY") or os.environ.get("OPENAI_API_KEY"), os.environ.get("STT_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    if not key:
        raise ApiError("stt_not_configured", "Transcribing audio or video is not set up on the server.", 503,
                       recovery="Paste a transcript instead, or ask the admin to set OPENAI_API_KEY (or STT_API_KEY / STT_BASE_URL).")
    if len(data) > 24_000_000:
        raise ApiError("too_large", "Audio and video files must be under 24 MB.", 413, recovery="Upload a shorter clip or extract just the audio.")
    boundary = uuid.uuid4().hex
    def part(n, v, fn=None, ct=None):
        h = f'--{boundary}\r\nContent-Disposition: form-data; name="{n}"' + (f'; filename="{fn}"' if fn else "") + "\r\n"
        if ct: h += f"Content-Type: {ct}\r\n"
        return h.encode() + b"\r\n" + (v if isinstance(v, bytes) else str(v).encode()) + b"\r\n"
    safe = "".join(c for c in name if c.isalnum() or c in "._-") or "audio"
    body = part("model", os.environ.get("STT_MODEL", "whisper-1")) + part("response_format", "verbose_json") + part("file", data, safe, mime or "application/octet-stream") + f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(base + "/audio/transcriptions", data=body, method="POST",
                                 headers={"Authorization": "Bearer " + key, "Content-Type": "multipart/form-data; boundary=" + boundary})
    try:
        with urllib.request.urlopen(req, timeout=55) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise ApiError("transcription_failed", f"The transcription service returned an error ({e.code}).", 502, retryable=e.code >= 500, recovery="Try again, or paste a transcript.")
    except Exception:
        raise ApiError("transcription_failed", "The transcription service could not be reached.", 502, retryable=True, recovery="Try again, or paste a transcript.")
    def stamp(sec):
        sec = int(sec); return f"{sec // 60}:{sec % 60:02d}"
    sections, buf, start, end = [], "", 0, 0
    for sg in res.get("segments") or [{"start": 0, "end": 0, "text": res.get("text", "")}]:
        if not buf: start = sg["start"]
        buf += " " + sg["text"].strip(); end = sg["end"]
        if end - start >= 45:
            sections.append((f"{stamp(start)}–{stamp(end)}", buf.strip(), {"start": int(start), "end": int(end)})); buf = ""
    if buf.strip():
        sections.append((f"{stamp(start)}–{stamp(end)}", buf.strip(), {"start": int(start), "end": int(end)}))
    segs = segments_from_sections(sections)
    require_text(segs, "that recording", "Check that the file has audible speech, or paste a transcript.")
    return result(name.rsplit(".", 1)[0], "audio", segs, ["Transcribed automatically; technical terms may contain mistakes."])
