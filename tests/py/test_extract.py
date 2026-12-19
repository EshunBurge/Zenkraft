import base64, io, json, os, pytest
from conftest import call
from _lib.routes import extract as route
from _lib.extract import extract_file
from _lib.http import ApiError


def b64(b): return base64.b64encode(b).decode()
def ext(name, data, mime=""): return call(route.handle, {"kind": "file", "name": name, "mime": mime, "data": b64(data)})


def test_pdf_text_pages_and_locators(make_pdf):
    pdf = make_pdf([["Unit 3 Related Rates", "A ladder 10 ft long leans against a wall.", "Differentiate both sides with respect to t."],
                    ["Page two: implicit differentiation uses the chain rule."]])
    r = ext("packet.pdf", pdf).data["result"]
    assert r["kind"] == "pdf" and r["stats"]["segments"] == 2
    assert r["segments"][0]["locator"] == {"page": 1} and "ladder" in r["segments"][0]["text"]
    assert r["segments"][1]["label"] == "p.2"


def test_pdf_with_blank_page_warns_and_never_pretends(make_pdf):
    pdf = make_pdf([["Real content on page one, long enough to count as text."], []])
    r = ext("p.pdf", pdf).data["result"]
    assert any("no selectable text" in w and "2" in w for w in r["warnings"])
    assert len(r["segments"]) == 1


def test_scanned_pdf_without_ai_is_an_error_with_recovery(make_pdf):
    os.environ.pop("ANTHROPIC_API_KEY", None)
    res = ext("scan.pdf", make_pdf([[], []]))
    assert res.status == 422 and res.data["error"]["code"] == "no_text_found" and res.data["error"]["recovery"]


def test_docx_headings_tables_and_pictures(tmp_path):
    import docx
    d = docx.Document(); d.add_heading("Percentage Composition", 1)
    d.add_paragraph("The percentage by mass of an element equals its mass in one mole of compound divided by the molar mass.")
    t = d.add_table(rows=2, cols=2); t.cell(0, 0).text = "Element"; t.cell(0, 1).text = "Mass"; t.cell(1, 0).text = "Carbon"; t.cell(1, 1).text = "12.01"
    d.add_heading("Worked example", 1); d.add_paragraph("Glucose C6H12O6 has molar mass 180.16 g/mol.")
    buf = io.BytesIO(); d.save(buf)
    r = ext("notes.docx", buf.getvalue()).data["result"]
    labels = [s["label"] for s in r["segments"]]
    assert "Percentage Composition" in labels[0] and any("Worked example" in l for l in labels)
    assert any("Carbon | 12.01" in s["text"] for s in r["segments"])


def test_pptx_slides_and_notes():
    from pptx import Presentation
    p = Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = "Optimization"
    s.placeholders[1].text = "Find the maximum area of a rectangle with fixed perimeter."
    s.notes_slide.notes_text_frame.text = "Remember to check endpoints."
    buf = io.BytesIO(); p.save(buf)
    r = ext("deck.pptx", buf.getvalue()).data["result"]
    assert r["segments"][0]["label"] == "Slide 1" and "Speaker notes: Remember to check endpoints." in r["segments"][0]["text"]


def test_image_ocr_with_real_tesseract(tmp_path):
    import shutil
    if not shutil.which("tesseract"): pytest.skip("tesseract not installed")
    os.environ.pop("ANTHROPIC_API_KEY", None)
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new("RGB", (1100, 300), "white"); d = ImageDraw.Draw(im)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 44)
    d.text((30, 40), "Percentage composition of water", fill="black", font=font)
    d.text((30, 120), "Molar mass of H2O is 18.02 grams per mole", fill="black", font=font)
    buf = io.BytesIO(); im.save(buf, "PNG")
    r = ext("chem-notes.png", buf.getvalue(), "image/png").data["result"]
    text = " ".join(s["text"] for s in r["segments"]).lower()
    assert r["ocr"] == "tesseract" and "percentage" in text and "water" in text and "18.02" in text
    assert any("basic OCR" in w for w in r["warnings"])


