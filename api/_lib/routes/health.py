import os
import shutil

from .. import ai
from ..http import Req, Res, allowed_origins


def handle(req: Req):
    mode = os.environ.get("ZENKRAFT_AUTH_MODE", "firebase")
    return Res(200, {
        "ok": True, "service": "zenkraft-api", "version": "2.0.0",
        "ai": {"configured": ai.configured(), "model": ai.model() if ai.configured() else None},
        "auth": {"mode": mode, "configured": mode == "dev" or bool(os.environ.get("FIREBASE_WEB_API_KEY"))},
        "extraction": {"pdf": True, "docx": True, "pptx": True, "url": True, "youtube": True,
                       "imageOcr": "model" if ai.configured() else ("tesseract" if shutil.which("tesseract") else None),
                       "audioTranscription": bool(os.environ.get("STT_API_KEY") or os.environ.get("OPENAI_API_KEY"))},
        "cors": {"allowedOrigins": len(allowed_origins())},
    })
