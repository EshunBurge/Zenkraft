"""The fake model used by the end-to-end tests must itself satisfy the real validators, or those tests prove nothing."""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "e2e"))
import fake_model, pytest
from conftest import call
from _lib import ai
from _lib.routes import plan as plan_r, lesson as lesson_r, activity as act_r


def test_fake_model_passes_real_validation(monkeypatch):
    monkeypatch.setattr(ai, "transport", fake_model.transport); monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    mats = [{"id": "m1", "name": "packet.pdf", "chunks": [{"id": "m1:0", "label": "p.1", "text": "Related rates problems connect the rates of change of quantities."}, {"id": "m1:1", "label": "p.2", "text": "Implicit differentiation applies the chain rule to both sides."}]}]
    p = call(plan_r.handle, {"prompt": "AP Calculus related rates", "materials": mats}).data
    assert p["ok"] and len(p["concepts"]) >= 2 and all(c["sourceRefs"] for c in p["concepts"])
    c = p["concepts"][1]
    l = call(lesson_r.handle, {"concept": {"id": c["id"], "name": c["name"], "description": c["description"]}, "chunks": mats[0]["chunks"]}).data
    assert l["ok"] and l["verification"]["questionsDropped"] == 0 and {q["format"] for q in l["questions"]} >= {"mc", "numeric", "math", "fill", "order", "match", "free", "steps"}
    for kind in ("explain", "example", "breakdown", "misconception", "intro", "question"):
        a = call(act_r.handle, {"kind": kind, "concept": {"id": "c", "name": "n"}, "difficulty": 3, "format": "numeric", "approach": "visual"}).data
        assert a["ok"], (kind, a)
