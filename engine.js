/* Zenkraft adaptive engine.
 * Design rules (from the brief): no timers, no streaks, no penalties, no leaderboards.
 * Difficulty scales automatically and silently. Growth only ever goes up.
 */
(function (root) {
  "use strict";

  var MIN_LEVEL = 1, MAX_LEVEL = 3;
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };

  function Session(plan, saved, chunkSize) {
    this.plan = plan;
    this.chunkSize = chunkSize || 5;
    saved = saved || {};
    this.state = {
      concepts: saved.concepts || {},
      recent: saved.recent || [],      // last outcomes, 1 = correct, 0 = not yet
      seenIds: saved.seenIds || [],
      lastConcept: saved.lastConcept || null,
      lastWasUnsure: false,
      global: saved.global || 1.6        // overall comfort, shared across concepts
    };
    var self = this;
    plan.concepts.forEach(function (c, i) {
      c.id = c.id || "c" + i;
      c.questions.forEach(function (q, j) { q.id = q.id || c.id + "q" + j; });
      if (!self.state.concepts[c.id]) {
        self.state.concepts[c.id] = { ability: 1.6, correct: 0, growth: 0, cooldown: 0, done: false };
      }
    });
    this.answeredInChunk = 0;
  }

  Session.prototype._unseen = function (c) {
    var seen = this.state.seenIds;
    return c.questions.filter(function (q) { return seen.indexOf(q.id) === -1; });
  };

  // The level the learner actually receives. They never see this number.
  Session.prototype.effectiveLevel = function (concept) {
    var m = this.state.concepts[concept.id];
    var level = Math.round(0.5 * m.ability + 0.5 * this.state.global);
    var r = this.state.recent.slice(-3);
    if (r.length >= 2) {
      var acc = r.reduce(function (a, b) { return a + b; }, 0) / r.length;
      if (acc < 0.67) level -= 1;          // quietly step down
      if (acc === 0) level -= 1;           // and a little more if things feel hard
    }
    if (this.state.lastWasUnsure) level -= 1;
    return clamp(level, MIN_LEVEL, MAX_LEVEL);
  };

  Session.prototype._refreshDone = function (c) {
    var m = this.state.concepts[c.id];
    var left = this._unseen(c).length;
    if (m.correct >= 2 || left === 0) { m.done = true; m.growth = 3; }
  };

  Session.prototype.finished = function () {
    var self = this;
    return this.plan.concepts.every(function (c) {
      self._refreshDone(c);
      return self.state.concepts[c.id].done;
    });
  };

  Session.prototype.next = function () {
    var self = this, last = this.state.lastConcept, best = null;
    var r3 = this.state.recent.slice(-3);
    var flowing = r3.length === 3 && r3.every(function (x) { return x === 1; });
    this.plan.concepts.forEach(function (c, idx) {
      self._refreshDone(c);
      var m = self.state.concepts[c.id];
      var cands = self._unseen(c);
      if (m.done || !cands.length) return;
      var level = self.effectiveLevel(c);
      cands.forEach(function (q) {
        // Lower score wins. Mismatch with the wanted level matters most, so a struggling
        // learner is offered gentler questions from other concepts before a hard one here.
        var score = Math.abs(q.level - level) * 10 + (flowing ? (q.level < level ? 4 : 0) : (q.level > level ? 4 : 0)) +
          (m.cooldown > 0 ? 5 : 0) + (c.id === last ? 3 : 0) + idx * 0.1 + q.level * 0.01;
        if (!best || score < best.score) best = { score: score, concept: c, question: q };
      });
    });
    if (!best) return null;
    return { concept: best.concept, question: best.question, servedLevel: best.question.level };
  };

  /* outcome: "correct" | "incorrect" | "unsure"
   * hesitations: how many times they changed their mind (soft signal) */
  Session.prototype.record = function (concept, question, outcome, hesitations) {
    var s = this.state, m = s.concepts[concept.id];
    s.seenIds.push(question.id);
    s.lastConcept = concept.id;
    Object.keys(s.concepts).forEach(function (k) { s.concepts[k].cooldown -= 1; });

    var h = hesitations || 0;
    if (outcome === "correct") {
      var up = h > 1 ? 0.15 : 0.3;
      m.ability = clamp(m.ability + up, MIN_LEVEL, MAX_LEVEL);
      s.global = clamp(s.global + up * 0.6, MIN_LEVEL, MAX_LEVEL);
      m.correct += 1;
      m.growth = Math.min(3, m.growth + 1);
      s.recent.push(1);
      s.lastWasUnsure = false;
    } else {
      // Not-yet answers never subtract growth. They quietly lower the next challenge.
      var down = outcome === "unsure" ? 0.25 : 0.4;
      m.ability = clamp(m.ability - down, MIN_LEVEL, MAX_LEVEL);
      s.global = clamp(s.global - down * 0.6, MIN_LEVEL, MAX_LEVEL);
      m.growth = Math.min(3, m.growth + 0.5);
      m.cooldown = 1;                       // come back to it, but not immediately
      s.recent.push(0);
      s.lastWasUnsure = outcome === "unsure";
    }
    if (s.recent.length > 8) s.recent.shift();
    this.answeredInChunk += 1;
    this._refreshDone(concept);
  };

  Session.prototype.chunkComplete = function () { return this.answeredInChunk >= this.chunkSize; };
  Session.prototype.startNextChunk = function () { this.answeredInChunk = 0; };

  // Growth only goes up, so this can never go down.
  Session.prototype.progress = function () {
    var s = this.state;
    var total = this.plan.concepts.length * 3, got = 0;
    this.plan.concepts.forEach(function (c) { got += s.concepts[c.id].growth; });
    return got / total;
  };

  Session.prototype.snapshot = function () {
    return JSON.parse(JSON.stringify({
      concepts: this.state.concepts, recent: this.state.recent,
      seenIds: this.state.seenIds, lastConcept: this.state.lastConcept, global: this.state.global
    }));
  };

  /* ---------- Local plan builder from pasted notes (no AI needed) ---------- */
  var STOP = "about,after,again,because,before,between,could,during,every,other,their,there,these,those,through,which,while,would,should,being,where,under,within,without".split(",");

  function sentences(text) {
    return text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length >= 45 && s.length <= 260; });
  }
  function keyword(s) {
    var words = s.replace(/[^A-Za-z0-9\- ]/g, " ").split(/\s+/)
      .filter(function (w) { return w.length >= 6 && STOP.indexOf(w.toLowerCase()) === -1; });
    // skip the first word of the sentence, it is often just a capitalised opener
    var inner = words.filter(function (w) { return s.indexOf(w) > 0; });
    var list = inner.length ? inner : words;
    list.sort(function (a, b) { return b.length - a.length; });
    return list[0] || null;
  }
  function pick(arr, n, not) {
    var pool = arr.filter(function (x) { return x.toLowerCase() !== not.toLowerCase(); });
    var out = [], i = 0;
    while (out.length < n && i < pool.length * 3) {
      var c = pool[(i * 7 + pool.length) % pool.length];
      if (out.indexOf(c) === -1) out.push(c);
      i++;
    }
    return out;
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function planFromNotes(title, text) {
    var sents = sentences(text);
    var items = sents.map(function (s) { return { s: s, k: keyword(s) }; }).filter(function (x) { return x.k; });
    if (items.length < 4) return null;
    var pool = items.map(function (x) { return x.k; });
    var concepts = [], size = 2;
    for (var i = 0; i < items.length; i += size) {
      var group = items.slice(i, i + size);
      if (group.length < 1) continue;
      var qs = [];
      group.forEach(function (it, gi) {
        var blank = it.s.replace(it.k, "_____");
        var d = pick(pool, 3, it.k);
        var ctx = gi > 0 || i > 0 ? (items[i + gi - 1] ? items[i + gi - 1].s + " " : "") : "";
        qs.push({ level: 1, prompt: "Which word fits here?\n" + blank, options: shuffle([it.k, d[0]]), answer: it.k,
          explain: "The sentence reads: " + it.s });
        qs.push({ level: 2, prompt: "Which word completes this idea?\n" + blank, options: shuffle([it.k].concat(d)), answer: it.k,
          explain: "The sentence reads: " + it.s });
        qs.push({ level: 3, prompt: "Read this passage, then choose the missing word.\n" + ctx + blank, options: shuffle([it.k].concat(d)), answer: it.k,
          explain: "The sentence reads: " + it.s });
      });
      concepts.push({
        name: "Idea " + (concepts.length + 1) + ": " + group[0].s.split(" ").slice(0, 6).join(" ") + "…",
        summary: group.map(function (g) { return g.s; }).join(" "),
        questions: qs
      });
    }
    return { title: title || "My notes", concepts: concepts, source: "local" };
  }

  /* Basic structural check, mirrored in api/plan.py */
  function validatePlan(p) {
    if (!p || typeof p !== "object" || !Array.isArray(p.concepts) || !p.concepts.length) return false;
    return p.concepts.every(function (c) {
      return c && typeof c.name === "string" && Array.isArray(c.questions) && c.questions.length >= 2 &&
        c.questions.every(function (q) {
          return q && typeof q.prompt === "string" && Array.isArray(q.options) && q.options.length >= 2 &&
            q.options.indexOf(q.answer) !== -1 && [1, 2, 3].indexOf(q.level) !== -1;
        });
    });
  }

  var api = { Session: Session, planFromNotes: planFromNotes, validatePlan: validatePlan };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ZenEngine = api;
})(typeof window !== "undefined" ? window : this);
