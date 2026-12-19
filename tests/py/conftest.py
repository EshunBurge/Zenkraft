import io, os, sys, json, base64, threading, http.server
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "api"))
os.environ["ZENKRAFT_AUTH_MODE"] = "dev"
import pytest

from _lib.http import Req


def call(handle, body, uid="u1", path="/api/x"):
    from _lib.http import run
    return run(handle, Req("POST", path, {"authorization": f"Bearer dev:{uid}", "content-type": "application/json"}, json.dumps(body).encode()))


@pytest.fixture
def make_pdf():
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas
    def _mk(pages):
        buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=letter)
        for lines in pages:
            y = 740
            for ln in lines:
                c.drawString(60, y, ln); y -= 18
            c.showPage()
        c.save(); return buf.getvalue()
    return _mk


@pytest.fixture
def serve_dir(tmp_path):
    os.environ["ZENKRAFT_ALLOW_PRIVATE_FETCH"] = "1"
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k): super().__init__(*a, directory=str(tmp_path), **k)
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield tmp_path, f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown(); os.environ.pop("ZENKRAFT_ALLOW_PRIVATE_FETCH", None)
