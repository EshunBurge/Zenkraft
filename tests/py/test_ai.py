import json, os, urllib.error, io, pytest
from conftest import call
from fixtures_ai import *
from _lib import ai, schemas, mathcheck
from _lib.http import ApiError
from _lib.routes import plan as plan_r, lesson as lesson_r, check as check_r, tutor as tutor_r, activity as act_r, health


class Stub:
    def __init__(self, *outs): self.outs, self.calls = list(outs), []
    def __call__(self, payload, timeout):
        self.calls.append(payload)
        o = self.outs.pop(0) if len(self.outs) > 1 else self.outs[0]
        if isinstance(o, Exception): raise o
        if isinstance(o, tuple): return {"stop_reason": o[0], "content": []}
        return {"stop_reason": "tool_use", "content": [{"type": "tool_use", "name": payload["tool_choice"]["name"], "input": __import__("copy").deepcopy(o)}]}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key"); monkeypatch.setattr("time.sleep", lambda s: None)
    yield


def use(monkeypatch, *outs):
    st = Stub(*outs); monkeypatch.setattr(ai, "transport", st); return st

def httperr(code, headers=None):
    return urllib.error.HTTPError("u", code, "m", headers or {}, io.BytesIO(b'{"error":{"message":"x"}}'))


# ------------------------------------------------------------------ client behaviour
def test_missing_key_is_a_clear_503(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status == 503 and r.data["error"]["code"] == "ai_not_configured" and "ANTHROPIC_API_KEY" in r.data["error"]["recovery"]

def test_retries_on_overload_then_succeeds(monkeypatch):
    st = use(monkeypatch, httperr(529), httperr(429, {"retry-after": "1"}), {"verdict": "correct", "matchedKeyPoints": [], "missingKeyPoints": [], "feedback": "Yes."})
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status == 200 and len(st.calls) == 3

def test_persistent_outage_is_reported_not_faked(monkeypatch):
    use(monkeypatch, httperr(503))
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status == 503 and r.data["error"]["code"] == "ai_unavailable" and r.data["error"]["retryable"]

def test_bad_key_maps_to_ai_auth_failed(monkeypatch):
    use(monkeypatch, httperr(401))
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.data["error"]["code"] == "ai_auth_failed" and "key" not in json.dumps(r.data).replace("API key", "")

def test_schema_violation_triggers_one_repair_round(monkeypatch):
    st = use(monkeypatch, {"verdict": "maybe", "matchedKeyPoints": [], "missingKeyPoints": [], "feedback": "x"}, {"verdict": "partial", "matchedKeyPoints": [], "missingKeyPoints": ["k"], "feedback": "Almost."})
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status == 200 and len(st.calls) == 2
    assert "problems" in st.calls[1]["messages"][-1]["content"][0]["text"]

def test_invalid_twice_returns_error_and_no_content(monkeypatch):
    use(monkeypatch, {"nonsense": 1})
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status == 502 and r.data["error"]["code"] == "ai_invalid_output" and "verdict" not in r.data

def test_truncated_output_is_an_error(monkeypatch):
    use(monkeypatch, ("max_tokens",))
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.data["error"]["code"] == "ai_truncated"

def test_materials_are_cached_and_forced_tool_used(monkeypatch):
    st = use(monkeypatch, plan())
    call(plan_r.handle, {"prompt": "related rates", "materials": [{"id": "m1", "name": "packet.pdf", "chunks": [{"id": "m1:c1", "label": "p.1", "text": "Differentiate both sides with respect to t."}]}]})
    p = st.calls[0]
    assert p["tool_choice"]["type"] == "tool" and p["messages"][0]["content"][0].get("cache_control") and "Differentiate both sides" in p["messages"][0]["content"][0]["text"]


# ------------------------------------------------------------------ plan
def test_plan_is_cleaned_graph_is_acyclic_and_every_concept_is_teachable(monkeypatch):
    use(monkeypatch, plan())
    mats = [{"id": "m1", "name": "packet.pdf", "chunks": [{"id": "m1:c1", "label": "p.1", "text": "Differentiate both sides with respect to t."}]}]
    out = call(plan_r.handle, {"prompt": "related rates", "materials": mats}).data
    ids = {c["id"] for c in out["concepts"]}
    assert ids == {"implicit", "relation", "solve", "orphan"}
    by = {c["id"]: c for c in out["concepts"]}
    assert not (("relation" in by["implicit"]["prerequisites"]) and ("implicit" in by["relation"]["prerequisites"]))   # cycle broken
    assert "ghost" not in by["solve"]["prerequisites"]
    in_lessons = {c for u in out["units"] for l in u["lessons"] for c in l["conceptIds"]}
    assert in_lessons == ids                                           # orphan got a lesson
    assert by["implicit"]["sourceRefs"] and by["relation"]["sourceRefs"] == []   # unknown chunk id dropped
    assert any("circular" in w for w in out["warnings"])

def test_plan_requires_a_request():
    assert call(plan_r.handle, {"prompt": "  "}).data["error"]["code"] == "empty_request"

def test_extend_mode_keeps_ids_unique(monkeypatch):
    st = use(monkeypatch, plan())
    out = call(plan_r.handle, {"prompt": "more", "mode": "extend", "existing": {"concepts": [{"id": "solve", "name": "Solving"}]}}).data
    assert "solve" not in {c["id"] for c in out["concepts"]} and "solve-2" in {c["id"] for c in out["concepts"]}


# ------------------------------------------------------------------ lesson + verification
def run_lesson(monkeypatch, content, *more):
    st = use(monkeypatch, content, *more)
    r = call(lesson_r.handle, {"concept": {"id": "related-rates", "name": "Related rates", "description": "d"}, "planTitle": "t", "chunks": []})
    return r, st

def test_valid_lesson_passes_and_reports_verification(monkeypatch):
    r, _ = run_lesson(monkeypatch, concept())
    assert r.status == 200 and r.data["verification"]["numericChecked"] == 1 and r.data["conceptId"] == "related-rates"

def test_numeric_answer_that_disagrees_with_its_own_calculation_is_dropped(monkeypatch):
    bad = numeric(9, 4, answer=45.0)           # expr computes 39.9987
    c = concept(questions=[mc(1, 1), mc(2, 2), mc(3, 2), mc(4, 3), mc(5, 3), mc(6, 4), mc(7, 4), bad])
    r, _ = run_lesson(monkeypatch, c)
    assert r.status == 200 and all(q["id"] != "n9" for q in r.data["questions"]) and r.data["verification"]["questionsDropped"] == 1

def test_too_few_valid_questions_triggers_repair_then_fails_closed(monkeypatch):
    c = concept(questions=[mc(i, 2) for i in range(7)])    # one difficulty level only
    r, st = run_lesson(monkeypatch, c)
    assert r.status == 502 and r.data["error"]["code"] == "ai_invalid_output" and len(st.calls) == 2

def test_repair_round_can_rescue_a_lesson(monkeypatch):
    r, st = run_lesson(monkeypatch, concept(questions=[mc(i, 2) for i in range(7)]), concept())
    assert r.status == 200 and len(st.calls) == 2

def test_diagram_with_unknown_variable_is_rejected(monkeypatch):
    c = concept(); c["explanation"]["steps"][0]["diagram"]["elements"][0]["expr"] = "sqrt(q^2-x^2)"
    r, st = run_lesson(monkeypatch, c, deep(c))
    assert r.data["error"]["code"] == "ai_invalid_output"

def test_mc_question_with_invalid_correct_id_is_dropped_not_served(monkeypatch):
    q = mc(9, 4); q["correctOptionIds"] = ["zzz"]
    r, _ = run_lesson(monkeypatch, concept(questions=[mc(1, 1), mc(2, 2), mc(3, 2), mc(4, 3), mc(5, 3), mc(6, 4), mc(7, 4), mc(8, 5), q]))
    assert r.status == 200 and "q9" not in {x["id"] for x in r.data["questions"]}

def test_dangling_misconception_ids_are_cleared(monkeypatch):
    c = concept(); c["questions"][0]["options"][1]["misconceptionId"] = "invented"
    r, _ = run_lesson(monkeypatch, c)
    assert "misconceptionId" not in r.data["questions"][0]["options"][1]


# ------------------------------------------------------------------ check, tutor, activity
def test_free_response_uses_rubric_and_unknown_misconception_ids_are_not_trusted(monkeypatch):
    use(monkeypatch, {"verdict": "partial", "matchedKeyPoints": ["a"], "missingKeyPoints": ["b"], "misconceptionId": "made-up", "misconceptionNote": "", "feedback": "Good start. What about the units?"})
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["a", "b"]}, "misconceptions": [{"id": "real", "summary": "s"}]}, "answer": "text", "attempt": 1}).data
    assert r["verdict"] == "partial" and r["misconceptionId"] == "" and r["misconceptionNote"] == "made-up"

