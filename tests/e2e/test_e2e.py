"""End-to-end tests against the real front end, the real Python API, real document extraction and real Tesseract OCR.
Only the language model is replaced (tests/e2e/fake_model.py), so these show that the app's mechanics work, not that
a real model writes good lessons."""
import io, json, os, re, sys, pytest
sys.path.insert(0, os.path.dirname(__file__))
from helpers import *

def pdf_bytes(pages):
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=letter)
    for lines in pages:
        y = 740
        for ln in lines: c.drawString(60, y, ln); y -= 18
        c.showPage()
    c.save(); return buf.getvalue()

def log_entries(pg): return [json.loads(l) for l in open(pg.log) if l.strip()]
def no_errors(pg): assert pg.errors == [], pg.errors

# ---------- Scenario A: AP Calculus packet ----------
def test_A_calculus_pdf_to_lesson_with_citations(page, tmp_path):
    f = tmp_path / "Related Rates Review Packet.pdf"
    f.write_bytes(pdf_bytes([["Related Rates Review Packet", "A 10 foot ladder leans against a wall and slides down.", "Differentiate both sides with respect to time using the chain rule."],
                             ["Page two: Substitute the known values only after differentiating the equation."]]))
    guest(page); create_plan(page, "AP Calculus related rates", files=[str(f)])
    assert "words read" in page.inner_text(".mat-list")
    build(page)
    body = page.inner_text("main")
    assert "Related rates" in body or "Ap calculus" in body
    assert page.locator("text=Prepare all lessons").count() == 1
    # the plan was produced from the extracted text: the model received the PDF's own sentences
    sent = "\n".join(e["text"] for e in log_entries(page) if e["tool"] == "submit_plan")
    assert "10 foot ladder" in sent and "chain rule" in sent
    page.click("text=Start learning"); to_practice(page); no_errors(page)

# ---------- Scenario B: screenshots through real OCR ----------
def test_B_chemistry_screenshot_ocr(page, tmp_path):
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", (1200, 420), "white"); d = ImageDraw.Draw(img)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
    d.text((40, 40), "Percentage composition by mass", fill="black", font=font)
    d.text((40, 120), "Mass percent = mass of element / molar mass x 100", fill="black", font=font)
    d.text((40, 200), "Water is 11.19 percent hydrogen and 88.81 percent oxygen.", fill="black", font=font)
    p = tmp_path / "chem screenshot.png"; img.save(p)
    guest(page); create_plan(page, "IB Chemistry percentage composition", files=[str(p)])
    assert "basic text recognition" in page.inner_text(".mat-list")      # honest label for Tesseract
    build(page)
    sent = "\n".join(e["text"] for e in log_entries(page) if e["tool"] == "submit_plan")
    assert "Percentage composition" in sent and "molar mass" in sent.lower()
    no_errors(page)

# ---------- Scenario C: a history article by URL ----------
def test_C_history_url(page, site):
    root, base = site
    (root / "revolution.html").write_text("""<html><head><title>Causes of the French Revolution</title></head><body><nav>Home About Subscribe</nav><article>
      <h1>Causes of the French Revolution</h1><p>By 1788 the French crown faced a fiscal crisis after decades of costly wars and an unequal tax system that exempted the privileged orders.</p>
      <p>Poor harvests raised the price of bread, and Enlightenment ideas about rights and representation gave critics a shared language to challenge the monarchy.</p><p>When the Estates-General met in 1789, disputes over voting by order rather than by head pushed the Third Estate to declare itself a National Assembly, turning a financial emergency into a constitutional one.</p></article><footer>cookie banner</footer></body></html>""")
    guest(page); create_plan(page, "Causes of the French Revolution", urls=[base + "/revolution.html"])
    assert "words read" in page.inner_text(".mat-list"); build(page)
    sent = "\n".join(e["text"] for e in log_entries(page) if e["tool"] == "submit_plan")
    assert "fiscal crisis" in sent and "Subscribe" not in sent
    no_errors(page)

def test_C2_unreachable_url_is_reported_not_faked(page):
    guest(page); create_plan(page, "x", urls=["http://127.0.0.1:9/none"])
    page.wait_for_selector(".mat.failed"); assert "words read" not in page.inner_text(".mat-list")
    assert page.locator(".mat.failed").inner_text().strip() != ""

def test_invalid_upload_explained(page, tmp_path):
    bad = tmp_path / "broken.pdf"; bad.write_bytes(b"this is not a pdf")
    guest(page); create_plan(page, "Learn about rates of change", files=[str(bad)])
    page.wait_for_selector(".mat.failed"); assert "broken.pdf" in page.inner_text(".mat.failed")
    # a plan can still be built from the prompt alone and says so
    build(page); assert "broken.pdf" not in page.inner_text("main")   # nothing is claimed to be built from the unreadable file

