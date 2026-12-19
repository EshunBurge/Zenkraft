"""Builders for schema-valid model outputs used by the stubbed-transport tests."""
import copy

def mc(i, d=2, prompt=None):
    return {"id": f"q{i}", "format": "mc", "difficulty": d, "prompt": prompt or f"Which statement about idea {i} is true?",
            "options": [{"id": "a", "text": "The rate of change of a quantity relates to the rates of others", "feedback": ""},
                        {"id": "b", "text": "Rates never depend on one another", "misconceptionId": "indep", "feedback": "Think about what links the two quantities."}],
            "correctOptionIds": ["a"], "hints": ["Think about what connects them."], "explanation": "Linked quantities change together.",
            "walkthrough": [{"title": "Identify", "markdown": "Name the quantities."}, {"title": "Relate", "markdown": "Write the equation linking them."}]}

def numeric(i, d=3, answer=39.9987, expr="12.01*6/(12.01*6+1.008*12+16*6)*100"):
    return {"id": f"n{i}", "format": "numeric", "difficulty": d, "prompt": "Percent carbon by mass in glucose?", "answer": answer, "expr": expr, "tolerance": 0.05,
            "wrongPatterns": [{"value": 33.3, "misconceptionId": "atoms", "feedback": "You counted atoms, not mass."}],
            "hints": ["Use molar masses."], "explanation": "Mass of carbon over molar mass.",
            "walkthrough": [{"title": "Mass of C", "markdown": "6 x 12.01"}, {"title": "Divide", "markdown": "Over 180.16"}]}

def concept(cid="related-rates", questions=None):
    qs = questions or [mc(1, 1), mc(2, 2), mc(3, 2), mc(4, 3), mc(5, 3), mc(6, 4), mc(7, 4), numeric(8, 3)]
    return {"conceptId": cid, "intro": {"keyIdea": "Linked quantities change together.", "markdown": "When two quantities are linked, their rates are linked too."},
            "explanation": {"steps": [{"title": "Linked", "markdown": "If $x^2+y^2=100$ then both change.",
                                       "diagram": {"xRange": [-1, 11], "yRange": [-1, 11], "elements": [{"t": "fn", "expr": "sqrt(r^2-x^2)"}], "params": [{"name": "r", "min": 5, "max": 10, "step": 1, "value": 10}]}},
                                      {"title": "Differentiate", "markdown": "Differentiate with respect to time."}]},
            "workedExample": {"problem": "A ladder slides.", "steps": [{"title": "Draw", "markdown": "Sketch."}, {"title": "Relate", "markdown": "Pythagoras."}], "answer": "-3/4 ft/s"},
            "guided": {"problem": "Try one.", "steps": [mc(90, 2), mc(91, 2)]},
            "questions": qs, "misconceptions": [{"id": "indep", "summary": "Treats rates as independent", "correction": "They are linked by the equation."},
                                               {"id": "atoms", "summary": "Counts atoms not mass", "correction": "Use molar mass."}],
            "review": {"summary": "Linked rates.", "nextSteps": "Try optimisation."}, "sourceRefs": []}

def plan():
    return {"title": "Related Rates", "subject": "AP Calculus", "summary": "Linked rates of change.",
            "units": [{"id": "u1", "title": "Setup", "summary": "s", "lessons": [{"id": "l1", "title": "Setting up", "objective": "Write relations", "conceptIds": ["Implicit", "Relation"]},
                                                                                {"id": "l2", "title": "Solving", "objective": "Solve", "conceptIds": ["solve"]}]}],
            "concepts": [{"id": "Implicit", "name": "Implicit differentiation", "description": "d", "prerequisites": ["Relation"], "familiarity": "unknown",
                          "misconceptions": [{"id": "chain", "summary": "Forgets chain rule", "prerequisiteConceptId": "Relation"}], "sourceRefs": [{"chunkId": "m1:c1", "quote": "Differentiate both sides with respect to t."}]},
                         {"id": "Relation", "name": "Relating quantities", "description": "d", "prerequisites": ["Implicit"], "familiarity": "needs_work", "misconceptions": [], "sourceRefs": [{"chunkId": "nope", "quote": "x"}]},
                         {"id": "solve", "name": "Solving for a rate", "description": "d", "prerequisites": ["Implicit", "ghost"], "familiarity": "unknown", "misconceptions": [], "sourceRefs": []},
                         {"id": "orphan", "name": "Orphan idea", "description": "d", "prerequisites": [], "familiarity": "unknown", "misconceptions": [], "sourceRefs": []}]}

def deep(x): return copy.deepcopy(x)
