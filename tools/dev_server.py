"""Local development server: serves the static app and routes /api/* to the same handlers Vercel runs.
    python tools/dev_server.py [port]        (loads .env if present)
Use ZENKRAFT_AUTH_MODE=dev to try the API without Firebase; never set it in production."""
import importlib
import json
import mimetypes
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "api"))


def load_env():
    p = os.path.join(ROOT, ".env")
    if os.path.exists(p):
        for ln in open(p, encoding="utf-8"):
            ln = ln.strip()
            if ln and not ln.startswith("#") and "=" in ln:
                k, v = ln.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


load_env()
from _lib.http import Req, run  # noqa: E402

ROUTES = {"health": False, "extract": True, "plan": True, "lesson": True, "activity": True, "check": True, "tutor": True}


class H(BaseHTTPRequestHandler):
    def log_message(self, fmt, *a):
        if os.environ.get("DEV_QUIET") != "1":
            sys.stderr.write("%s\n" % (fmt % a))

    def _api(self, method):
        name = self.path.split("?")[0][len("/api/"):].strip("/")
        if name not in ROUTES:
            return self._send(404, {"ok": False, "error": {"code": "not_found", "message": "Unknown endpoint."}})
        n = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(n) if n else b""
        mod = importlib.import_module(f"_lib.routes.{name}")
        res = run(mod.handle, Req(method, self.path, {k.lower(): v for k, v in self.headers.items()}, body), auth=ROUTES[name], bucket="extract" if name == "extract" else "ai")
        self._send(res.status, res.data, res.headers)

    def _send(self, status, data, headers=None):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        for k, v in (headers or {}).items():
            if k.lower() not in ("content-type", "content-length"):
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        if self.path.startswith("/api/"):
            return self._api("OPTIONS")
        self.send_response(204); self.end_headers()

    def do_POST(self):
        if self.path.startswith("/api/"):
            return self._api("POST")
        self.send_error(405)

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self._api("GET")
        path = self.path.split("?")[0].split("#")[0]
        fp = os.path.normpath(os.path.join(ROOT, path.lstrip("/") or "index.html"))
        if os.path.isdir(fp):
            fp = os.path.join(fp, "index.html")
        if not fp.startswith(ROOT) or not os.path.isfile(fp) or "/api/" in fp.replace(ROOT, "") or "/tests/" in fp.replace(ROOT, "") or "/.git" in fp:
            fp = os.path.join(ROOT, "index.html") if "." not in os.path.basename(path) else None
        if not fp or not os.path.isfile(fp):
            return self.send_error(404)
        data = open(fp, "rb").read()
        self.send_response(200)
        self.send_header("content-type", mimetypes.guess_type(fp)[0] or "application/octet-stream")
        self.send_header("content-length", str(len(data)))
        self.send_header("cache-control", "no-cache")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Zenkraft dev server on http://localhost:{port}  (auth mode: {os.environ.get('ZENKRAFT_AUTH_MODE', 'firebase')})")
    ThreadingHTTPServer(("0.0.0.0", port), H).serve_forever()
