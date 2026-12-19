import os, subprocess, sys, time, socket, http.server, threading, signal, urllib.request, io, json
import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


@pytest.fixture(scope="session")
def server():
    port = free_port(); env = dict(os.environ, ZENKRAFT_ALLOW_PRIVATE_FETCH="1", FAKE_LOG=f"/tmp/fake_{port}.log", PYTHONPATH="")
    open(env["FAKE_LOG"], "w").close()
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests/e2e/server.py"), str(port)], env=env, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1); break
        except Exception: time.sleep(0.2)
    yield {"url": f"http://127.0.0.1:{port}/", "log": env["FAKE_LOG"]}
    proc.send_signal(signal.SIGTERM); proc.wait(5)


@pytest.fixture(scope="session")
def pw():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); yield b; b.close()


@pytest.fixture
def page(pw, server):
    ctx = pw.new_context(viewport={"width": 1280, "height": 800}); pg = ctx.new_page()
    pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    pg.on("console", lambda m: pg.errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.base = server["url"]; pg.log = server["log"]
    yield pg
    ctx.close()


@pytest.fixture
def site(tmp_path):
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k): super().__init__(*a, directory=str(tmp_path), **k)
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield tmp_path, f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="session")
def server_nokey():
    port = free_port(); env = dict(os.environ, FAKE_NO_KEY="1", PYTHONPATH=""); env.pop("ANTHROPIC_API_KEY", None)
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests/e2e/server.py"), str(port)], env=env, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1); break
        except Exception: time.sleep(0.2)
    yield {"url": f"http://127.0.0.1:{port}/"}
    proc.send_signal(signal.SIGTERM); proc.wait(5)
