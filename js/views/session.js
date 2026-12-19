import { html, icon, raw, esc } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { state } from '../core/store.js';
import { debounce, friendlyError, clone } from '../core/util.js';
import { previewTeX } from '../core/mathexpr.js';
import { rich, richInline, renderTeX } from '../ui/richtext.js';
import { diagramHTML } from '../ui/diagram.js';
import { mascotSVG } from '../ui/mascot.js';
import { questionHTML, newQS, leaf } from '../ui/questions.js';
import { toast, modal } from '../ui/shell.js';
import { evaluate_, GENERIC, correctAnswerText, isBlank } from '../learn/evaluate.js';
import { getPlan, loadLearner, saveLearner, savePlan } from '../services/plans.js';
import { getContent, generateActivity, appendExtra, probesOf } from '../services/content.js';
import { api } from '../services/api.js';
import { loadChat, saveChat, ask } from '../services/tutor.js';
import { savePrefs } from '../services/settings.js';
import { db } from '../services/db.js';
import * as Adaptive from '../adaptive/index.js';

const locked = (qs) => qs.status === 'right' || qs.status === 'revealed';

export async function render(root, { planId, conceptId }) {
  const plan = await getPlan(planId);
  if (!plan) { root.innerHTML = '<div class="page"><div class="empty"><p>That plan could not be found.</p><a class="btn" href="#/learning">Back to My Learning</a></div></div>'; return; }
  document.title = plan.title + ' · Zenkraft';
  const S = { plan, model: await loadLearner(plan), session: Adaptive.createSession(), view: { kind: 'loading', text: 'Opening your plan' }, content: {}, chat: await loadChat(planId), tutorOpen: false, tutorBusy: false, focus: !!state.prefs?.focusDefault, notice: '', ctl: new AbortController(), reset: false, tutorBig: false, alive: true };
  const ctx = () => ({ plan: S.plan, bank: (cid) => { const c = S.content[cid]; return c ? [...c.questions, ...(c.extra || [])] : []; } });
  const concept = (id = S.session.conceptId) => S.plan.concepts.find((c) => c.id === id);
  const lessonOf = (id) => S.plan.units.flatMap((u) => u.lessons).find((l) => l.conceptIds.includes(id));
  const miscMap = (cid) => { const m = {}; (concept(cid)?.misconceptions || []).forEach((x) => { m[x.id] = x; }); (S.content[cid]?.misconceptions || []).forEach((x) => { m[x.id] = x; }); return m; };

  /* ---------- persistence ---------- */
  const persistNow = async () => {
    try {
      await saveLearner(planId, S.model);
      await db.set(`plans/${planId}/data/session`, { session: S.session, view: serial(S.view), updatedAt: Date.now() });
      if (S.session.conceptId && S.plan.lastConceptId !== S.session.conceptId) { const fresh = await getPlan(planId); fresh.lastConceptId = S.session.conceptId; S.plan = await savePlan(fresh); }
    } catch (e) { console.error('save failed', e); }
  };
  const persist = debounce(persistNow, 700);
  const serial = (v) => (v.kind === 'loading' || v.kind === 'error' ? { kind: 'resume' } : v);
  const flush = () => { persist.cancel(); persistNow(); };
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide); addEventListener('pagehide', flush);

  /* ---------- view helpers ---------- */
  const setView = (v) => { S.view = v; draw(); };
  const guidedQ = (cid) => { const g = S.content[cid].guided; return { id: 'guided:' + cid, format: 'steps', difficulty: 1, prompt: g.problem, diagram: g.diagram, steps: g.steps, hints: g.steps[0]?.hints || ['Take it one step at a time.'], explanation: '', walkthrough: g.steps[0]?.walkthrough || [], probes: [] }; };
  const getQ = (v) => (v.guided ? guidedQ(v.conceptId) : [...(S.content[v.conceptId]?.questions || []), ...(S.content[v.conceptId]?.extra || [])].find((q) => q.id === v.qid));
  const ensureContent = async (cid) => { if (!S.content[cid]) S.content[cid] = await getContent(S.plan, cid, { signal: S.ctl.signal }); return S.content[cid]; };
  const learnerCtx = () => ({ ...(S.plan.prefs || {}) });

  const load = (text, sub = '') => setView({ kind: 'loading', text, sub });
  const fail = (e, retry) => (console.error('session error', e), setView({ kind: 'error', error: friendlyError(e), retry }));

  /* ---------- flow ---------- */
  async function advance() {
    if (!S.alive) return;
    try {
      const cid0 = S.session.conceptId || Adaptive.recommend(S.model, ctx()).next;
      if (!cid0) return setView({ kind: 'plan_done' });
      S.session.conceptId = cid0;
      const c0 = concept(cid0), has = !!S.content[cid0];
      if (!has) load(`Writing “${c0.name}”`, 'Your lesson is being written from your materials. The first one can take up to a minute.');
      await ensureContent(cid0);
      const d = Adaptive.nextActivity(S.model, ctx(), S.session);
      Adaptive.commit(S.model, S.session, d);
      await present(d);
    } catch (e) { if (e.code !== 'cancelled') fail(e, advance); }
  }
  async function present(d) {
    const cid = d.conceptId, c = concept(cid);
    switch (d.type) {
      case 'teach': await ensureContent(cid); S.notice = d.detour ? `A short side-step: ${c.name}. It builds toward ${concept(d.forConceptId)?.name || 'what you were doing'}.` : ''; return setView({ kind: 'teach', conceptId: cid, idx: 0, reveal: 0, checks: {} });
      case 'prerequisite': S.notice = ''; return advance();
      case 'return': S.notice = `Back to ${c.name}.`; return advance();
      case 'diagnostic_result': return advance();
      case 'guided': return setView({ kind: 'question', conceptId: cid, qid: 'guided:' + cid, guided: true, qs: newQS(guidedQ(cid)), panel: null });
      case 'question': {
        if (d.source === 'bank') { const q = getQ({ conceptId: cid, qid: d.questionId }); return setView({ kind: 'question', conceptId: cid, qid: q.id, qs: newQS(q), panel: null }); }
        load('Preparing a question');
        const out = await generateActivity(S.plan, cid, { kind: 'question', difficulty: d.difficulty, format: d.format, scaffold: d.scaffold, avoidPrompts: d.avoidPrompts, targetMisconception: d.targetMisconception, learner: learnerCtx(), misconception: d.targetMisconception ? miscMap(cid)[d.targetMisconception] : undefined }, { signal: S.ctl.signal });
        const q = out.question; q.id = `gen-${S.model.tick}-${cid}`.slice(0, 60); q.probes = probesOf(q);
        (S.content[cid].extra ||= []).push(q); appendExtra(S.plan, cid, q).catch(() => {});
        return setView({ kind: 'question', conceptId: cid, qid: q.id, qs: newQS(q), panel: null });
      }
      case 'misconception': case 'explain': {
        load(d.type === 'explain' ? 'Finding another way in' : 'Looking at that more closely');
        const m = d.misconceptionId ? miscMap(cid)[d.misconceptionId] : null;
        const out = await generateActivity(S.plan, cid, { kind: d.type, approach: d.approach, misconception: m ? { id: m.id, summary: m.summary, correction: m.correction } : undefined, previousExplanations: S.model.concepts[cid].approaches.map((a) => ({ approach: a, title: a })), learner: learnerCtx() }, { signal: S.ctl.signal });
        if (d.type === 'explain') Adaptive.recordExplanation(S.model, cid, d.approach); else Adaptive.recordMisconceptionAddressed(S.model, cid, d.misconceptionId);
        return setView({ kind: 'activity', conceptId: cid, activity: out, check: out.check ? { q: out.check, qs: newQS(out.check) } : null });
      }
      case 'concept_complete': return setView({ kind: 'complete', conceptId: cid, recommend: d.recommend });
      case 'plan_complete': return setView({ kind: 'plan_done' });
      default: return advance();
    }
  }

  /* ---------- drawing ---------- */
  const mascotFor = (v) => (v.kind === 'loading' ? 'working' : v.kind === 'complete' || v.kind === 'plan_done' ? 'glad' : v.kind === 'question' && leaf(getQ(v), v.qs).qs.hints > 0 ? 'hint' : 'idle');
  function draw() {
    const el = document.activeElement, keep = el?.id, caret = el?.selectionStart;
    const v = S.view, c = concept(v.conceptId || S.session.conceptId);
    const sess = root.querySelector('.session');
    if (!sess) { root.innerHTML = String(shell()); wire(); } else { sess.dataset.focus = String(S.focus); sess.dataset.tutor = S.tutorOpen ? 'open' : 'closed'; }
    root.querySelector('#s-title').textContent = c ? c.name : S.plan.title;
    root.querySelector('#s-crumb').textContent = c ? (lessonOf(c.id)?.title || S.plan.title) : '';
    root.querySelector('#s-work-inner').innerHTML = String(body(v));
    mathPreview();
    if (keep) { const n = root.querySelector('#' + CSS.escape(keep)); if (n) { n.focus({ preventScroll: true }); if (caret != null && n.setSelectionRange) try { n.setSelectionRange(caret, caret); } catch { /* not text */ } } }
    persist();
  }
  const shell = () => html`<div class="session" data-focus="${S.focus}" data-tutor="${S.tutorOpen ? 'open' : 'closed'}">
    <header class="s-bar"><button class="btn quiet sm icon-only" data-action="s-leave" aria-label="Pause and go back to My Learning">${icon('chevron-left')}</button><div class="grow" style="min-width:0"><div class="crumb" id="s-crumb"></div><div class="title" id="s-title"></div></div>
      <button class="btn quiet sm" data-action="s-break" title="Break this down into smaller pieces">${icon('split')}<span class="sr-only">Break this down</span><span aria-hidden="true" class="s-lbl">Break it down</span></button>
      <button class="btn quiet sm icon-only" data-action="s-focus" aria-pressed="${S.focus}" aria-label="Focus mode" title="Focus mode">${icon(S.focus ? 'minimize' : 'maximize')}</button>
      <button class="btn quiet sm icon-only" data-action="s-reset" aria-label="Open a quiet reset space" title="Reset space">${icon('wind')}</button>
      <button class="btn quiet sm tutor-toggle" data-action="s-tutor" aria-expanded="${S.tutorOpen}" aria-controls="tutor">${icon('message-circle')}<span>Tutor</span></button>
      <button class="btn secondary sm" data-action="s-leave">Pause</button></header>
    <div class="s-body"><div class="s-work" id="s-work"><div class="s-inner" id="s-work-inner" aria-live="polite"></div></div><aside class="tutor" id="tutor" aria-label="Tutor"></aside></div></div>`;

  function body(v) {
    const notice = S.notice ? html`<div class="notice">${icon('route')}<span>${S.notice}</span></div>` : '';
    switch (v.kind) {
      case 'loading': return html`<div class="gen-state"><span class="mascot-slot">${mascotSVG('working', 100)}</span><h2>${v.text}</h2>${v.sub ? html`<p>${v.sub}</p>` : ''}<button class="btn secondary sm" data-action="s-leave">Pause and come back</button></div>`;
      case 'error': return html`<div class="stage-card stack"><h2>That did not work</h2><p>${v.error.message}</p>${v.error.recovery ? html`<p class="muted">${v.error.recovery}</p>` : ''}<p class="muted small">Nothing was lost. Your progress is saved.</p><div class="row"><button class="btn" data-action="s-retry">Try again</button><button class="btn secondary" data-action="s-leave">Back to My Learning</button></div></div>`;
      case 'teach': return html`${notice}${teachHTML(v)}`;
      case 'question': return html`${notice}${questionStage(v)}`;
      case 'activity': return html`${notice}${activityHTML(v)}`;
      case 'complete': return html`${completeHTML(v)}`;
      case 'plan_done': return html`<div class="stage-card complete"><span class="mascot-slot">${mascotSVG('glad', 110)}</span><h2>You have been through everything in this plan</h2><p class="muted">You can open any idea again whenever you like, or add more material to keep going.</p><div class="row" style="justify-content:center"><a class="btn" href="#/progress/${S.plan.id}">See your stones</a><a class="btn secondary" href="#/create/${S.plan.id}">Add material</a></div></div>`;
      default: return '';
    }
  }

  const mini = (check, idx, v) => { const st = v.checks?.[idx]; return html`<div class="notice" style="flex-direction:column;margin-top:1rem"><b>Quick check</b><div>${richInline(check.prompt)}</div><div class="opts">${check.options.map((o, i) => html`<button class="opt" type="button" aria-pressed="${st?.sel === i}" data-action="t-check" data-step="${idx}" data-i="${i}"><span class="mark"></span><span>${richInline(o)}</span></button>`)}</div>${st ? html`<div class="fb ${st.sel === check.correctIndex ? 'right' : 'think'}">${st.sel === check.correctIndex ? 'Yes. ' : 'Not quite. '}${rich(check.feedback)}</div>` : ''}</div>`; };
  function teachHTML(v) {
    const c = S.content[v.conceptId], cn = concept(v.conceptId), steps = c.explanation.steps, total = 1 + steps.length + 1;
    const i = v.idx; let inner;
    if (i === 0) inner = html`<div class="kicker">Idea</div><h2>${cn.name}</h2><p class="key-idea">${richInline(c.intro.keyIdea)}</p>${rich(c.intro.markdown)}`;
    else if (i <= steps.length) { const st = steps[i - 1]; inner = html`<div class="kicker">Understanding · ${i} of ${steps.length}</div><h2>${st.title}</h2>${rich(st.markdown)}${diagramHTML(st.diagram, `dg-t${i}`)}${st.check ? mini(st.check, i, v) : ''}`; }
    else { const w = c.workedExample, n = Math.min(v.reveal, w.steps.length); inner = html`<div class="kicker">Worked example</div><h2>Watch one go through</h2><div class="q-prompt">${rich(w.problem)}</div>${diagramHTML(w.diagram, 'dg-we')}${w.steps.slice(0, n).map((s, k) => html`<details class="step-card" open><summary><span class="num">${k + 1}</span>${s.title}</summary><div class="body">${rich(s.markdown)}${s.why ? html`<div class="why"><b>Why:</b> ${richInline(s.why)}</div>` : ''}</div></details>`)}${n < w.steps.length ? html`<button class="btn secondary" data-action="t-reveal">${n === 0 ? 'Show the first step' : 'Show the next step'}</button>` : html`<div class="fb right"><b>Result:</b> ${richInline(w.answer)}</div>`}`; }
    const last = i === total - 1;
    return html`<div class="stage-card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div class="grow">${inner}</div><span class="mascot-slot">${mascotSVG(mascotFor(v), 56)}</span></div>
      <div class="step-nav"><div class="dots" aria-label="Step ${i + 1} of ${total}">${Array.from({ length: total }, (_, k) => html`<i class="${k <= i ? 'on' : ''}"></i>`)}</div><div class="row"><button class="btn quiet" data-action="t-back" ${i === 0 ? raw('disabled') : ''}>Back</button><button class="btn" data-action="t-next">${last ? 'Start practising' : 'Continue'} ${icon('arrow-right')}</button></div></div>
      <div class="tools"><button class="btn quiet" data-action="t-skip">Skip to practice</button><button class="btn quiet" data-action="s-known">${icon('check')} I already understand this</button><button class="btn quiet" data-action="s-later">${icon('bookmark')} Come back to this later</button><button class="btn quiet" data-action="s-explain">${icon('lightbulb')} Explain it differently</button></div></div>${panelHTML(v)}`;
  }

  function questionStage(v) {
    const q = getQ(v); if (!q) return html`<div class="stage-card"><p>That question is no longer available.</p><button class="btn" data-action="s-next">Next</button></div>`;
    const L = leaf(q, v.qs), lqs = L.qs, lq = L.q, top = v.qs;
    const hints = (lq.hints || []).slice(0, lqs.hints), walk = (lq.walkthrough || []).slice(0, lqs.walk);
    const subDone = L.parent && lqs.status === 'right' && L.parent.qs.subIdx < L.parent.q.steps.length - 1;
    return html`<div class="stage-card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div class="kicker">${v.guided ? 'Try one together' : 'Practice'}</div><span class="mascot-slot">${mascotSVG(top.status === 'right' ? 'glad' : mascotFor(v), 56)}</span></div>
      ${questionHTML(q, top)}
      ${hints.length ? html`<div class="notice" style="margin-top:1rem">${icon('lightbulb')}<div>${hints.map((h, i) => html`<div><b>Hint ${i + 1}.</b> ${richInline(h)}</div>`)}</div></div>` : ''}
      ${walk.length ? html`<div class="stack" style="margin-top:1rem;--gap:.5rem">${walk.map((s, i) => html`<details class="step-card" open><summary><span class="num">${i + 1}</span>${s.title}</summary><div class="body">${rich(s.markdown)}</div></details>`)}</div>` : ''}
      ${lqs.fb ? html`<div class="fb ${lqs.fb.kind}" role="status">${rich(lqs.fb.text)}${lqs.status === 'revealed' ? html`<p><b>Answer:</b> ${richInline(correctAnswerText(lq))}</p>` : ''}${lqs.status === 'revealed' && lq.walkthrough?.length ? html`<div class="stack" style="--gap:.4rem">${lq.walkthrough.map((s, i) => html`<details class="step-card"><summary><span class="num">${i + 1}</span>${s.title}</summary><div class="body">${rich(s.markdown)}</div></details>`)}</div>` : ''}${lqs.status === 'reconsider' && lqs.attempts >= 1 ? html`<div class="actions"><button class="btn secondary sm" data-action="q-reveal">Show me the solution</button></div>` : ''}</div>` : ''}
      ${!locked(lqs) ? html`<div class="conf" role="group" aria-label="How sure are you? Optional">How sure are you? ${[[1, 'Not sure'], [2, 'Fairly sure'], [3, 'Sure']].map(([n, l]) => html`<button type="button" data-action="q-conf" data-n="${n}" aria-pressed="${lqs.conf === n}">${l}</button>`)}</div><div class="row" style="margin-top:1rem"><button class="btn" data-action="q-submit">${lqs.status === 'reconsider' ? 'Check again' : 'Check answer'}</button></div>` : html`<div class="row" style="margin-top:1rem">${subDone ? html`<button class="btn" data-action="q-nextstep">Next step ${icon('arrow-right')}</button>` : html`<button class="btn" data-action="s-next">Continue ${icon('arrow-right')}</button>`}</div>`}
      <div class="tools"><button class="btn quiet" data-action="q-hint" ${lqs.hints >= (lq.hints || []).length || locked(lqs) ? raw('disabled') : ''}>${icon('lightbulb')} Hint</button><button class="btn quiet" data-action="q-walk" ${lqs.walk >= (lq.walkthrough || []).length || locked(lqs) ? raw('disabled') : ''}>${icon('route')} Walk me through it</button><button class="btn quiet" data-action="s-explain">${icon('refresh-cw')} Explain it differently</button><button class="btn quiet" data-action="s-example">${icon('book-marked')} Show me an example</button><button class="btn quiet" data-action="s-known">${icon('check')} I already understand this</button><button class="btn quiet" data-action="s-later">${icon('bookmark')} Come back to this later</button></div></div>${panelHTML(v)}`;
  }

  function panelHTML(v) {
    const p = v.panel; if (!p) return '';
    if (p.loading) return html`<div class="stage-card" style="margin-top:1rem"><span class="spinner-dots" aria-hidden="true"><i></i><i></i><i></i></span> <span class="muted">${p.loading}</span></div>`;
    const a = p.activity;
    return html`<div class="stage-card" style="margin-top:1rem" id="panel"><div class="row" style="justify-content:space-between"><div class="kicker">${p.kind === 'explain' ? 'Another way to see it' : p.kind === 'example' ? 'Another example' : 'Broken into smaller pieces'}</div><button class="btn quiet sm" data-action="p-close">${v.kind === 'question' ? 'Back to the question' : 'Close'}</button></div><h3>${a.title}</h3>${rich(a.markdown)}${diagramHTML(a.diagram, 'dg-panel')}${(a.steps || []).map((s, i) => html`<details class="step-card" ${p.kind === 'breakdown' && i > 0 ? '' : raw('open')}><summary><span class="num">${i + 1}</span>${s.title}</summary><div class="body">${rich(s.markdown)}</div></details>`)}</div>`;
  }

  function activityHTML(v) {
    const a = v.activity;
    return html`<div class="stage-card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div class="kicker">${v.activity.kind === 'misconception' ? 'Let us look at this closely' : 'Another way in'}</div><span class="mascot-slot">${mascotSVG('idle', 56)}</span></div><h2>${a.title}</h2>${rich(a.markdown)}${diagramHTML(a.diagram, 'dg-act')}${(a.steps || []).map((s, i) => html`<details class="step-card" open><summary><span class="num">${i + 1}</span>${s.title}</summary><div class="body">${rich(s.markdown)}</div></details>`)}
      ${v.check ? html`<div class="notice" style="flex-direction:column;margin-top:1rem"><b>Try it</b>${questionHTML(v.check.q, v.check.qs)}${v.check.qs.fb ? html`<div class="fb ${v.check.qs.fb.kind}">${rich(v.check.qs.fb.text)}</div>` : ''}${!locked(v.check.qs) ? html`<div><button class="btn secondary sm" data-action="q-submit">Check</button></div>` : ''}</div>` : ''}
      <div class="row" style="margin-top:1.3rem"><button class="btn" data-action="s-next">Continue ${icon('arrow-right')}</button></div></div>`;
  }

  function completeHTML(v) {
    const c = S.content[v.conceptId], cn = concept(v.conceptId), rec = v.recommend || Adaptive.recommend(S.model, ctx()), next = rec.next && rec.next !== v.conceptId ? concept(rec.next) : null;
    return html`<div class="stage-card complete"><span class="mascot-slot">${mascotSVG('glad', 100)}</span><h2>${cn.name}</h2><p class="muted">You worked through this one steadily.</p>${c?.review ? html`<div style="text-align:left;width:100%">${rich(c.review.summary)}${c.review.nextSteps ? html`<p class="muted">${richInline(c.review.nextSteps)}</p>` : ''}</div>` : ''}
      <div class="row" style="justify-content:center">${next ? html`<button class="btn" data-action="c-next" data-id="${next.id}">Next: ${next.name} ${icon('arrow-right')}</button>` : html`<a class="btn" href="#/progress/${S.plan.id}">See your stones</a>`}<button class="btn secondary" data-action="c-more">Practise this a bit more</button><button class="btn quiet" data-action="s-leave">Pause for now</button></div></div>`;
  }

  /* ---------- tutor ---------- */
  function drawTutor() {
    const t = root.querySelector('#tutor'); if (!t) return;
    t.dataset.big = String(S.tutorBig);
    t.innerHTML = String(html`<header><span class="mascot-slot">${mascotSVG(S.tutorBusy ? 'working' : 'idle', 36)}</span><div class="grow"><b>Tutor</b><div class="tiny muted">Knows what you are working on</div></div><button class="btn quiet sm icon-only tutor-size" data-action="tt-size" aria-label="${S.tutorBig ? 'Shrink' : 'Expand'} tutor">${icon(S.tutorBig ? 'minimize' : 'maximize')}</button><button class="btn quiet sm icon-only" data-action="s-tutor" aria-label="Close tutor">${icon('x')}</button></header>
      <div class="msgs" id="msgs" role="log" aria-live="polite">${S.chat.length ? '' : html`<div class="msg bot">Ask me anything about this: why a step works, for another example, or to check an idea. I will not just hand over the answer to a question you are still working on, unless you ask me to walk through it.</div>`}${S.chat.map((m, i) => html`<div class="msg ${m.role === 'user' ? 'user' : 'bot'}">${m.role === 'user' ? m.content : rich(m.content)}${m.suggestions?.length && i === S.chat.length - 1 ? html`<div class="sugg">${m.suggestions.filter((s) => s.kind !== 'none').map((s) => html`<button class="btn secondary sm" data-action="tt-sugg" data-kind="${s.kind}" data-label="${s.label}">${s.label}</button>`)}</div>` : ''}</div>`)}${S.tutorBusy ? html`<div class="msg bot"><span class="spinner-dots"><i></i><i></i><i></i></span></div>` : ''}${S.tutorError ? html`<div class="notice warn" role="alert"><span>${S.tutorError.message}</span> <button class="btn quiet sm" data-action="tt-retry">Retry</button></div>` : ''}</div>
      <form data-submit="tt-send"><label class="sr-only" for="tt-in">Message to your tutor</label><textarea class="input" id="tt-in" name="m" rows="1" placeholder="Ask a question…" data-keys="tt-key" ${S.tutorBusy ? raw('disabled') : ''}></textarea><button class="btn icon-only" type="submit" aria-label="Send" ${S.tutorBusy ? raw('disabled') : ''}>${icon('send')}</button></form>`);
    const m = t.querySelector('#msgs'); m.scrollTop = m.scrollHeight;
  }
  const tutorContext = () => {
    const v = S.view, cid = v.conceptId || S.session.conceptId, cs = S.model.concepts[cid], q = v.kind === 'question' ? getQ(v) : null, L = q ? leaf(q, v.qs) : null, revealed = L ? locked(L.qs) : false;
    return { concept: { id: cid, name: concept(cid)?.name }, objective: lessonOf(cid)?.objective || '', question: L ? { prompt: L.q.prompt, answerRevealed: revealed, correctAnswer: revealed ? correctAnswerText(L.q) : undefined } : undefined,
      recentResponses: S.model.log.filter((l) => l.c === cid).slice(-6).map((l) => ({ correct: l.ok, hints: l.h, misconception: l.m })), explanationsGiven: cs?.approaches || [], mastery: cs ? Adaptive.describeConcept(S.model, ctx(), cid).headline : '' };
  };
  async function tutorSend(text) {
    if (!text.trim() || S.tutorBusy) return;
    S.chat.push({ role: 'user', content: text.trim(), ts: Date.now() }); S.tutorBusy = true; S.tutorError = null; drawTutor();
    try { const r = await ask(S.plan, S.chat, tutorContext(), { signal: S.ctl.signal }); S.chat.push({ role: 'assistant', content: r.content, suggestions: r.suggestions, ts: Date.now() }); await saveChat(planId, S.chat.map(({ suggestions, ...m }) => (m.role === 'assistant' ? { ...m, suggestions } : m))); }
    catch (e) { if (e.code !== 'cancelled') S.tutorError = friendlyError(e); }
    S.tutorBusy = false; drawTutor();
  }

  /* ---------- question mechanics ---------- */
  const cur = () => { const v = S.view; const q = getQ(v); return { v, q, L: leaf(q, v.qs) }; };
  const actCheck = () => (S.view.kind === 'activity' ? { q: S.view.check.q, L: { q: S.view.check.q, qs: S.view.check.qs, parent: null } } : null);
  function conclude(v) {
    if (v.observed) return; v.observed = true;
    const q = getQ(v), top = v.qs, subs = top.subs, all = subs || [top];
    const ft = all.every((s) => s.firstTry === true), hints = Math.min(3, all.reduce((n, s) => n + s.hints + (s.walk ? 2 : 0), 0) + (v.guided ? 1 : 0));
    Adaptive.observe(S.model, S.plan, { conceptId: v.conceptId, questionId: q.id, format: q.format, difficulty: q.difficulty || 2, firstTryCorrect: ft, eventuallyCorrect: top.status === 'right', attempts: all.reduce((n, s) => n + s.attempts, 0), hintsUsed: hints, confidence: all.find((s) => s.conf)?.conf || null, misconceptionId: all.find((s) => s.firstMisc)?.firstMisc || null, probes: q.probes || [], revealed: all.some((s) => s.status === 'revealed') });
    persistNow();
  }
  async function submit() {
    const ac = actCheck(); const t = ac ? { v: S.view, q: ac.q, L: ac.L } : cur(); const { v, L } = t; const lq = L.q, lqs = L.qs;
    if (locked(lqs)) return;
    if (isBlank(lq, lqs.answer)) { toast('Add an answer first.'); return; }
    let res;
    if (lq.format === 'free') {
      lqs.fb = { kind: 'think', text: 'Reading your answer…' }; draw();
      try { const r = await api('check', { question: { prompt: lq.prompt, rubric: lq.rubric, misconceptions: Object.values(miscMap(v.conceptId)).map((m) => ({ id: m.id, summary: m.summary })) }, answer: lqs.answer, attempt: lqs.attempts + 1 }, { signal: S.ctl.signal }); res = r.verdict === 'correct' ? { status: 'correct', feedback: r.feedback } : { status: 'wrong', feedback: r.feedback, misconceptionId: r.misconceptionId || null }; }
      catch (e) { lqs.fb = { kind: 'think', text: `${friendlyError(e).message} ${friendlyError(e).recovery || 'Your answer is kept. Try again in a moment.'}` }; draw(); return; }
    } else res = evaluate_(lq, lqs.answer, miscMap(v.conceptId));
    if (res.status === 'invalid') { lqs.fb = { kind: 'think', text: res.feedback }; draw(); return; }
    lqs.attempts += 1; lqs.flags = res.flags || null;
    if (lqs.firstTry === null) { lqs.firstTry = res.status === 'correct'; lqs.firstMisc = res.misconceptionId || null; }
    if (res.status === 'correct') { lqs.status = 'right'; lqs.fb = { kind: 'right', text: (res.feedback && lq.format === 'free' ? res.feedback + '\n\n' : '') + (lq.explanation || (lqs.attempts === 1 ? 'That is right.' : 'You have it.')) }; }
    else { lqs.status = 'reconsider'; lqs.fb = { kind: 'think', text: res.feedback || GENERIC[(lqs.attempts - 1) % GENERIC.length] }; }
    if (v.kind === 'question') { const top = v.qs; if (L.parent) { if (lqs.status === 'right' && top.subIdx >= L.parent.q.steps.length - 1) { top.status = 'right'; conclude(v); } } else if (lqs.status === 'right') conclude(v); }
    draw();
  }

  /* ---------- panels: explain / example / break down ---------- */
  async function openPanel(kind) {
    const v = S.view; if (v.kind !== 'question' && v.kind !== 'teach') return;
    const cid = v.conceptId; const q = v.kind === 'question' ? leaf(getQ(v), v.qs) : null;
    v.panel = { kind, loading: kind === 'explain' ? 'Finding another way to explain it…' : kind === 'example' ? 'Writing a fresh example…' : 'Breaking it into smaller pieces…' }; draw();
    try {
      let params;
      if (kind === 'explain') { const d = Adaptive.onStudentRequest(S.model, ctx(), S.session, 'explain_differently'); params = { kind: 'explain', approach: d.approach, previousExplanations: S.model.concepts[cid].approaches.map((a) => ({ approach: a, title: a })) }; }
      else if (kind === 'example') { Adaptive.recordExplanation(S.model, cid, 'example'); params = { kind: 'example' }; }
      else params = { kind: 'breakdown' };
      if (q) params.question = { prompt: q.q.prompt, studentAnswer: typeof q.qs.answer === 'string' ? q.qs.answer : undefined };
      params.learner = learnerCtx();
      const out = await generateActivity(S.plan, cid, { ...params, questionPrompt: q?.q.prompt }, { signal: S.ctl.signal });
      if (S.view === v) { v.panel = { kind, activity: out }; draw(); document.getElementById('panel')?.scrollIntoView({ behavior: state.prefs?.reducedMotion ? 'auto' : 'smooth', block: 'nearest' }); }
    } catch (e) { if (e.code !== 'cancelled') { v.panel = null; draw(); toast(`${friendlyError(e).message} ${friendlyError(e).recovery || ''}`.trim()); } }
  }

  /* ---------- actions ---------- */
  const A = {
    's-leave': async () => { flush(); await persistNow(); go('/learning'); },
    's-retry': () => advance(),
    's-focus': () => { S.focus = !S.focus; draw(); },
    's-tutor': () => { S.tutorOpen = !S.tutorOpen; draw(); if (S.tutorOpen) { drawTutor(); setTimeout(() => root.querySelector('#tt-in')?.focus(), 50); } },
    'tt-size': () => { S.tutorBig = !S.tutorBig; drawTutor(); },
    's-reset': () => { const d = document.createElement('div'); d.className = 'reset-space'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Reset space'); d.innerHTML = `<div class="inner"><div class="breath" aria-hidden="true">breathe</div><p>Nothing is timed here. Stay as long as you like, and your place is saved.</p><button class="btn" id="rs-back">Back to learning</button></div>`; document.body.appendChild(d); const close = () => { d.remove(); document.removeEventListener('keydown', esc2); }; const esc2 = (e) => e.key === 'Escape' && close(); document.addEventListener('keydown', esc2); d.querySelector('#rs-back').onclick = close; d.querySelector('#rs-back').focus(); },
    's-break': () => { if (S.view.kind === 'question' || S.view.kind === 'teach') openPanel('breakdown'); else toast('Break it down works on lessons and questions.'); },
    's-explain': () => openPanel('explain'), 's-example': () => openPanel('example'), 'p-close': () => { S.view.panel = null; draw(); },
    's-known': () => { const cid = S.view.conceptId; if (!S.model.concepts[cid]) return; const d = Adaptive.onStudentRequest(S.model, ctx(), S.session, 'already_understand'); Adaptive.commit(S.model, S.session, d); S.notice = 'Two quick questions to check, and then we can move on.'; present(d).catch((e) => fail(e, advance)); },
    's-later': () => { const was = concept(S.view.conceptId)?.name; const d = Adaptive.onStudentRequest(S.model, ctx(), S.session, 'come_back_later'); S.notice = was ? `“${was}” is saved for later. Nothing is lost.` : ''; if (d?.type === 'plan_complete') return setView({ kind: 'plan_done' }); advance(); },
    's-next': () => { const v = S.view; if (v.kind === 'question') conclude(v); advance(); },
    'c-next': (el) => { S.session.conceptId = el.dataset.id; S.notice = ''; advance(); },
    'c-more': async () => { const cid = S.view.conceptId; const m2 = clone(S.model); m2.concepts[cid].stage = 'practice'; await ensureContent(cid); const d = Adaptive.nextActivity(m2, ctx(), S.session); if (d.type === 'question') { Adaptive.commit(S.model, S.session, d); S.model.concepts[cid].lastD = Math.max(S.model.concepts[cid].lastD, 3); present(d).catch((e) => fail(e, advance)); } else toast('That is everything for this one right now.'); },
    't-back': () => { S.view.idx = Math.max(0, S.view.idx - 1); draw(); },
    't-next': () => { const v = S.view, c = S.content[v.conceptId], total = 2 + c.explanation.steps.length; if (v.idx >= total - 1) { Adaptive.recordTaught(S.model, v.conceptId); advance(); } else { v.idx++; draw(); window.scrollTo(0, 0); } },
    't-skip': () => { Adaptive.recordTaught(S.model, S.view.conceptId); advance(); },
    't-reveal': () => { S.view.reveal++; draw(); },
    't-check': (el) => { S.view.checks[el.dataset.step] = { sel: +el.dataset.i }; draw(); },
    'q-opt': (el) => { const { L } = actCheck() || cur(); if (locked(L.qs)) return; const id = el.dataset.id, multi = L.q.correctOptionIds.length > 1; L.qs.answer = multi ? (L.qs.answer.includes(id) ? L.qs.answer.filter((x) => x !== id) : [...L.qs.answer, id]) : [id]; if (L.qs.status === 'reconsider') L.qs.fb = null; draw(); },
    'q-conf': (el) => { const { L } = actCheck() || cur(); L.qs.conf = L.qs.conf === +el.dataset.n ? null : +el.dataset.n; draw(); },
    'q-submit': submit,
    'q-hint': () => { const { L } = cur(); L.qs.hints = Math.min((L.q.hints || []).length, L.qs.hints + 1); draw(); },
    'q-walk': () => { const { L } = cur(); L.qs.walk = Math.min((L.q.walkthrough || []).length, L.qs.walk + 1); draw(); },
    'q-reveal': () => { const { v, L } = cur(); L.qs.status = 'revealed'; L.qs.fb = { kind: 'think', text: L.q.explanation || 'Here is the solution.' }; if (L.parent) { if (L.parent.qs.subIdx >= L.parent.q.steps.length - 1) { L.parent.qs.status = 'revealed'; conclude(v); } } else conclude(v); draw(); },
    'q-nextstep': () => { const { L } = cur(); L.parent.qs.subIdx++; draw(); },
    'q-move': (el) => { const { L } = actCheck() || cur(); const i = +el.dataset.i, j = i + +el.dataset.d, a = L.qs.answer; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; L.qs.flags = null; draw(); persist(); const b = root.querySelector(`[data-action="q-move"][data-i="${j}"][data-d="${el.dataset.d}"]`); b?.focus(); },
    'tt-sugg': (el) => { const k = el.dataset.kind; if (k === 'example') openPanel('example'); else if (k === 'breakdown') openPanel('breakdown'); else if (k === 'explain_differently') openPanel('explain'); else if (k === 'hint' && S.view.kind === 'question') A['q-hint'](); else tutorSend(el.dataset.label); },
    'tt-retry': () => { S.tutorError = null; const last = [...S.chat].reverse().find((m) => m.role === 'user'); if (last) { S.chat.pop(); tutorSend(last.content); } },
  };
  const handlers = {
    'q-text': (el) => { const { L } = actCheck() || cur(); L.qs.answer = el.value; if (L.qs.status === 'reconsider') L.qs.fb = null; mathPreview(); persist(); },
    'q-fill': (el) => { const { L } = cur(); L.qs.answer[+el.dataset.i] = el.value; persist(); },
    'q-match': (el) => { const { L } = cur(); L.qs.answer[+el.dataset.i] = el.value; L.qs.flags = null; persist(); },
    'q-key': (el, e) => { if (e.key === 'Enter' && !e.shiftKey && (el.tagName !== 'TEXTAREA' || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } },
    'tt-key': (el, e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.form.requestSubmit(); } },
    'tt-send': (f) => { const ta = f.querySelector('textarea'), t = ta.value; ta.value = ''; tutorSend(t); },
  };
  function mathPreview() { const p = root.querySelector('#mp'), i = root.querySelector('#q-in'); if (!p || !i) return; const t = i.value.trim() ? previewTeX(i.value) : null; p.innerHTML = t ? String(renderTeX(t)) : i.value.trim() ? '<span class="tiny">Keep typing…</span>' : ''; }
  let wired = false;
  function wire() { if (wired) return; wired = true; Object.entries(A).forEach(([k, f]) => on(k, f)); on('q-text', handlers['q-text']); on('q-fill', handlers['q-fill']); on('q-match', handlers['q-match']); on('q-key', handlers['q-key']); on('tt-key', handlers['tt-key']); on('tt-send', handlers['tt-send']); }

  /* ---------- start / resume ---------- */
  root.innerHTML = String(shell()); wire(); if (S.focus) draw(); else draw();
  window.__zenkraft = { S, advance, A, cur };   // diagnostics for tests
  try {
    const saved = await db.get(`plans/${planId}/data/session`);
    if (saved?.session && (!conceptId || saved.session.conceptId === conceptId) && saved.view && saved.view.kind !== 'resume') {
      S.session = saved.session;
      const cid = S.session.conceptId; await ensureContent(cid);
      const v = saved.view;
      if (v.kind === 'question' && !getQ(v)) return advance();
      if (v.panel?.loading) v.panel = null;
      S.view = v; S.notice = ''; draw();
    } else {
      if (conceptId && S.plan.concepts.some((c) => c.id === conceptId)) S.session.conceptId = conceptId;
      else if (saved?.session?.conceptId) S.session = { ...saved.session, detourStack: saved.session.detourStack || [] };
      await advance();
    }
  } catch (e) { if (e.code !== 'cancelled') fail(e, advance); }
  return () => { S.alive = false; S.ctl.abort(); flush(); document.removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', flush); };
}
