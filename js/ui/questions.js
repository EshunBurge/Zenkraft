// Renders one question (any format) from its question object and its serialisable answer state.
import { html, icon, raw, esc } from '../core/html.js';
import { rich, richInline } from './richtext.js';
import { diagramHTML } from './diagram.js';
import { initialAnswer, shuffled } from '../learn/evaluate.js';

export function newQS(q) {
  return { id: q.id, status: 'answering', attempts: 0, hints: 0, walk: 0, answer: initialAnswer(q), firstTry: null, firstMisc: null, conf: null, fb: null, flags: null, subIdx: 0, subs: q.format === 'steps' ? (q.steps || []).map(newQS) : null };
}
export function leaf(q, qs) { return q.format === 'steps' && qs.subs ? { q: q.steps[Math.min(qs.subIdx, q.steps.length - 1)], qs: qs.subs[Math.min(qs.subIdx, q.steps.length - 1)], parent: { q, qs } } : { q, qs, parent: null }; }
const locked = (qs) => qs.status === 'right' || qs.status === 'revealed';

function input(q, qs) {
  const dis = locked(qs) ? raw('disabled') : '';
  const cls = (i) => (qs.flags ? (qs.flags[i] ? 'right' : 'reconsider') : '');
  switch (q.format) {
    case 'mc': {
      const multi = q.correctOptionIds.length > 1;
      return html`<div class="opts" role="${multi ? 'group' : 'radiogroup'}" aria-label="${multi ? 'Choose all that apply' : 'Choose one answer'}">${q.options.map((o) => { const on = qs.answer.includes(o.id); const state = qs.status === 'right' && q.correctOptionIds.includes(o.id) ? 'right' : qs.status === 'reconsider' && on ? 'reconsider' : ''; return html`<button type="button" class="opt ${multi ? 'square' : ''}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${on}" data-action="q-opt" data-id="${o.id}" data-state="${state}" ${dis}><span class="mark">${on ? icon('check') : ''}</span><span>${richInline(o.text)}</span></button>`; })}</div>`;
    }
    case 'numeric': case 'math':
      return html`<div class="ans-row"><label class="sr-only" for="q-in">Your answer</label><input class="input" id="q-in" autocomplete="off" autocapitalize="off" spellcheck="false" ${q.format === 'numeric' ? raw('inputmode="decimal"') : ''} value="${qs.answer}" data-input="q-text" data-keys="q-key" placeholder="${q.format === 'math' ? 'Type your expression, e.g. 3x^2 + 1' : 'Type a number'}" ${dis}>${q.unit ? html`<span class="unit-tag">${q.unit}</span>` : ''}</div>${q.format === 'math' ? html`<div class="math-preview" id="mp" aria-live="polite" aria-label="Preview"></div>` : ''}`;
    case 'free':
      return html`<label class="sr-only" for="q-in">Your answer</label><textarea class="input" id="q-in" style="min-height:120px" data-input="q-text" data-keys="q-key" placeholder="Write in your own words" ${dis}>${qs.answer}</textarea>`;
    case 'fill': {
      const parts = q.template.split(/\{\{(\d+)\}\}/);
      return html`<p class="q-prompt" style="line-height:2.4">${parts.map((p, i) => (i % 2 ? html`<input class="blank" aria-label="Blank ${p}" data-input="q-fill" data-i="${+p - 1}" data-keys="q-key" autocomplete="off" value="${qs.answer[+p - 1] || ''}" style="${qs.flags ? (qs.flags[+p - 1] ? 'border-color:var(--c-sage-deep)' : 'border-color:#C8B58A') : ''}" ${dis}>` : richInline(p)))}</p>`;
    }
    case 'match': {
      const rights = shuffled(q.pairs.map((p) => p.right), q.id + ':r');
      return html`<div class="stack" style="--gap:.6rem">${q.pairs.map((p, i) => html`<div class="pair-grid" style="grid-template-columns:1fr 1fr;align-items:center"><div class="opt" style="min-height:46px;cursor:default;${cls(i) === 'right' ? 'border-color:var(--c-sage-deep);background:var(--c-ok-bg)' : ''}">${richInline(p.left)}</div><label class="sr-only" for="m${i}">Match for ${esc(p.left)}</label><select class="input" id="m${i}" data-change="q-match" data-i="${i}" ${dis}><option value="">Choose…</option>${rights.map((r) => html`<option value="${r}" ${qs.answer[i] === r ? raw('selected') : ''}>${r}</option>`)}</select></div>`)}</div>`;
    }
    case 'order':
      return html`<ol class="order-list" aria-label="Put these in order">${qs.answer.map((it, i) => html`<li style="${qs.flags ? (qs.flags[i] ? 'border-color:var(--c-sage-deep);background:var(--c-ok-bg)' : 'border-color:#C8B58A') : ''}"><span class="n">${i + 1}</span><span>${richInline(it)}</span><span class="row" style="gap:.1rem;flex-wrap:nowrap"><button class="btn quiet sm icon-only" data-action="q-move" data-i="${i}" data-d="-1" aria-label="Move up: ${esc(it)}" ${i === 0 || locked(qs) ? raw('disabled') : ''}>${icon('arrow-up')}</button><button class="btn quiet sm icon-only" data-action="q-move" data-i="${i}" data-d="1" aria-label="Move down: ${esc(it)}" ${i === qs.answer.length - 1 || locked(qs) ? raw('disabled') : ''}>${icon('arrow-down')}</button></span></li>`)}</ol>`;
    default: return html`<p class="muted">This question type is not supported.</p>`;
  }
}

export function questionHTML(q, qs) {
  const L = leaf(q, qs);
  const done = L.parent ? L.parent.q.steps.map((s, i) => (i < L.parent.qs.subIdx ? html`<div class="notice" style="margin-bottom:.5rem"><span style="color:var(--c-sage-deep)">${icon('circle-check')}</span><div class="small">${richInline(s.prompt)}</div></div>` : '')) : '';
  return html`${L.parent ? html`<div class="q-prompt">${rich(L.parent.q.prompt)}</div>${diagramHTML(L.parent.q.diagram, 'dg-' + L.parent.q.id)}<p class="tiny muted" style="margin:.4rem 0">Step ${L.parent.qs.subIdx + 1} of ${L.parent.q.steps.length}</p>${done}` : ''}
    ${L.q.format === 'fill' ? '' : html`<div class="q-prompt">${rich(L.q.prompt)}</div>`}${diagramHTML(L.q.diagram, 'dg-' + L.q.id)}${input(L.q, L.qs)}`;
}
