import { db } from './db.js';
import { api } from './api.js';
import { retrieveFor } from './plans.js';

const MAX = 80;
export async function loadChat(planId) { return (await db.get(`plans/${planId}/data/chat`))?.messages || []; }
export const saveChat = (planId, messages) => db.set(`plans/${planId}/data/chat`, { messages: messages.slice(-MAX) });
export async function ask(plan, messages, context, { signal } = {}) {
  const last = messages[messages.length - 1]?.content || '';
  const chunks = await retrieveFor(plan, `${context.concept?.name || ''} ${last}`, 4);
  const out = await api('tutor', { messages: messages.map(({ role, content }) => ({ role, content })), context: { ...context, planTitle: plan.title }, chunks: chunks.map((k) => ({ id: k.id, label: k.label, text: k.text })) }, { signal, timeoutMs: 45000 });
  return { content: out.reply, suggestions: out.suggestions || [] };
}