def test_image_without_any_ocr_provider_explains_how_to_recover(monkeypatch):
    import shutil; monkeypatch.setattr(shutil, "which", lambda *_: None); os.environ.pop("ANTHROPIC_API_KEY", None)
    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (50, 50), "white").save(buf, "PNG")
    res = ext("x.png", buf.getvalue(), "image/png")
    assert res.status == 503 and res.data["error"]["code"] == "ocr_unavailable" and "paste" in res.data["error"]["recovery"].lower()


@pytest.mark.parametrize("name,data,code", [
    ("old.doc", b"\xd0\xcf\x11\xe0 legacy", "unsupported_type"), ("empty.txt", b"", "empty_file"),
    ("broken.pdf", b"%PDF-1.4 this is not really a pdf", "corrupt_file"), ("bin.dat", bytes(range(256)) * 4, "unsupported_type")])
def test_bad_files_are_rejected_clearly(name, data, code):
    res = ext(name, data)
    assert res.data["error"]["code"] == code and res.data["error"].get("recovery") or code == "empty_file"


def test_text_and_markdown():
    r = ext("n.md", b"# Notes\n\nThe derivative measures instantaneous rate of change.\n\n" + b"More text. " * 20).data["result"]
    assert r["kind"] == "text" and r["stats"]["words"] > 20


def test_audio_without_stt_key_is_a_clear_error():
    for k in ("STT_API_KEY", "OPENAI_API_KEY"): os.environ.pop(k, None)
    res = ext("lecture.mp3", b"ID3" + b"\x00" * 200)
    assert res.status == 503 and res.data["error"]["code"] == "stt_not_configured"