def test_check_rejects_empty_answer_and_missing_rubric():
    assert call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["a"]}}, "answer": " "}).data["error"]["code"] == "empty_answer"
    assert call(check_r.handle, {"question": {"prompt": "p"}, "answer": "x"}).status == 400

def test_tutor_gets_context_and_does_not_leak_unrevealed_answer(monkeypatch):
    st = use(monkeypatch, {"reply": "The answer is 39.9987 percent.", "suggestions": []})
    ctx = {"planTitle": "Chem", "concept": {"name": "Percentage composition"}, "question": {"prompt": "Percent carbon?", "answerRevealed": False, "correctAnswer": "39.9987"}, "explanationsGiven": ["visual"]}
    r = call(tutor_r.handle, {"messages": [{"role": "user", "content": "just tell me"}], "context": ctx}).data
    sent = json.dumps(st.calls[0]["messages"])
    assert "Percent carbon?" in sent and "ALREADY EXPLAINED: visual" in sent and "CORRECT ANSWER" not in sent   # answer never sent while unrevealed
    assert r["ok"]

def test_tutor_requires_a_user_turn():
    assert call(tutor_r.handle, {"messages": [{"role": "assistant", "content": "hi"}]}).status == 400

def test_activity_question_needs_a_valid_question_and_verifies_numbers(monkeypatch):
    good = {"kind": "question", "title": "Try this", "markdown": "Compute.", "question": numeric(1)}
    use(monkeypatch, good)
    assert call(act_r.handle, {"kind": "question", "concept": {"id": "c", "name": "n"}, "difficulty": 3, "format": "numeric"}).status == 200
    bad = deep(good); bad["question"]["answer"] = 12
    use(monkeypatch, bad)
    assert call(act_r.handle, {"kind": "question", "concept": {"id": "c", "name": "n"}}).data["error"]["code"] == "ai_invalid_output"

