import { html, icon, raw, esc, when } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { bytes, friendlyError } from '../core/util.js';
import { mascotSVG } from '../ui/mascot.js';
import { addFile, addUrl, addText, listMaterials, kindIcon, deleteMaterial } from '../services/materials.js';
import { generatePlan, addMaterialsToPlan, getPlan } from '../services/plans.js';
import { toast } from '../ui/shell.js';

const FORMATS = [['mc', 'Multiple choice'], ['numeric', 'Numbers'], ['math', 'Math expressions'], ['fill', 'Fill in the blank'], ['free', 'Short written answers'], ['order', 'Ordering'], ['match', 'Matching']];

export async function render(page, { planId }) {
  page.dataset.title = planId ? 'Add materials' : 'Create';
  const extending = planId ? await getPlan(planId) : null;
  const S = { prompt: sessionStorage.getItem('zenkraft:draft') || '', subject: '', items: [], picked: new Set(), library: [], prefs: { level: '', depth: '', difficulties: '', assessmentDate: '', practiceFormats: [] }, phase: 'form', error: null, ctl: null, pasteOpen: false };
  sessionStorage.removeItem('zenkraft:draft');
  S.library = await listMaterials().catch(() => []);
  const preselect = new URLSearchParams(location.hash.split('?')[1] || '').get('use'); if (preselect) S.picked.add(preselect);

  const draw = () => {
    if (S.phase === 'working') return drawWorking();
    const ready = S.items.filter((i) => i.status === 'ready'), busy = S.items.some((i) => i.status === 'working');
    const matIds = [...ready.map((i) => i.mat.id), ...S.picked];
    const can = (extending ? matIds.length > 0 : S.prompt.trim().length > 2 || matIds.length > 0) && !busy;
    const libOnly = S.library.filter((m) => !S.items.some((i) => i.mat?.id === m.id) && !(extending?.materialIds || []).includes(m.id));
    page.innerHTML = String(html`<div class="page narrow">
      <div class="page-head"><div><h1>${extending ? `Add to “${extending.title}”` : 'Create a learning plan'}</h1><p>${extending ? 'New material will add units and ideas to this plan. Your progress stays.' : 'Tell Zenkraft what you are learning. Add anything you already have; it is optional.'}</p></div></div>
      ${S.error ? html`<div class="notice warn" role="alert" style="margin-bottom:1rem">${icon('triangle-alert')}<div><b>${S.error.message}</b>${S.error.recovery ? html`<br>${S.error.recovery}` : ''}</div></div>` : ''}
      ${extending ? '' : html`<section class="stack" aria-labelledby="c1"><h2 id="c1" style="font-size:1.2rem">1. What do you want to learn?</h2>
        <div class="field"><label class="sr-only" for="c-prompt">What do you want to learn</label><textarea class="input" id="c-prompt" data-input="c-prompt" placeholder="For example: I am taking AP Calculus AB and related rates confuses me. My test is in two weeks.">${S.prompt}</textarea></div>
        <div class="field"><label for="c-subject">Subject (optional, helps organise your library)</label><input class="input" id="c-subject" data-input="c-subject" value="${S.subject}" placeholder="AP Calculus"></div></section>`}
      <section class="stack" style="margin-top:2rem" aria-labelledby="c2"><h2 id="c2" style="font-size:1.2rem">${extending ? '' : '2. '}Materials <span class="muted small" style="font-family:var(--font-sans)">optional</span></h2>
        <div class="dropzone" id="dz"><span>${icon('upload')}</span><b>Drop files here</b><span class="hint-text">PDF, Word, PowerPoint, images, text, audio or video</span>
          <label class="btn secondary sm" for="c-file">Choose files</label><input id="c-file" class="sr-only" type="file" multiple data-change="c-files" accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.mp3,.m4a,.wav,.mp4,.mov,.webm,image/*,audio/*,video/*,application/pdf"></div>
        <form class="row" data-submit="c-link" style="flex-wrap:nowrap"><label class="sr-only" for="c-url">Link</label><input class="input" id="c-url" name="url" placeholder="Paste a web page or YouTube link" style="flex:1"><button class="btn secondary" type="submit">${icon('link')} Add</button></form>
        <div><button class="btn quiet sm" data-action="c-paste">${icon('file-text')} ${S.pasteOpen ? 'Hide pasted text' : 'Paste text instead'}</button>
          ${S.pasteOpen ? html`<form class="stack" data-submit="c-text" style="margin-top:.6rem"><input class="input" name="name" placeholder="Name (e.g. Chapter 4 notes)"><textarea class="input" name="text" placeholder="Paste your notes" style="min-height:140px"></textarea><div><button class="btn secondary sm" type="submit">Add text</button></div></form>` : ''}</div>
        ${S.items.length ? html`<div class="mat-list" aria-live="polite">${S.items.map((it, i) => it.status === 'ready' ? html`<div class="mat">${icon(kindIcon(it.mat.kind))}<div><b>${it.mat.name}</b><div class="hint-text">${it.mat.stats?.words?.toLocaleString()} words read${it.mat.kind === 'pdf' || it.mat.kind === 'pptx' ? '' : ''}${it.mat.ocr === 'tesseract' ? ' · basic text recognition' : ''}</div>${(it.mat.warnings || []).map((w) => html`<div class="hint-text" style="color:var(--c-sand-ink)">${icon('info')} ${w}</div>`)}</div><button class="btn quiet sm icon-only" data-action="c-remove" data-i="${i}" aria-label="Remove ${it.mat.name}">${icon('x')}</button></div>`
          : it.status === 'working' ? html`<div class="mat">${icon('file')}<div><b>${it.name}</b><div class="hint-text">${it.step}…</div></div><span class="spinner-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>`
          : html`<div class="mat failed" role="alert">${icon('triangle-alert')}<div><b>${it.name}</b><div>${it.error.message}</div>${it.error.recovery ? html`<div class="hint-text">${it.error.recovery}</div>` : ''}</div><div class="row" style="flex-wrap:nowrap">${it.retry ? html`<button class="btn secondary sm" data-action="c-retry" data-i="${i}">Try again</button>` : ''}<button class="btn quiet sm icon-only" data-action="c-remove" data-i="${i}" aria-label="Dismiss">${icon('x')}</button></div></div>`)}</div>` : ''}
        ${libOnly.length ? html`<details class="more"><summary>Use something from your Library (${libOnly.length})</summary><div class="stack" style="--gap:.5rem">${libOnly.map((m) => html`<label class="check"><input type="checkbox" data-change="c-pick" data-id="${m.id}" ${S.picked.has(m.id) ? raw('checked') : ''}><span>${m.name} <span class="hint-text">· ${m.stats?.words?.toLocaleString()} words</span></span></label>`)}</div></details>` : ''}
      </section>
      ${extending ? '' : html`<section style="margin-top:2rem"><details class="more"><summary>Learning preferences <span class="muted small" style="margin-left:.6rem;font-weight:400">optional</span></summary><div class="fields">
        <div class="field"><label for="p-level">Where are you now?</label><select class="input" id="p-level" data-change="c-pref" data-key="level"><option value="">Not sure</option>${[['new', 'Brand new to this'], ['some', 'I know some of it'], ['review', 'Mostly review']].map(([v, l]) => html`<option value="${v}" ${S.prefs.level === v ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="p-depth">How deep?</label><select class="input" id="p-depth" data-change="c-pref" data-key="depth"><option value="">Whatever fits</option>${[['overview', 'Overview'], ['standard', 'Solid understanding'], ['deep', 'In depth']].map(([v, l]) => html`<option value="${v}" ${S.prefs.depth === v ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="p-diff">Anything that has been hard?</label><input class="input" id="p-diff" data-input="c-pref" data-key="difficulties" value="${S.prefs.difficulties}" placeholder="Setting up the equation; units"></div>
        <div class="field"><label for="p-date">Test or deadline, if there is one</label><input class="input" id="p-date" type="date" data-change="c-pref" data-key="assessmentDate" value="${S.prefs.assessmentDate}"></div>
        <fieldset style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:.4rem">Practice styles you like</legend><div class="row">${FORMATS.map(([v, l]) => html`<label class="check" style="align-items:center"><input type="checkbox" data-change="c-fmt" data-v="${v}" ${S.prefs.practiceFormats.includes(v) ? raw('checked') : ''}><span>${l}</span></label>`)}</div></fieldset></div></details></section>`}
      <div class="row" style="margin-top:2rem"><button class="btn" data-action="c-go" ${can ? '' : raw('disabled')}>${extending ? 'Add to plan' : 'Build my plan'} ${icon('arrow-right')}</button>${busy ? html`<span class="hint-text">Waiting for your files to finish reading…</span>` : !can ? html`<span class="hint-text">${extending ? 'Add or pick some material first.' : 'Describe what you want to learn, or add material.'}</span>` : ''}</div></div>`);
    const dz = page.querySelector('#dz');
    if (dz) { ['dragover', 'dragenter'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); })); ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); })); dz.addEventListener('drop', (e) => ingest([...e.dataTransfer.files])); }
  };

  const drawWorking = () => {
    page.innerHTML = String(html`<div class="page narrow"><div class="gen-state" role="status" aria-live="polite"><span class="mascot-slot">${mascotSVG('working', 110)}</span><h2>${S.step || 'Working on it'}</h2><p>${extending ? 'Adding your new material to the plan.' : 'Reading your materials and shaping an outline. This usually takes under a minute.'}</p><button class="btn secondary" data-action="c-cancel">Cancel</button></div></div>`);
  };

  const track = async (name, fn, retryable = true) => {
    const it = { name, status: 'working', step: 'Reading', retry: retryable ? fn : null }; S.items.push(it); draw();
    try { it.mat = await fn((s) => { it.step = s; draw(); }); it.status = 'ready'; } catch (e) { it.status = 'failed'; it.error = friendlyError(e); }
    draw();
  };
  const ingest = (files) => files.forEach((f) => track(f.name, (st) => addFile(f, { subject: S.subject, onStatus: st })));

  on('c-prompt', (el) => { S.prompt = el.value; const b = page.querySelector('[data-action="c-go"]'); if (b) b.disabled = !(S.prompt.trim().length > 2 || S.items.some((i) => i.status === 'ready') || S.picked.size) || S.items.some((i) => i.status === 'working'); });
  on('c-subject', (el) => { S.subject = el.value; });
  on('c-pref', (el) => { S.prefs[el.dataset.key] = el.value; });
  on('c-fmt', (el) => { const s = new Set(S.prefs.practiceFormats); el.checked ? s.add(el.dataset.v) : s.delete(el.dataset.v); S.prefs.practiceFormats = [...s]; });
  on('c-pick', (el) => { el.checked ? S.picked.add(el.dataset.id) : S.picked.delete(el.dataset.id); draw(); });
  on('c-files', (el) => { ingest([...el.files]); el.value = ''; });
  on('c-link', (f) => { const url = new FormData(f).get('url').trim(); if (url) { f.reset(); track(url, () => addUrl(url, { subject: S.subject })); } });
  on('c-paste', () => { S.pasteOpen = !S.pasteOpen; draw(); });
  on('c-text', (f) => { const d = Object.fromEntries(new FormData(f)); if (d.text.trim().length < 20) { toast('Paste a bit more text first.'); return; } S.pasteOpen = false; track(d.name || 'Pasted notes', () => addText(d.name, d.text, { subject: S.subject })); });
  on('c-remove', (el) => { const it = S.items[+el.dataset.i]; S.items.splice(+el.dataset.i, 1); draw(); });
  on('c-retry', (el) => { const it = S.items[+el.dataset.i]; const fn = it.retry; S.items.splice(+el.dataset.i, 1); track(it.name, fn); });
  on('c-cancel', () => { S.ctl?.abort(); S.phase = 'form'; draw(); });
  on('c-go', async () => {
    const ids = [...S.items.filter((i) => i.status === 'ready').map((i) => i.mat.id), ...S.picked];
    S.phase = 'working'; S.error = null; S.step = ids.length ? `Reading ${ids.length} source${ids.length > 1 ? 's' : ''}` : 'Building your outline'; S.ctl = new AbortController(); draw();
    try {
      if (extending) { await addMaterialsToPlan(planId, ids, { signal: S.ctl.signal }); toast('Added to your plan.'); go('/plan/' + planId); }
      else { const prefs = { ...S.prefs, practiceFormats: S.prefs.practiceFormats }; const plan = await generatePlan({ prompt: S.prompt.trim(), materialIds: ids, prefs, subject: S.subject, signal: S.ctl.signal }); go('/plan/' + plan.id); }
    } catch (e) { if (e.code === 'cancelled') return; S.phase = 'form'; S.error = friendlyError(e); draw(); window.scrollTo(0, 0); }
  });
  draw();
  return () => S.ctl?.abort();
}
