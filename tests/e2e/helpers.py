import json, re

def guest(pg):
    pg.goto(pg.base); pg.click("text=Try it as a guest"); pg.wait_for_selector("text=What would you like")

def create_plan(pg, prompt, files=(), urls=(), text=None):
    pg.goto(pg.base + "#/create"); pg.fill("#c-prompt", prompt)
    if files: pg.set_input_files("#c-file", list(files))
    for u in urls:
        pg.fill("#c-url", u); pg.click("button:has-text('Add')")
    if text:
        pg.click("text=Paste text instead"); pg.fill("input[name=name]", "Notes"); pg.fill("textarea[name=text]", text); pg.click("text=Add text")
    if files or urls or text:
        pg.wait_for_function("() => !document.querySelector('.mat .spinner-dots')", timeout=60000)
    return pg

def build(pg):
    pg.click("text=Build my plan"); pg.wait_for_selector("text=Start learning", timeout=40000)

def to_practice(pg):
    pg.wait_for_selector("[data-action=t-next], [data-action=q-submit]", timeout=40000)
    for _ in range(12):
        if pg.locator("[data-action=q-submit]").count(): return
        if pg.locator(".opt[data-action=t-check]").count(): pg.locator(".opt[data-action=t-check]").first.click()
        while pg.locator("[data-action=t-reveal]").count(): pg.locator("[data-action=t-reveal]").click()
        pg.locator("[data-action=t-next]").click(); pg.wait_for_timeout(250)
    raise AssertionError("never reached practice: " + pg.inner_text("body")[:200])

def q_info(pg):
    return pg.evaluate("""() => { const Z = window.__zenkraft; const L = Z.S.view.kind === 'activity' ? {q: Z.S.view.check.q, qs: Z.S.view.check.qs} : Z.cur().L; const l = L.q; return {id:l.id, format:l.format, difficulty:l.difficulty, status:L.qs.status, prompt:l.prompt,
      correctOpt:l.correctOptionIds, opts:(l.options||[]).map(o=>o.id), answer:l.answer, answerExpr:l.answerExpr, blanks:l.blanks, items:l.items, pairs:l.pairs, keyPoints:l.rubric&&l.rubric.keyPoints} }""")

def answer(pg, correct=True):
    """Fills the *current* question through the real controls, then presses Check."""
    i = q_info(pg); f = i["format"]
    if f == "mc":
        pick = i["correctOpt"][0] if correct else [o for o in i["opts"] if o not in i["correctOpt"]][0]
        pg.locator(f".opt").nth(i["opts"].index(pick)).click()
    elif f == "numeric":
        pg.fill("#q-in", str(i["answer"] if correct else i["answer"] + 1))
    elif f == "math":
        pg.fill("#q-in", i["answerExpr"] if correct else "x+1")
    elif f == "fill":
        for k, b in enumerate(i["blanks"]): pg.locator("input.blank").nth(k).fill(b["accept"][0] if correct else "zzz")
    elif f == "free":
        pg.fill("#q-in", "rates are changes over time and all quantities depend on time" if correct else "no idea")
    elif f == "order":
        if correct:   # use the real move buttons until the order matches
            for target, item in enumerate(i["items"]):
                for _ in range(8):
                    cur = pg.evaluate("() => window.__zenkraft.cur().L.qs.answer")
                    pos = cur.index(item)
                    if pos == target: break
                    pg.locator(f"[data-action=q-move][data-i='{pos}'][data-d='-1']").click()
                    pg.wait_for_timeout(50)
    elif f == "match":
        if correct:
            for k, p in enumerate(i["pairs"]):
                pg.locator(f"#m{k}").select_option(value=p["right"])
    elif f == "steps":
        pass
    pg.locator("[data-action=q-submit]").click(); pg.wait_for_timeout(300)
    return i


def proceed(pg):
    """After a correct answer: go on to whatever comes next (next step / next question)."""
    for sel in ("[data-action=q-nextstep]", "[data-action=s-next]", "[data-action=c-next]"):
        if pg.locator(sel).count() and pg.locator(sel).first.is_visible():
            pg.locator(sel).first.click(); pg.wait_for_timeout(500); return sel
    return None

def state(pg):
    return pg.evaluate("() => { const S = window.__zenkraft.S; return {kind: S.view.kind, model: JSON.parse(JSON.stringify(S.model.concepts || {}))} }")
