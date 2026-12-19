import base64
import binascii
import os
import urllib.error
import urllib.parse
import urllib.request

from ..extract import extract_file, web
from ..extract.common import require_text, result, segments_from_sections
from ..http import ApiError, Req, Res

MAX_STORAGE = 24_000_000


def _from_storage(b, uid, req):
    """Large files go browser -> Firebase Storage, then the server reads them with the learner's own token, so the storage rules stay in charge."""
    bucket, path = str(b.get("bucket", "")), str(b.get("path", ""))
    if not bucket or not path or ".." in path or (not path.startswith(f"users/{uid}/") and os.environ.get("ZENKRAFT_AUTH_MODE") != "dev"):
        raise ApiError("forbidden_path", "That file location is not allowed.", 403)
    token = req.headers.get("authorization", "")[7:]
    base = os.environ.get("STORAGE_REST_BASE", "https://firebasestorage.googleapis.com")
    url = f"{base}/v0/b/{urllib.parse.quote(bucket, safe='')}/o/{urllib.parse.quote(path, safe='')}?alt=media"
    try:
        r = urllib.request.Request(url, headers={"Authorization": "Firebase " + token})
        with urllib.request.urlopen(r, timeout=25) as resp:
            data = resp.read(MAX_STORAGE + 1)
    except urllib.error.HTTPError as e:
        raise ApiError("storage_read_failed", "The uploaded file could not be read from storage.", 502, retryable=e.code >= 500,
                       recovery="Upload it again. If this keeps happening, check the Storage rules and bucket name.")
    except Exception:
        raise ApiError("storage_read_failed", "The uploaded file could not be read from storage.", 502, retryable=True, recovery="Upload it again.")
    if len(data) > MAX_STORAGE:
        raise ApiError("too_large", "That file is larger than 24 MB.", 413, recovery="Upload a smaller file or split it.")
    return data


def handle(req: Req):
    b = req.json()
    kind = b.get("kind")
    name = str(b.get("name") or "upload")[:160]
    if kind == "file":
        try:
            data = base64.b64decode(b.get("data", ""), validate=True)
        except (binascii.Error, ValueError):
            raise ApiError("bad_request", "The file data was not valid.", 400)
        res = extract_file(name, str(b.get("mime", "")), data)
    elif kind == "storage":
        res = extract_file(name, str(b.get("mime", "")), _from_storage(b, req.uid, req))
    elif kind == "url":
        res = web.url_page(str(b.get("url", "")).strip())
    elif kind == "youtube":
        res = web.youtube(str(b.get("url", "")).strip())
    elif kind == "text":
        text = str(b.get("text", ""))[:400_000]
        segs = segments_from_sections([(name, text, {"file": name})])
        require_text(segs, "that text", "Paste some text.")
        res = result(name, "text", segs)
    else:
        raise ApiError("bad_request", "Unknown source type.", 400)
    return Res(200, {"ok": True, "result": res})
