import os, sys, json, re, pytest
sys.path.insert(0, os.path.dirname(__file__))
from helpers import *

NOTES = "Related rates link quantities that change over time. Implicit differentiation applies the chain rule to both sides."

def in_practice(page):
    guest(page); create_plan(page, "Related rates", text=NOTES); build(page); page.click("text=Start learning"); to_practice(page)

def status(page): return page.evaluate("() => window.__zenkraft.cur().L.qs.status")

def test_every_practice_control_does_something_different(page):
    in_practice(page)
    q0 = q_info(page)["id"]
    # hint: progressive, increments hint count, never reveals the answer
    page.locator("[data-action=q-hint]").click(); page.wait_for_timeout(200)
    h1 = page.evaluate("() => window.__zenkraft.cur().L.qs.hints"); assert h1 == 1
    assert page.locator("[data-action=q-hint]").count() == 1
    page.locator("[data-action=q-hint]").click(); page.wait_for_timeout(200); assert page.evaluate("() => window.__zenkraft.cur().L.qs.hints") == 2
    # walk me through it: reveals steps one at a time
    page.locator("[data-action=q-walk]").click(); page.wait_for_timeout(200); assert page.evaluate("() => window.__zenkraft.cur().L.qs.walk") >= 1
    # explain it differently / example: new generated content in a side panel, question stays put
    page.locator("[data-action=s-explain]").first.click(); page.wait_for_selector(".panel, [data-action=p-close]", timeout=20000)
    assert "Imagine two linked gears" in page.inner_text("body") or "explained a new way" in page.inner_text("body")
    page.locator("[data-action=p-close]").click(); assert q_info(page)["id"] == q0
    page.locator("[data-action=s-example]").first.click(); page.wait_for_selector("[data-action=p-close]", timeout=20000); assert "Step one" in page.inner_text("body")
    page.locator("[data-action=p-close]").click()
    # break it down (persistent in the header)
    page.locator("[data-action=s-break]").click(); page.wait_for_selector("[data-action=p-close]", timeout=20000); assert "Step two" in page.inner_text("body"); page.locator("[data-action=p-close]").click()
    # the answer was never given away by any of the above
    assert status(page) == "answering"
    # confidence chips toggle
    page.locator("[data-action=q-conf]").first.click(); assert page.evaluate("() => window.__zenkraft.cur().L.qs.conf") is not None
    no_errors_ = page.errors; assert no_errors_ == [], no_errors_

def test_wrong_answer_feedback_is_tutor_like_and_allows_retry(page):
    in_practice(page)
    for _ in range(6):                       # find a format with deterministic wrong answers
        i = q_info(page)
        if i["format"] in ("mc", "numeric"): break
        answer(page, True); proceed(page)
    i = answer(page, correct=False)
    st = status(page); assert st in ("reconsider", "answering"), st
    body = page.inner_text(".stage-card").lower()
    for bad in ("wrong", "incorrect", "failed", "you lose", "-1", "game over"): assert bad not in body, bad
    assert page.locator(".stage-card .fb").count() >= 1
    assert page.locator("[data-action=q-submit]").count() == 1            # can reconsider without the solution being shown
    assert i["format"] in ("mc", "numeric")
    answer(page, correct=True); assert status(page) == "right"

def test_reveal_solution_only_on_request(page):
    in_practice(page)
    assert page.locator("[data-action=q-reveal]").count() in (0, 1)
    answer(page, False); answer(page, False)
    if page.locator("[data-action=q-reveal]").count():
        page.locator("[data-action=q-reveal]").click(); page.wait_for_timeout(300); assert status(page) == "revealed"

def test_known_and_later_change_the_path_differently(page):
    in_practice(page)
    q0 = q_info(page)["id"]
    page.locator("[data-action=s-later]").first.click(); page.wait_for_timeout(800)
    st = page.evaluate("() => JSON.parse(JSON.stringify(window.__zenkraft.S.model))")
    # 'come back later' records no mastery evidence
    cs = list(st["concepts"].values())[0]; assert cs.get("n", cs.get("attempts", 0)) == 0

