// Lesson content: generated per concept by the server, cached per plan, grounded in retrieved source chunks.
import { db } from './db.js';
import { api } from './api.js';
import { retrieveFor, getPlan, savePlan } from './plans.js';

const inflight = new Map();
export function probesOf(q) {
  const ids = new Set();
  (q.options || []).forEach((o) => o.misconceptionId && ids.add(o.misconceptionId));
  [...(q.wrongPatterns || []), ...(q.wrongExprs || [])].forEach((w) => w.misconceptionId && ids.add(w.misconceptionId));
  (q.steps || []).forEach((s) => probesOf(s).forEach((i) => ids.add(i)));
  return [...ids];
}
const prepare = (c) => { (c.questions || []).concat(c.extra || []).forEach((q) => { q.probes = probesOf(q); }); return c; };

export async function getContent(plan, conceptId, { signal, force = false } = {}) {
  const path = `plans/${plan.id}/content/${conceptId}`;
  if (!force) { const hit = await db.get(path); if (hit) return prepare(hit); }
  const key = path;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const c = plan.concepts.find((x) => x.id === conceptId);
    const lesson = plan.units.flatMap((u) => u.lessons).find((l) => l.conceptIds.includes(conceptId));
    const prereqs = (c.prerequisites || []).map((id) => plan.concepts.find((x) => x.id === id)).filter(Boolean).map((x) => ({ id: x.id, name: x.name }));
    const chunks = await retrieveFor(plan, `${c.name} ${c.description} ${lesson?.objective || ''}`, 8);
    const body = { concept: { id: c.id, name: c.name, description: c.description, prerequisites: prereqs, misconceptions: c.misconceptions || [] }, objective: lesson?.objective || '', planTitle: plan.title, subject: plan.subject, preferences: plan.prefs, feedback: c.regenNote || undefined,
      chunks: chunks.map((k) => ({ id: k.id, label: k.label, text: k.text })) };
    const out = await api('lesson', body, { signal, timeoutMs: 85000 });
    delete out.ok; out.generatedAt = Date.now(); out.extra = []; out.sources = chunks.map((k) => ({ id: k.id, label: k.label }));
    await db.set(path, out);
    if (c.regenNote) { const fresh = await getPlan(plan.id); delete fresh.concepts.find((x) => x.id === conceptId).regenNote; await savePlan(fresh); }
    return prepare(out);
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
export async function appendExtra(plan, conceptId, question) { const path = `plans/${plan.id}/content/${conceptId}`; const c = await db.get(path); if (!c) return; c.extra = [...(c.extra || []), question].slice(-30); await db.set(path, c); }
export const hasContent = async (planId, cid) => !!(await db.get(`plans/${planId}/content/${cid}`));

export async function prefetch(plan, ids, { concurrency = 2, onDone = () => {}, signal } = {}) {
  const queue = ids.slice();
  const worker = async () => { while (queue.length && !signal?.aborted) { const id = queue.shift(); try { await getContent(plan, id, { signal }); onDone(id, null); } catch (e) { onDone(id, e); } } };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

export async function generateActivity(plan, conceptId, params, { signal } = {}) {
  const c = plan.concepts.find((x) => x.id === conceptId);
  const chunks = await retrieveFor(plan, `${c.name} ${c.description} ${params.questionPrompt || ''}`, 5);
  const out = await api('activity', { ...params, concept: { id: c.id, name: c.name, description: c.description }, chunks: chunks.map((k) => ({ id: k.id, label: k.label, text: k.text })) }, { signal, timeoutMs: 60000 });
  delete out.ok; if (out.question) out.question.probes = probesOf(out.question);
  return out;
}