def test_activity_explain_passes_approach_and_previous(monkeypatch):
    st = use(monkeypatch, {"kind": "explain", "title": "Picture it", "markdown": "Imagine."})
    call(act_r.handle, {"kind": "explain", "approach": "analogy", "concept": {"id": "c", "name": "n"}, "previousExplanations": [{"approach": "formal", "title": "Definition"}]})
    txt = json.dumps(st.calls[0]["messages"]); assert "APPROACH TO USE: analogy" in txt and "formal: Definition" in txt


# ------------------------------------------------------------------ auth, limits, health
def test_requires_sign_in():
    from _lib.http import run, Req
    r = run(check_r.handle, Req("POST", "/", {}, b"{}"))
    assert r.status == 401 and r.data["error"]["code"] == "sign_in_required"

def test_dev_auth_refused_in_production(monkeypatch):
    monkeypatch.setenv("VERCEL_ENV", "production")
    r = call(check_r.handle, {})
    assert r.status in (401, 500, 503)

def test_rate_limit(monkeypatch):
    monkeypatch.setenv("RATE_AI_PER_HOUR", "3"); use(monkeypatch, {"reply": "ok"})
    codes = [call(tutor_r.handle, {"messages": [{"role": "user", "content": "hi"}]}, uid="rl").status for _ in range(5)]
    assert codes[:3] == [200] * 3 and codes[3:] == [429, 429]

def test_oversized_body_rejected():
    from _lib.http import run, Req
    r = run(check_r.handle, Req("POST", "/", {"authorization": "Bearer dev:z"}, b"x" * 5_000_000))
    assert r.status == 413

def test_errors_never_leak_stack_traces(monkeypatch):
    monkeypatch.setattr(ai, "transport", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("secret-internal-path /srv/x")))
    r = call(check_r.handle, {"question": {"prompt": "p", "rubric": {"keyPoints": ["k"]}}, "answer": "a"})
    assert r.status >= 500 and "secret-internal-path" not in json.dumps(r.data) and "Traceback" not in json.dumps(r.data)

def test_health_never_exposes_secrets(monkeypatch):
    from _lib.http import run, Req
    r = run(health.handle, Req("GET", "/", {}, b""), auth=False)
    assert "test-key" not in json.dumps(r.data) and r.data["ai"]["configured"] is True

def test_mathcheck_is_safe():
    for evil in ("__import__('os').system('x')", "().__class__", "open('f')", "x.y", "lambda: 1"):
        with pytest.raises(mathcheck.MathError): mathcheck.evaluate(evil)
    assert mathcheck.equivalent("2*(x+1)", "2*x+2") and not mathcheck.equivalent("x^2", "2*x")


def test_prompts_document_every_format_marker_the_validators_require():
    from _lib import prompts
    for needle in ("{{1}}", "correctOptionIds", "answerExpr", "keyPoints", "CORRECT order", "wrongPatterns"):
        assert needle in prompts.BASE, needle
