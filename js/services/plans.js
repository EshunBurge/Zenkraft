import { db } from './db.js';
import { api } from './api.js';
import { uid, clone } from '../core/util.js';
import { payloadFor, retrieve } from './materials.js';
import * as Adaptive from '../adaptive/index.js';

export const listPlans = async () => (await db.list('plans')).sort((a, b) => b.updatedAt - a.updatedAt);
export const getPlan = (id) => db.get(`plans/${id}`);
export async function savePlan(plan) { plan.updatedAt = Date.now(); await db.set(`plans/${plan.id}`, plan); return plan; }

export async function generatePlan({ prompt, materialIds = [], prefs = {}, subject = '', signal }) {
  const out = await api('plan', { prompt, materials: await payloadFor(materialIds), preferences: prefs, mode: 'new' }, { signal, timeoutMs: 80000 });
  const plan = {
    id: uid('p_'), title: out.title, subject: subject || out.subject, summary: out.summary, units: out.units, concepts: out.concepts, prefs, prompt,
    materialIds, status: 'active', createdAt: Date.now(), updatedAt: Date.now(), coverageNotes: out.coverageNotes || '', warnings: out.warnings || [], lastConceptId: null,
  };
  await savePlan(plan);
  await db.set(`plans/${plan.id}/data/learner`, Adaptive.createLearner(plan, { seed: Math.floor(Math.random() * 2 ** 31), prefs }));
  return plan;
}

export async function addMaterialsToPlan(planId, materialIds, { signal } = {}) {
  const plan = await getPlan(planId);
  const fresh = materialIds.filter((m) => !plan.materialIds.includes(m));
  if (!fresh.length) return plan;
  const out = await api('plan', { prompt: plan.prompt || plan.title, materials: await payloadFor(fresh), preferences: plan.prefs, mode: 'extend', existing: { concepts: plan.concepts.map((c) => ({ id: c.id, name: c.name })) } }, { signal, timeoutMs: 80000 });
  plan.materialIds = [...plan.materialIds, ...fresh];
  plan.concepts.push(...out.concepts);
  out.units.forEach((u) => { u.id = plan.units.some((x) => x.id === u.id) ? u.id + '-' + fresh[0].slice(-4) : u.id; plan.units.push(u); });
  plan.warnings = [...(plan.warnings || []), ...(out.warnings || [])];
  await savePlan(plan);
  const model = await loadLearner(plan); Adaptive.ensureConcepts(model, plan); await saveLearner(plan.id, model);
  return plan;
}

export const loadLearner = async (plan) => { const raw = await db.get(`plans/${plan.id}/data/learner`); return raw ? Adaptive.restore(raw, plan) : Adaptive.createLearner(plan, { seed: 1, prefs: plan.prefs }); };
export const saveLearner = (planId, model) => db.set(`plans/${planId}/data/learner`, JSON.parse(Adaptive.serialize(model)));

export async function renamePlan(id, title) { const p = await getPlan(id); p.title = title.trim().slice(0, 100) || p.title; await savePlan(p); return p; }
export async function archivePlan(id, archived = true) { const p = await getPlan(id); p.status = archived ? 'archived' : 'active'; await savePlan(p); return p; }
export async function deletePlan(id) { await db.removeTree(`plans/${id}`); }
export async function duplicatePlan(id) {
  const p = clone(await getPlan(id)); p.id = uid('p_'); p.title = (p.title + ' (copy)').slice(0, 100); p.createdAt = Date.now(); p.status = 'active'; p.lastConceptId = null;
  await savePlan(p);
  for (const c of await db.list(`plans/${id}/content`)) { const { id: cid, ...rest } = c; await db.set(`plans/${p.id}/content/${cid}`, rest); }
  await db.set(`plans/${p.id}/data/learner`, Adaptive.createLearner(p, { seed: Math.floor(Math.random() * 2 ** 31), prefs: p.prefs }));   // a copy starts fresh
  return p;
}

// ---- plan editing
export async function removeLesson(planId, unitId, lessonId) {
  const p = await getPlan(planId);
  const u = p.units.find((x) => x.id === unitId); u.lessons = u.lessons.filter((l) => l.id !== lessonId);
  p.units = p.units.filter((x) => x.lessons.length);
  await savePlan(p); return p;
}
export async function moveLesson(planId, unitId, lessonId, delta) {
  const p = await getPlan(planId);
  const u = p.units.find((x) => x.id === unitId), i = u.lessons.findIndex((l) => l.id === lessonId), j = i + delta;
  if (j >= 0 && j < u.lessons.length) [u.lessons[i], u.lessons[j]] = [u.lessons[j], u.lessons[i]];
  await savePlan(p); return p;
}
export async function moveUnit(planId, unitId, delta) {
  const p = await getPlan(planId), i = p.units.findIndex((x) => x.id === unitId), j = i + delta;
  if (j >= 0 && j < p.units.length) [p.units[i], p.units[j]] = [p.units[j], p.units[i]];
  await savePlan(p); return p;
}
export async function removeUnit(planId, unitId) { const p = await getPlan(planId); p.units = p.units.filter((u) => u.id !== unitId); await savePlan(p); return p; }
export async function renameLesson(planId, unitId, lessonId, title) { const p = await getPlan(planId); const l = p.units.find((u) => u.id === unitId).lessons.find((x) => x.id === lessonId); l.title = title.trim().slice(0, 120) || l.title; await savePlan(p); return p; }
export async function regenerateLesson(planId, lessonId, note = '') {
  const p = await getPlan(planId);
  const l = p.units.flatMap((u) => u.lessons).find((x) => x.id === lessonId);
  for (const cid of l.conceptIds) { const c = await db.get(`plans/${planId}/content/${cid}`); if (c) await db.remove(`plans/${planId}/content/${cid}`); if (note) { const k = p.concepts.find((x) => x.id === cid); k.regenNote = note.slice(0, 300); } }
  await savePlan(p); return p;
}
export const lessonConcepts = (plan, lesson) => lesson.conceptIds.map((id) => plan.concepts.find((c) => c.id === id)).filter(Boolean);
export const planConceptOrder = (plan) => Adaptive.conceptOrder(plan);
export async function retrieveFor(plan, text, k = 6) { return plan.materialIds?.length ? retrieve(plan.materialIds, text, k) : []; }