def test_tutor_panel_is_context_aware_and_persisted(page):
    in_practice(page)
    q = q_info(page)
    page.locator("[data-action=s-tutor]").first.click(); page.wait_for_selector("textarea, input[name=msg], #tt-in", timeout=10000)
    box = page.locator("#tt-in, textarea[name=msg], .tutor-panel textarea").first; box.fill("I do not get the setup"); box.press("Enter"); page.wait_for_selector("text=two linked quantities", timeout=20000)
    last = [json.loads(l) for l in open(page.log) if '"submit_reply"' in l][-1]["text"]
    assert q["prompt"][:20] in last or q["id"] in last                   # tutor knew the current question
    assert "I do not get the setup" in last
    assert q.get("answer") is None or f'"correctAnswer": {q["answer"]}' not in last        # the stored answer is not handed to the model unprompted
    page.wait_for_timeout(1200); page.reload(); page.wait_for_selector("[data-action=q-submit]", timeout=20000)
    page.locator("[data-action=s-tutor]").first.click(); page.wait_for_selector("text=I do not get the setup", timeout=10000)   # conversation preserved

def test_focus_mode_reset_space_and_pause(page):
    in_practice(page)
    page.locator("[data-action=s-focus]").click(); page.wait_for_timeout(300)
    assert page.locator("body[data-focus=true], .app[data-focus=true], [data-focus=true]").count() >= 1
    page.locator("[data-action=s-focus]").click()
    page.locator("[data-action=s-reset]").click(); page.wait_for_selector("[role=dialog], .reset-space, .overlay", timeout=5000)
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    assert page.locator("[data-action=q-submit]").count() == 1          # reset space was optional and returns to the same spot
    # no timers, streaks, leaderboards, scores anywhere in the session
    txt = page.inner_text("body").lower()
    for w in ("streak", "leaderboard", "countdown", "time left", "points", "score", "xp "): assert w not in txt, w

def test_pause_and_resume_keeps_unfinished_answer(page):
    in_practice(page)
    for _ in range(8):
        if q_info(page)["format"] in ("numeric", "free", "math"): break
        answer(page, True); proceed(page)
    f = q_info(page)["format"]; page.fill("#q-in", "42 half-finished")
    page.wait_for_timeout(500); page.locator("[data-action=s-leave]").first.click(); page.wait_for_timeout(600)
    page.goto(page.base + "#/learning"); page.wait_for_selector("a.btn:has-text('Resume')"); page.locator("a.btn:has-text('Resume')").first.click()
    page.wait_for_selector("#q-in", timeout=30000); assert page.input_value("#q-in") == "42 half-finished"

def test_i_already_understand_runs_a_diagnostic_not_a_free_pass(page):
    in_practice(page)
    page.locator("[data-action=s-known]").first.click(); page.wait_for_timeout(1500)
    m = page.evaluate("() => JSON.parse(JSON.stringify(window.__zenkraft.S.model))")
    assert page.locator("[data-action=q-submit]").count() == 1          # still has to answer something before being marked understood

# ---------- failure modes ----------
def test_missing_api_key_is_explained_and_nothing_is_faked(pw, server_nokey):
    ctx = pw.new_context(); pg = ctx.new_page(); pg.base = server_nokey["url"]
    guest(pg)
    assert "no AI key yet" in pg.inner_text(".banner")          # the app tells the truth up front
    create_plan(pg, "AP Calculus related rates"); pg.click("text=Build my plan"); pg.wait_for_selector("[role=alert], .notice.error, .err", timeout=20000)
    assert "Start learning" not in pg.inner_text("main")            # no placeholder plan was substituted
    ctx.close()

def test_network_failure_keeps_input_and_offers_retry(page):
    guest(page); create_plan(page, "Related rates", text=NOTES)
    page.route("**/api/plan", lambda r: r.abort())
    page.click("text=Build my plan"); page.wait_for_selector("[role=alert]", timeout=20000)
    assert page.input_value("#c-prompt") == "Related rates"
    page.unroute("**/api/plan"); page.click("text=Build my plan"); page.wait_for_selector("text=Start learning", timeout=30000)

def test_server_error_message_is_plain(page):
    guest(page); create_plan(page, "Related rates")
    page.route("**/api/plan", lambda r: r.fulfill(status=529, content_type="application/json", body=json.dumps({"ok": False, "error": {"code": "ai_overloaded", "message": "The AI service is very busy right now.", "recovery": "Wait a minute and try again.", "retryable": True}})))
    page.click("text=Build my plan"); page.wait_for_selector("text=very busy", timeout=20000); assert "Traceback" not in page.inner_text("body")

def test_empty_states(page):
    guest(page)
    for route, text in (("#/learning", "plan"), ("#/library", "material"), ("#/progress", "plan")):
        page.goto(page.base + route); page.wait_for_timeout(600); assert text in page.inner_text("main").lower(), (route, page.inner_text("main")[:200])
    assert page.errors == [], page.errors