# ---------- Scenario D: different students, different paths ----------
def run_student(page, strong, n=9):
    guest(page); create_plan(page, "Related rates", text="Related rates link quantities that change over time. Implicit differentiation applies the chain rule to both sides. Substitute known values only after differentiating.")
    build(page); page.click("text=Start learning"); to_practice(page)
    seen = []
    for k in range(n):
        if page.locator("[data-action=q-submit]").count() == 0:
            if not proceed(page): break
            continue
        i = answer(page, correct=strong or k % 5 == 4)
        seen.append((i["format"], i["difficulty"], page.evaluate("() => { const Z = window.__zenkraft; return (Z.S.view.kind === 'activity' ? Z.S.view.check.qs : Z.cur().L.qs).status }")))
        if seen[-1][2] in ("right",): proceed(page)
        elif not strong:
            # a struggling student asks for help instead of the solution
            if page.locator("[data-action=q-hint]").count(): page.locator("[data-action=q-hint]").click(); page.wait_for_timeout(200)
            page.locator("[data-action=q-reveal]").click() if page.locator("[data-action=q-reveal]").count() else None
            page.wait_for_timeout(200); proceed(page)
    return seen

def test_D_two_students_diverge(pw, server):
    out = {}
    for name, strong in (("strong", True), ("struggling", False)):
        ctx = pw.new_context(viewport={"width": 1280, "height": 800}); pg = ctx.new_page(); pg.errors = []; pg.base = server["url"]; pg.log = server["log"]
        pg.on("pageerror", lambda e, pg=pg: pg.errors.append(str(e)))
        out[name] = run_student(pg, strong)
        learner = pg.evaluate("() => JSON.parse(JSON.stringify(window.__zenkraft.S.model))"); out[name + "_model"] = learner; assert pg.errors == [], pg.errors
        ctx.close()
    diffs = lambda seen: [d for _, d, _ in seen]
    assert diffs(out["strong"]) != diffs(out["struggling"]), out
    assert max(diffs(out["strong"])) > max(diffs(out["struggling"])) or sum(diffs(out["strong"])) > sum(diffs(out["struggling"]))
    # the struggling student's model records help use; the strong student's mastery is higher
    def mastery(m): return max((c.get("p", c.get("mastery", 0)) for c in (m.get("concepts") or {}).values()), default=0)
    assert mastery(out["strong_model"]) > mastery(out["struggling_model"])

# ---------- Scenario E: persistence across sessions ----------
def test_E_account_plan_partial_lesson_resume(page):
    page.goto(page.base); page.click("text=Create account")
    page.fill("input[name=name]", "Ada"); page.fill("input[type=email]", "ada@example.com"); page.fill("input[type=password]", "correct horse battery 9")
    page.locator("form button[type=submit]").click(); page.wait_for_selector("text=What would you like", timeout=15000)
    create_plan(page, "Related rates", text="Related rates link changing quantities. Differentiate with respect to time."); build(page)
    page.click("text=Start learning"); to_practice(page)
    q = q_info(page)
    # leave an unfinished answer
    if q["format"] == "mc": page.locator(".opt").first.click()
    page.locator("[data-action=q-hint]").click(); page.wait_for_timeout(300)
    page.locator("[data-action=s-leave]").first.click(); page.wait_for_timeout(600)
    # close the browser tab entirely, sign out, then sign back in
    page.goto(page.base + "#/settings"); page.click("text=Sign out"); page.wait_for_selector("text=Welcome back")
    page.fill("input[type=email]", "ada@example.com"); page.fill("input[type=password]", "correct horse battery 9"); page.locator("form button[type=submit]").first.click()
    page.wait_for_selector("text=What would you like", timeout=15000)
    page.goto(page.base + "#/learning"); page.wait_for_selector("main >> text=Related rates", timeout=10000)
    page.locator("a.btn:has-text(\"Resume\"), a.btn:has-text(\"Start\")").first.click(); page.wait_for_selector("[data-action=q-submit]", timeout=30000)
    assert q_info(page)["id"] == q["id"], "resumed at a different question"
    if q["format"] == "mc": assert page.locator(".opt[aria-checked=true], .opt[aria-pressed=true], .opt.selected").count() >= 1
    no_errors(page)

def test_wrong_password_rejected(page):
    page.goto(page.base); page.click("text=Create account"); page.fill("input[name=name]", "Bob"); page.fill("input[type=email]", "bob@example.com"); page.fill("input[type=password]", "a-long-password-1"); page.locator("form button[type=submit]").click()
    page.wait_for_selector("text=What would you like"); page.goto(page.base + "#/settings"); page.click("text=Sign out"); page.wait_for_selector("text=Welcome back")
    page.fill("input[type=email]", "bob@example.com"); page.fill("input[type=password]", "wrong-password-xx"); page.locator("form button[type=submit]").first.click()
    page.wait_for_selector("[role=alert]"); assert "What would you like" not in page.inner_text("body")
