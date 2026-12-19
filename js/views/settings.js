import { html, icon, raw } from '../core/html.js';
import { on } from '../core/actions.js';
import { state } from '../core/store.js';
import { savePrefs, DEFAULTS } from '../services/settings.js';
import { signOut, deleteAccount, mode } from '../services/auth.js';
import { confirmDialog, toast } from '../ui/shell.js';
import { health } from '../services/api.js';
import { config } from '../services/config.js';
import { listPlans } from '../services/plans.js';
import { listMaterials } from '../services/materials.js';
import { db } from '../services/db.js';

export async function render(page) {
  page.dataset.title = 'Settings';
  const draw = (h) => {
    const p = state.prefs || DEFAULTS, u = state.user;
    page.innerHTML = String(html`<div class="page narrow"><div class="page-head"><div><h1>Settings</h1><p>Make Zenkraft comfortable for you.</p></div></div>
    <section class="card stack" aria-labelledby="s-look"><h2 id="s-look" style="font-size:1.2rem">Reading and motion</h2>
      <div class="field"><label for="fs">Text size <output id="fso">${p.fontSize}%</output></label><input id="fs" type="range" min="85" max="150" step="5" value="${p.fontSize}" data-change="set-font" data-input="set-font-live" aria-valuetext="${p.fontSize} percent"></div>
      <label class="check"><input type="checkbox" data-change="set-pref" data-key="reducedMotion" ${p.reducedMotion ? raw('checked') : ''}><span><b>Reduce motion</b><br><span class="hint-text">Stops breathing animations and transitions. Zenkraft also follows your device setting.</span></span></label>
      <label class="check"><input type="checkbox" data-change="set-pref" data-key="highContrast" ${p.highContrast ? raw('checked') : ''}><span><b>High contrast</b><br><span class="hint-text">Darker text and stronger borders.</span></span></label>
      <label class="check"><input type="checkbox" data-change="set-pref" data-key="mascot" ${p.mascot ? raw('checked') : ''}><span><b>Show Pebble, the stone companion</b><br><span class="hint-text">A small quiet character. Turn it off and it disappears everywhere.</span></span></label>
      <label class="check"><input type="checkbox" data-change="set-pref" data-key="focusDefault" ${p.focusDefault ? raw('checked') : ''}><span><b>Start lessons in focus mode</b><br><span class="hint-text">Hides everything except the current step. You can switch it any time.</span></span></label>
    </section>
    <section class="card stack" style="margin-top:1rem"><h2 style="font-size:1.2rem">Your account</h2>
      <p>${u?.guest ? 'You are using a guest account.' : `Signed in as <b>${u?.email || u?.name}</b>.`} Data is stored ${mode() === 'firebase' ? 'in your private cloud account' : 'on this device only'}.</p>
      <div class="row"><button class="btn secondary" data-action="set-export">${icon('download')} Download my data</button><button class="btn secondary" data-action="set-signout">${icon('log-out')} Sign out</button><button class="btn quiet" data-action="set-delete" style="color:#8A4B3C">Delete account and data…</button></div>
    </section>
    <section class="card stack" style="margin-top:1rem"><h2 style="font-size:1.2rem">Connection status</h2>
      ${h === null ? html`<p class="muted">Checking…</p>` : h === 'unreachable' ? html`<div class="notice warn">${icon('triangle-alert')}<span>The Zenkraft API could not be reached${config.apiBase ? ` at ${config.apiBase}` : ''}. Existing plans still open; new plans and AI lessons need it. See docs/SETUP.md.</span></div>` : html`<ul style="list-style:none;padding:0;display:grid;gap:.4rem">
        <li>${h.ai.configured ? '✓' : '○'} AI generation: <b>${h.ai.configured ? 'ready' : 'needs an API key on the server'}</b></li>
        <li>${h.auth.configured ? '✓' : '○'} Sign-in verification: <b>${h.auth.mode === 'dev' ? 'development mode' : h.auth.configured ? 'ready' : 'not configured'}</b></li>
        <li>${h.extraction.imageOcr ? '✓' : '○'} Reading images: <b>${h.extraction.imageOcr === 'model' ? 'AI vision' : h.extraction.imageOcr === 'tesseract' ? 'basic OCR (less accurate)' : 'unavailable'}</b></li>
        <li>${h.extraction.audioTranscription ? '✓' : '○'} Audio and video transcription: <b>${h.extraction.audioTranscription ? 'ready' : 'needs a speech-to-text key'}</b></li></ul>`}
    </section></div>`);
  };
  on('set-font-live', (el) => { document.documentElement.style.setProperty('--font-scale', String(el.value / 100)); page.querySelector('#fso').textContent = el.value + '%'; });
  on('set-font', async (el) => { await savePrefs({ fontSize: +el.value }, state.prefs); });
  on('set-pref', async (el) => { await savePrefs({ [el.dataset.key]: el.checked }, state.prefs); });
  on('set-signout', () => signOut());
  on('set-delete', async () => { if (await confirmDialog({ title: 'Delete your account?', body: 'This permanently removes your plans, materials, progress and account. It cannot be undone.', confirm: 'Delete everything', danger: true })) { try { await deleteAccount(); } catch (e) { toast(e.message); } } });
  on('set-export', async () => {
    const plans = await listPlans(), out = { exportedAt: new Date().toISOString(), plans: [], materials: await listMaterials() };
    for (const p of plans) out.plans.push({ ...p, learner: await db.get(`plans/${p.id}/data/learner`), chat: await db.get(`plans/${p.id}/data/chat`), content: await db.list(`plans/${p.id}/content`) });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })); a.download = 'zenkraft-data.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  draw(null);
  health().then(draw).catch(() => draw('unreachable'));
}