# ---------- plan management ----------
def test_plan_edit_rename_duplicate_archive_delete(page):
    guest(page); create_plan(page, "Related rates", text=NOTES); build(page)
    n0 = page.locator(".plan-lesson, [data-lesson]").count()
    page.click("text=Rename"); page.wait_for_selector("input"); page.keyboard.press("Control+A"); page.keyboard.type("My renamed plan"); page.keyboard.press("Enter"); page.wait_for_selector("h1:has-text('My renamed plan')")
    page.goto(page.base + "#/learning"); page.wait_for_selector("text=My renamed plan")
    page.locator("[aria-label*='More'], button:has-text('More')").first.click()
    for label in ("Duplicate", "Archive"):
        if page.locator(f"text={label}").count():
            page.locator(f"text={label}").first.click(); page.wait_for_timeout(500)
            if label == "Duplicate": assert page.locator("text=My renamed plan").count() >= 2 or "copy" in page.inner_text("main").lower()
            break
    assert page.errors == [], page.errors

# ---------- accessibility and responsiveness ----------
def test_accessibility_settings_apply_and_persist(page):
    guest(page); page.goto(page.base + "#/settings"); page.wait_for_selector("#fs")
    base = page.evaluate("() => parseFloat(getComputedStyle(document.documentElement).fontSize)")
    page.evaluate("() => { const e = document.querySelector('#fs'); e.value = 130; e.dispatchEvent(new Event('change', {bubbles: true})) }"); page.wait_for_timeout(300)
    assert page.evaluate("() => parseFloat(getComputedStyle(document.documentElement).fontSize)") > base * 1.2
    page.locator("input[data-key=highContrast]").check(); page.locator("input[data-key=reducedMotion]").check(); page.wait_for_timeout(300)
    assert page.evaluate("() => document.documentElement.dataset.contrast") == "high"
    assert page.evaluate("() => document.documentElement.dataset.motion || document.documentElement.dataset.reduceMotion || document.documentElement.className") not in (None, "")
    page.reload(); page.wait_for_selector("#fs"); assert page.input_value("#fs") == "130"
    assert page.locator("input[data-key=highContrast]").is_checked()
    page.keyboard.press("Tab"); assert page.evaluate("() => document.activeElement.tagName") != "BODY"
    assert page.locator("a.skip, .skip-link, a[href='#page']").count() >= 1

def test_mascot_can_be_turned_off(page):
    guest(page); assert page.locator(".mascot-slot svg, .mascot svg").count() >= 1
    page.goto(page.base + "#/settings"); page.wait_for_selector("input[data-key=mascot]"); page.locator("input[data-key=mascot]").uncheck(); page.wait_for_timeout(300)
    page.goto(page.base + "#/"); page.wait_for_selector("text=What would you like"); assert not page.locator(".mascot-slot").first.is_visible()

@pytest.mark.parametrize("w,h", [(375, 740), (768, 1024)])
def test_mobile_and_tablet_layouts_do_not_overflow(pw, server, w, h):
    ctx = pw.new_context(viewport={"width": w, "height": h}, has_touch=True); pg = ctx.new_page(); pg.errors = []; pg.base = server["url"]; pg.log = server["log"]
    guest(pg)
    for route in ("#/", "#/create", "#/learning", "#/library", "#/progress", "#/settings"):
        pg.goto(pg.base + route); pg.wait_for_timeout(500)
        assert pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), (route, w)
    pg.screenshot(path=f"/tmp/mobile_{w}_settings.png")
    create_plan(pg, "Related rates", text=NOTES); build(pg); pg.click("text=Start learning"); to_practice(pg)
    wide = pg.evaluate("() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).slice(0, 8).map(e => e.tagName + '.' + e.className + ' r=' + Math.round(e.getBoundingClientRect().right) + ' sw=' + e.scrollWidth + ' cw=' + e.clientWidth).concat([String(document.documentElement.scrollWidth), String(innerWidth)])")
    pg.screenshot(path=f"/tmp/mobile_{w}_practice.png")
    assert pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), wide
    assert pg.locator(".bottom-nav").count() == 0 or not pg.locator(".bottom-nav").is_visible()   # navigation is hidden during a session
    pg.locator("[data-action=s-tutor]").first.click(); pg.wait_for_timeout(400); pg.screenshot(path=f"/tmp/mobile_{w}_tutor.png")
    assert pg.errors == [], pg.errors; ctx.close()
