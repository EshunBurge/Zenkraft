"""Who is calling? Verifies the Firebase ID token the browser sends, so only signed-in (or guest) learners can use the AI budget.

Production:   set FIREBASE_WEB_API_KEY (public web API key of your Firebase project). The token is checked with Google's
              identitytoolkit `accounts:lookup` endpoint and cached briefly.
Local dev:    ZENKRAFT_AUTH_MODE=dev accepts "Bearer dev:<any-uid>". It is refused when VERCEL_ENV=production.
"""
import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

from .http import ApiError

_cache = {}  # sha256(token) -> (uid, expires)
TTL = 300


def authenticate(req):
    mode = os.environ.get("ZENKRAFT_AUTH_MODE", "firebase")
    header = req.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if mode == "dev":
        if os.environ.get("VERCEL_ENV") == "production":
            raise ApiError("auth_misconfigured", "Dev auth mode is not allowed in production.", 500)
        if token.startswith("dev:") and len(token) > 4:
            return token[4:][:64]
        raise ApiError("sign_in_required", "Sign in (or continue as a guest) to use this feature.", 401)
    key = os.environ.get("FIREBASE_WEB_API_KEY")
    if not key:
        raise ApiError("auth_not_configured", "The server is missing FIREBASE_WEB_API_KEY, so it cannot verify who is calling.", 503,
                       recovery="Add FIREBASE_WEB_API_KEY to the server environment (see docs/SETUP.md).")
    if not token:
        raise ApiError("sign_in_required", "Sign in (or continue as a guest) to use this feature.", 401)
    h = hashlib.sha256(token.encode()).hexdigest()
    hit = _cache.get(h)
    if hit and hit[1] > time.time():
        return hit[0]
    try:
        body = json.dumps({"idToken": token}).encode()
        r = urllib.request.Request("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + urllib.parse.quote(key), data=body,
                                   method="POST", headers={"content-type": "application/json"})
        with urllib.request.urlopen(r, timeout=8) as resp:
            users = json.loads(resp.read()).get("users") or []
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403):
            raise ApiError("sign_in_required", "Your session has expired. Please sign in again.", 401)
        raise ApiError("auth_unavailable", "Could not verify your session right now.", 503, retryable=True)
    except Exception:
        raise ApiError("auth_unavailable", "Could not verify your session right now.", 503, retryable=True)
    if not users:
        raise ApiError("sign_in_required", "Your session has expired. Please sign in again.", 401)
    uid = users[0]["localId"]
    if len(_cache) > 2000:
        _cache.clear()
    _cache[h] = (uid, time.time() + TTL)
    return uid
