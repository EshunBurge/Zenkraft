"""Tiny HTTP layer shared by every Vercel function and by the local dev server.

Each route is a plain function  handle(req: Req) -> Res  so it can be tested without a server.
"""
import json
import os
import time
from http.server import BaseHTTPRequestHandler

MAX_BODY = int(os.environ.get("ZENKRAFT_MAX_BODY", 4_200_000))  # Vercel's own limit is 4.5 MB


class ApiError(Exception):
    """Raised anywhere in a route; becomes a JSON error with a recovery hint the UI can show."""

    def __init__(self, code, message, status=400, recovery=None, retryable=False, extra=None):
        super().__init__(message)
        self.code, self.message, self.status, self.recovery, self.retryable, self.extra = code, message, status, recovery, retryable, extra or {}

    def body(self):
        e = {"code": self.code, "message": self.message, "retryable": self.retryable}
        if self.recovery:
            e["recovery"] = self.recovery
        e.update(self.extra)
        return {"ok": False, "error": e}


class Req:
    def __init__(self, method="POST", path="/", headers=None, body=b"", query=None):
        self.method, self.path, self.query = method.upper(), path, query or {}
        self.headers = {k.lower(): v for k, v in (headers or {}).items()}
        self.body = body or b""
        self.uid = None

    def json(self):
        if not self.body:
            return {}
        try:
            data = json.loads(self.body)
        except Exception:
            raise ApiError("bad_json", "The request body was not valid JSON.", 400)
        if not isinstance(data, dict):
            raise ApiError("bad_json", "The request body must be a JSON object.", 400)
        return data


class Res:
    def __init__(self, status=200, data=None, headers=None):
        self.status, self.data, self.headers = status, data, headers or {}


def allowed_origins():
    return [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]


def cors_headers(origin):
    """Same-origin deployments need no CORS. Split deployments (e.g. GitHub Pages front end) list origins in ALLOWED_ORIGINS."""
    allow = allowed_origins()
    if origin and (origin in allow or "*" in allow):
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        }
    return {"Vary": "Origin"}


def run(handle, req, *, auth=True, bucket="ai"):
    """Wraps a route with CORS, auth, rate limiting and uniform error output."""
    from . import auth as authmod, ratelimit
    t0 = time.time()
    hdr = cors_headers(req.headers.get("origin"))
    if req.method == "OPTIONS":
        return Res(204, None, hdr)
    try:
        if len(req.body) > MAX_BODY:
            raise ApiError("too_large", "That request is larger than the server accepts.", 413,
                           recovery="Upload large files through storage instead of sending them directly.")
        if auth:
            req.uid = authmod.authenticate(req)
            ratelimit.check(req.uid, bucket)
        res = handle(req)
    except ApiError as e:
        res = Res(e.status, e.body())
    except Exception as e:  # never leak internals or stack traces to the browser
        print("UNHANDLED", type(e).__name__, str(e)[:300])
        res = Res(500, {"ok": False, "error": {"code": "server_error", "message": "Something went wrong on the server.", "retryable": True}})
    res.headers = {**hdr, **res.headers}
    res.headers.setdefault("Cache-Control", "no-store")
    res.headers["X-Response-Time-Ms"] = str(int((time.time() - t0) * 1000))
    return res


def adapt(handle, **opts):
    """Build the BaseHTTPRequestHandler class Vercel's Python runtime looks for."""

    class handler(BaseHTTPRequestHandler):
        def _go(self):
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if 0 <= n <= MAX_BODY + 1 else b""
            res = run(handle, Req(self.command, self.path, dict(self.headers.items()), body), **opts)
            out = b"" if res.data is None else json.dumps(res.data).encode()
            self.send_response(res.status)
            if out:
                self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(out)))
            for k, v in res.headers.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(out)

        do_GET = do_POST = do_OPTIONS = _go

        def log_message(self, *a):
            pass

    return handler