def test_audio_transcription_plumbing_against_a_local_whisper_compatible_server(tmp_path):
    import http.server, threading
    class H(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            n = int(self.headers["Content-Length"]); body = self.rfile.read(n)
            assert b'name="file"' in body and b"whisper-1" in body
            out = json.dumps({"text": "x", "segments": [{"start": 0, "end": 30, "text": "A limit describes behavior near a point."}, {"start": 30, "end": 70, "text": " Continuity requires the limit to equal the value."}]}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
        def log_message(self, *a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    os.environ.update(STT_API_KEY="k", STT_BASE_URL=f"http://127.0.0.1:{srv.server_address[1]}/v1")
    try:
        r = ext("lecture.mp3", b"ID3" + b"\x00" * 300, "audio/mpeg").data["result"]
    finally:
        srv.shutdown(); os.environ.pop("STT_API_KEY"); os.environ.pop("STT_BASE_URL")
    assert r["kind"] == "audio" and r["segments"][0]["label"] == "0:00–1:10" and "Continuity" in r["segments"][0]["text"]


ARTICLE = """<html><head><title>The Fall of the Berlin Wall</title></head><body><nav>Home | About</nav><article>
<h1>The Fall of the Berlin Wall</h1><p>On the night of 9 November 1989, East German authorities announced that citizens could cross the border freely. Crowds gathered at checkpoints and guards, overwhelmed, opened the gates.</p>
<h2>Causes</h2><p>Mass protests in Leipzig, the economic weakness of the East German state and Soviet reforms under Gorbachev all weakened the regime. Hungary had opened its border with Austria in the summer.</p>
<p>""" + "Historians continue to debate the relative weight of these factors. " * 10 + """</p><h2>Aftermath</h2><p>Germany reunified on 3 October 1990, less than a year later, and the Cold War order in Europe changed permanently.</p>
</article><footer>Copyright</footer></body></html>"""


def test_url_extraction_reads_the_article_and_sections(serve_dir):
    d, base = serve_dir; (d / "wall.html").write_text(ARTICLE)
    r = call(route.handle, {"kind": "url", "url": base + "/wall.html"}).data["result"]
    text = " ".join(s["text"] for s in r["segments"])
    assert r["title"] == "The Fall of the Berlin Wall" and "9 November 1989" in text and "3 October 1990" in text
    assert "Copyright" not in text and "Home | About" not in text
    assert {"Causes", "Aftermath"} <= {s["label"].split(" (")[0] for s in r["segments"]}


def test_url_to_private_address_is_blocked_by_default():
    os.environ.pop("ZENKRAFT_ALLOW_PRIVATE_FETCH", None)
    for u in ("http://127.0.0.1:9/x", "http://169.254.169.254/latest/meta-data", "http://localhost/", "file:///etc/passwd", "ftp://example.com/x"):
        res = call(route.handle, {"kind": "url", "url": u})
        assert res.status == 400 and res.data["error"]["code"] == "fetch_blocked", u


def test_js_only_page_gives_recovery(serve_dir):
    d, base = serve_dir; (d / "app.html").write_text("<html><body><div id=root></div><script>render()</script></body></html>")
    res = call(route.handle, {"kind": "url", "url": base + "/app.html"})
    assert res.data["error"]["code"] == "no_text_found" and "paste" in res.data["error"]["recovery"].lower()


def test_youtube_parsing_and_unavailable_transcript(monkeypatch):
    from _lib.extract import web
    assert web.YT_RE.search("https://youtu.be/dQw4w9WgXcQ?t=5").group(1) == "dQw4w9WgXcQ"
    assert call(route.handle, {"kind": "youtube", "url": "https://example.com/x"}).data["error"]["code"] == "bad_link"
    class NoCaps(Exception): pass
    NoCaps.__name__ = "TranscriptsDisabled"
    class Fake:
        def fetch(self, *a, **k): raise NoCaps()
    import youtube_transcript_api; monkeypatch.setattr(youtube_transcript_api, "YouTubeTranscriptApi", Fake)
    res = call(route.handle, {"kind": "youtube", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
    assert res.data["error"]["code"] == "transcript_unavailable" and "transcript" in res.data["error"]["recovery"].lower()


def test_youtube_transcript_is_chunked_with_timestamps(monkeypatch):
    class Snips:
        def to_raw_data(self): return [{"text": f"sentence {i} about derivatives", "start": i * 10.0, "duration": 10.0} for i in range(12)]
    class Fake:
        def fetch(self, *a, **k): return Snips()
    import youtube_transcript_api; monkeypatch.setattr(youtube_transcript_api, "YouTubeTranscriptApi", Fake)
    import urllib.request; monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError()))
    r = call(route.handle, {"kind": "youtube", "url": "https://youtu.be/dQw4w9WgXcQ"}).data["result"]
    assert r["segments"][0]["label"] == "0:00–0:50" and r["segments"][0]["locator"]["start"] == 0 and r["videoId"] == "dQw4w9WgXcQ"


def test_storage_mode_reads_only_the_callers_files_and_uses_their_token(monkeypatch):
    import http.server, threading
    seen = {}
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen["auth"], seen["path"] = self.headers.get("Authorization"), self.path
            body = b"Related rates relate the rates of change of connected quantities over time. " * 5
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        def log_message(self, *a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("STORAGE_REST_BASE", f"http://127.0.0.1:{srv.server_address[1]}"); monkeypatch.setenv("ZENKRAFT_AUTH_MODE", "firebase")
    from _lib import auth; monkeypatch.setattr(auth, "authenticate", lambda req: "alice")
    from _lib.http import run, Req
    def go(path): return run(route.handle, Req("POST", "/", {"authorization": "Bearer tok123"}, json.dumps({"kind": "storage", "bucket": "b", "path": path, "name": "n.txt"}).encode()))
    ok = go("users/alice/files/n.txt"); other = go("users/bob/files/n.txt"); trav = go("users/alice/../bob/x.txt")
    srv.shutdown()
    assert ok.status == 200 and seen["auth"] == "Firebase tok123" and "users%2Falice%2Ffiles%2Fn.txt" in seen["path"]
    assert other.status == 403 and trav.status == 403
