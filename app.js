(function () {
  "use strict";
  var E = window.ZenEngine, store = window.ZenStore;
  var main = document.getElementById("main");
  var CHUNKS = { tiny: 3, small: 5, medium: 8 };
  var active = null; // { space, session, current, picked, hesitations }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid() { return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function show(html) { main.innerHTML = html; main.focus({ preventScroll: true }); window.scrollTo(0, 0); }

  function orb(cls) {
    return '<div class="orb-wrap"><div class="orb ' + (cls || "") + '" aria-hidden="true">' +
      '<svg viewBox="0 0 100 100"><defs><radialGradient id="g" cx="35%" cy="30%" r="75%">' +
      '<stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#a9bde0"/><stop offset="1" stop-color="#7fa78f"/></radialGradient></defs>' +
      '<circle cx="50" cy="50" r="46" fill="url(#g)"/>' +
      '<path d="M33 46 q6 5 12 0" stroke="#4a5a63" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M55 46 q6 5 12 0" stroke="#4a5a63" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M42 62 q8 6 16 0" stroke="#4a5a63" stroke-width="3" fill="none" stroke-linecap="round"/></svg></div></div>';
  }

  /* ------------------------------ Home ------------------------------ */
  function home() {
    active = null;
    var spaces = store.data.spaces;
    var list = "";
    if (spaces.length) {
      list = '<section class="card fade"><h2>Pick up where you like</h2><div class="spaces">' +
        spaces.map(function (s) {
          var sess = new E.Session(s.plan, s.saved, s.chunkSize);
          var pct = Math.round(sess.progress() * 100);
          return '<div class="space"><div><strong>' + esc(s.title) + '</strong><div class="meter" role="img" aria-label="Growth so far"><i style="width:' + pct + '%"></i></div></div>' +
            '<button class="btn secondary" data-open="' + esc(s.id) + '">Open</button></div>';
        }).join("") + "</div></section>";
    }
    show(
      orb() +
      '<h1 class="center">What would you like to learn?</h1>' +
      '<p class="center soft">Take your time. There are no timers, no scores to chase and nothing you can lose here.</p>' +
      '<form class="card fade" id="newForm">' +
        '<div class="field"><label for="topic">I want to learn…</label>' +
        '<textarea id="topic" rows="3" placeholder="For example: how photosynthesis works, for my biology test on Friday"></textarea></div>' +
        '<details class="more"><summary>Add notes, links or files (optional)</summary>' +
          '<div class="field"><label for="notes">Paste notes or a passage</label><textarea id="notes" rows="5" placeholder="Anything from class, a textbook or an article"></textarea></div>' +
          '<div class="field"><label for="links">Links, one per line</label><textarea id="links" rows="2" placeholder="https://…"></textarea>' +
          '<p class="small soft">Web pages are read by the AI helper. Videos need a transcript pasted into notes.</p></div>' +
          '<div class="field"><label for="file">Text files</label><input type="file" id="file" accept=".txt,.md,.csv" multiple></div>' +
        '</details>' +
        '<div class="field"><label id="chunkLabel">How big should each sitting feel?</label>' +
          '<div class="chips" role="radiogroup" aria-labelledby="chunkLabel">' +
          '<label class="chip"><input type="radio" name="chunk" value="tiny"><span>Tiny · 3 questions</span></label>' +
          '<label class="chip"><input type="radio" name="chunk" value="small" checked><span>Small · 5 questions</span></label>' +
          '<label class="chip"><input type="radio" name="chunk" value="medium"><span>Medium · 8 questions</span></label>' +
          '</div><p class="small soft" style="margin-top:8px">You can stop after any chunk. Your place is always saved.</p></div>' +
        '<div class="row"><button class="btn" type="submit">Shape my learning plan</button>' +
        '<button class="btn secondary" type="button" id="sampleBtn">Try a sample first</button></div>' +
      '</form>' + list
    );
    document.getElementById("newForm").addEventListener("submit", function (e) { e.preventDefault(); createFromForm(); });
    document.getElementById("sampleBtn").addEventListener("click", function () {
      var chunk = (document.querySelector("input[name=chunk]:checked") || {}).value || "small";
      addSpace(JSON.parse(JSON.stringify(window.ZEN_SAMPLE)), CHUNKS[chunk]);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-open]"), function (b) {
      b.addEventListener("click", function () { openSpace(b.getAttribute("data-open")); });
    });
  }

  function readFiles(input) {
    var files = Array.prototype.slice.call((input && input.files) || [], 0, 5);
    return Promise.all(files.map(function (f) {
      return new Promise(function (res) {
        if (f.size > 400000) return res("");
        var r = new FileReader();
        r.onload = function () { res(String(r.result)); };
        r.onerror = function () { res(""); };
        r.readAsText(f);
      });
    })).then(function (parts) { return parts.join("\n\n"); });
  }

  function createFromForm() {
    var topic = document.getElementById("topic").value.trim();
    var notes = document.getElementById("notes").value.trim();
    var links = document.getElementById("links").value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 5);
    var chunk = (document.querySelector("input[name=chunk]:checked") || {}).value || "small";
    if (!topic && !notes && !links.length) { document.getElementById("topic").focus(); return; }
    readFiles(document.getElementById("file")).then(function (fileText) {
      building({ topic: topic, notes: (notes + "\n\n" + fileText).trim(), links: links, chunk: CHUNKS[chunk] });
    });
  }

  /* --------------------------- Plan building --------------------------- */
  function building(req) {
    show(orb() + '<h1 class="center">Shaping your plan…</h1><p class="center soft">Breathe easy. This only takes a moment.</p>');
    var title = req.topic ? req.topic.split("\n")[0].slice(0, 60) : "My notes";

    function useLocal() {
      if (/photosynthesis/i.test(req.topic) && !req.notes) return JSON.parse(JSON.stringify(window.ZEN_SAMPLE));
      return req.notes.length >= 200 ? E.planFromNotes(title, req.notes) : null;
    }
    function fail(msg) {
      show(orb() + '<h1 class="center">Let\'s try another way</h1><div class="notice">' + esc(msg) + "</div>" +
        '<div class="row" style="justify-content:center"><button class="btn" id="back">Go back</button>' +
        '<button class="btn secondary" id="sample">Open the sample</button></div>');
      document.getElementById("back").onclick = home;
      document.getElementById("sample").onclick = function () { addSpace(JSON.parse(JSON.stringify(window.ZEN_SAMPLE)), req.chunk); };
    }

    var ctl = new AbortController();
    var t = setTimeout(function () { ctl.abort(); }, 45000);
    var canApi = /^https?:$/.test(location.protocol);
    var attempt = canApi
      ? fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
          body: JSON.stringify({ topic: req.topic, notes: req.notes.slice(0, 20000), links: req.links }) })
        .then(function (r) { if (!r.ok) throw new Error("api"); return r.json(); })
        .then(function (p) { if (!E.validatePlan(p)) throw new Error("shape"); return p; })
      : Promise.reject(new Error("offline"));

    attempt.catch(function () { return useLocal(); })
      .then(function (plan) {
        clearTimeout(t);
        if (plan && E.validatePlan(plan)) return addSpace(plan, req.chunk);
        fail("The AI helper isn't connected in this preview, so I can only build a plan from notes you paste (a few paragraphs works well) or from the sample. Nothing was lost.");
      });
  }

  function addSpace(plan, chunkSize) {
    var space = { id: uid(), title: plan.title || "My plan", plan: plan, chunkSize: chunkSize, saved: null, created: Date.now() };
    store.data.spaces.unshift(space);
    store.save();
    overview(space);
  }

  function openSpace(id) {
    var s = store.data.spaces.filter(function (x) { return x.id === id; })[0];
    if (s) overview(s);
  }

  /* ------------------------------ Overview ------------------------------ */
  function overview(space) {
    var sess = new E.Session(space.plan, space.saved, space.chunkSize);
    active = { space: space, session: sess };
    var items = space.plan.concepts.map(function (c) {
      var done = sess.state.concepts[c.id].done;
      return '<li class="' + (done ? "done" : "") + '"><span class="dot"></span><div><strong>' + esc(c.name) + "</strong>" +
        (c.summary ? '<div class="soft small">' + esc(c.summary) + "</div>" : "") + "</div></li>";
    }).join("");
    var started = sess.state.seenIds.length > 0;
    show(
      orb("small") +
      "<h1>" + esc(space.title) + "</h1>" +
      '<p class="soft">Here is a gentle path. There\'s no deadline and no right order to feel rushed about. Each sitting is about ' + space.chunkSize + " questions.</p>" +
      '<ul class="plan-list">' + items + "</ul>" +
      '<div class="row"><button class="btn" id="go">' + (started ? "Continue gently" : "Begin") + '</button>' +
      '<button class="ghost" id="homeBtn">Back to all spaces</button></div>'
    );
    document.getElementById("go").onclick = function () { nextQuestion(); };
    document.getElementById("homeBtn").onclick = home;
  }

  /* ------------------------------ Questions ------------------------------ */
  function garden(sess) {
    return '<div class="garden" role="img" aria-label="Your growth so far">' +
      sess.plan.concepts.map(function (c) {
        var g = sess.state.concepts[c.id].growth;
        return '<span class="sprout"><i style="height:' + (6 + Math.round(g / 3 * 24)) + 'px"></i></span>';
      }).join("") + "</div>";
  }

  function nextQuestion() {
    var sess = active.session;
    if (sess.chunkComplete()) return chunkDone();
    var n = sess.next();
    if (!n) return allDone();
    active.current = n; active.picked = null; active.hesitations = 0;
    var q = n.question;
    show(
      '<div class="session-top">' + garden(sess) + '<button class="ghost" id="pause">Rest here</button></div>' +
      '<section class="card fade"><div class="concept-tag">' + esc(n.concept.name) + "</div>" +
      '<div class="prompt" id="prompt">' + esc(q.prompt) + "</div>" +
      '<div class="opts" id="opts" role="group" aria-labelledby="prompt">' +
      q.options.map(function (o, i) { return '<button class="opt" data-i="' + i + '">' + esc(o) + "</button>"; }).join("") +
      '</div><div id="zone"><button class="unsure" id="unsure">I\'m not sure yet</button></div></section>'
    );
    var opts = Array.prototype.slice.call(document.querySelectorAll(".opt"));
    opts.forEach(function (b) {
      b.onclick = function () {
        var i = +b.getAttribute("data-i");
        if (active.picked !== null && active.picked !== i) active.hesitations += 1;
        active.picked = i;
        opts.forEach(function (x) { x.classList.toggle("picked", x === b); });
        document.getElementById("zone").innerHTML = '<div class="row" style="margin-top:16px"><button class="btn" id="check">Check my answer</button>' +
          '<button class="unsure" id="unsure2">I\'m not sure yet</button></div>';
        document.getElementById("check").onclick = function () { answer(q.options[i], i); };
        document.getElementById("unsure2").onclick = function () { answer(null, -1); };
      };
    });
    document.getElementById("unsure").onclick = function () { answer(null, -1); };
    document.getElementById("pause").onclick = restHere;
  }

  function answer(choice, idx) {
    var n = active.current, q = n.question, sess = active.session;
    var outcome = choice === null ? "unsure" : (choice === q.answer ? "correct" : "incorrect");
    sess.record(n.concept, q, outcome, active.hesitations);
    active.space.saved = sess.snapshot();
    store.save();

    Array.prototype.forEach.call(document.querySelectorAll(".opt"), function (b, i) {
      b.disabled = true;
      var isAns = q.options[i] === q.answer;
      if (outcome === "correct" && isAns) b.classList.add("right");
      else if (outcome === "incorrect" && i === idx) b.classList.add("gentle-miss");
      else if (outcome !== "correct" && isAns) b.classList.add("reveal");
      else b.classList.remove("picked");
    });

    var head, cls;
    if (outcome === "correct") { head = "That's it."; cls = "good"; }
    else if (outcome === "incorrect") { head = "Not quite yet. Here's the idea."; cls = "soft-miss"; }
    else { head = "That's completely fine. Here's the idea."; cls = "info"; }
    document.getElementById("zone").innerHTML =
      '<div class="feedback ' + cls + '" role="status"><strong>' + head + "</strong>" + esc(q.explain || "") +
      '<div class="continue"><button class="btn" id="cont" autofocus>Continue</button></div></div>';
    document.getElementById("cont").onclick = nextQuestion;
    document.getElementById("cont").focus();
  }

  function restHere() { if (active) overview(active.space); }

  /* ------------------------------ Chunk end ------------------------------ */
  function chunkDone() {
    var sess = active.session;
    var finished = sess.finished();
    show(
      orb() + '<h1 class="center">' + (finished ? "You've reached the end of this path." : "Nice and steady.") + "</h1>" +
      '<p class="center soft">' + (finished ? "Come back any time to revisit it, with no pressure." : "Something here has grown. You can keep going, or stop and come back later. Both are good choices.") + "</p>" +
      '<section class="card center">' + garden(sess) + "</section>" +
      '<div class="row" style="justify-content:center">' +
      (finished ? "" : '<button class="btn" id="more">Another small chunk</button>') +
      '<button class="btn secondary" id="stop">Rest for now</button></div>'
    );
    var more = document.getElementById("more");
    if (more) more.onclick = function () { sess.startNextChunk(); nextQuestion(); };
    document.getElementById("stop").onclick = function () { sess.startNextChunk(); home(); };
  }

  function allDone() {
    show(orb() + '<h1 class="center">This whole path is behind you.</h1>' +
      '<p class="center soft">There is nothing left to do here. Rest, or choose something new to explore.</p>' +
      '<div class="row" style="justify-content:center"><button class="btn" id="homeBtn">Choose something new</button></div>');
    document.getElementById("homeBtn").onclick = home;
  }

  /* --------------------------- Breathing pause --------------------------- */
  var bTimer = null;
  function breathe(on) {
    var el = document.getElementById("breathe"), word = document.getElementById("breatheWord");
    el.hidden = !on;
    clearInterval(bTimer);
    if (!on) return;
    var inhale = true; word.textContent = "Breathe in";
    bTimer = setInterval(function () { inhale = !inhale; word.textContent = inhale ? "Breathe in" : "Breathe out"; }, 5000);
    document.getElementById("breatheClose").focus();
  }
  document.getElementById("breatheBtn").onclick = function () { breathe(true); };
  document.getElementById("breatheClose").onclick = function () { breathe(false); };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") breathe(false); });
  document.getElementById("brand").onclick = home;

  store.ready().then(home);
})();
