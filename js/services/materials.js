// Material ingestion: sends sources to /api/extract, stores the extracted text as chunks, and never marks anything "analysed" unless text was really read.
import { db } from './db.js';
import { api, ApiError } from './api.js';
import { config } from './config.js';
import { getUser, mode, firebaseHandles } from './auth.js';
import { uid } from '../core/util.js';
import { buildIndex, search } from './retrieval.js';

const INLINE_LIMIT = 3_000_000;          // raw bytes sent in the JSON body (base64 grows ~33%; the server caps requests at 4.5 MB)
const CHUNK_DOC_CHARS = 150_000;         // keeps Firestore documents far below their 1 MB limit
const YT = /(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)[\w-]{11}/;
export const isYouTube = (u) => YT.test(u);
const cache = new Map();                 // materialId -> { chunks, index }

const toBase64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
export const kindIcon = (k) => ({ pdf: 'file-text', docx: 'file-text', pptx: 'file-text', text: 'file-text', image: 'image', url: 'globe', youtube: 'youtube', audio: 'music', video: 'video' }[k] || 'file');

export async function storeMaterial(res, { name, subject = '', source = '' }) {
  const id = uid('m_');
  const chunks = res.segments.map((s, i) => ({ id: `${id}:${i}`, label: s.label, locator: s.locator || {}, text: s.text }));
  const pages = []; let cur = [], size = 0;
  for (const c of chunks) { if (size + c.text.length > CHUNK_DOC_CHARS && cur.length) { pages.push(cur); cur = []; size = 0; } cur.push(c); size += c.text.length; }
  if (cur.length) pages.push(cur);
  const meta = { name: name || res.title || 'Untitled', title: res.title || name, kind: res.kind, subject, source, status: 'ready', warnings: res.warnings || [], stats: res.stats, ocr: res.ocr || null, pages: pages.length, addedAt: Date.now(), preview: chunks[0]?.text.slice(0, 280) || '' };
  for (let i = 0; i < pages.length; i++) await db.set(`materials/${id}/chunks/${i}`, { items: pages[i] });
  await db.set(`materials/${id}`, meta);
  cache.set(id, { chunks, index: null });
  return { id, ...meta };
}

async function viaStorage(file) {
  const h = firebaseHandles();
  if (mode() !== 'firebase' || !h?.storage) throw new ApiError('too_large', `${file.name} is larger than 3 MB.`, 'Large files need cloud storage, which is not configured here. Split the file, upload fewer pages, or set up Firebase Storage (see docs/SETUP.md).');
  const { F, storage } = h, path = `users/${getUser().uid}/uploads/${uid('f_')}/${file.name.replace(/[^\w.\- ]/g, '_')}`;
  const r = F.ref(storage, path);
  await new Promise((res, rej) => { const t = F.uploadBytesResumable(r, file); t.on('state_changed', null, rej, res); });
  return { bucket: config.firebase.storageBucket, path };
}

export async function addFile(file, { subject = '', onStatus = () => {} } = {}) {
  onStatus('Reading');
  let res;
  if (file.size === 0) throw new ApiError('empty_file', `${file.name} is empty.`, 'Choose a different file.');
  if (file.size <= INLINE_LIMIT) res = (await api('extract', { kind: 'file', name: file.name, mime: file.type, data: toBase64(await file.arrayBuffer()) })).result;
  else { onStatus('Uploading'); const loc = await viaStorage(file); onStatus('Reading'); res = (await api('extract', { kind: 'storage', name: file.name, mime: file.type, ...loc })).result; }
  return storeMaterial(res, { name: file.name, subject, source: file.name });
}
export async function addUrl(url, { subject = '' } = {}) {
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) { if (/^[\w-]+(\.[\w-]+)+/.test(url)) url = 'https://' + url; else throw new ApiError('bad_link', 'That does not look like a web address.', 'Paste a full link such as https://example.com/article.'); }
  const yt = isYouTube(url);
  const res = (await api('extract', { kind: yt ? 'youtube' : 'url', url })).result;
  return storeMaterial(res, { name: res.title || url, subject, source: url });
}
export async function addText(name, text, { subject = '' } = {}) {
  const res = (await api('extract', { kind: 'text', name: name || 'Pasted notes', text })).result;
  return storeMaterial(res, { name: name || 'Pasted notes', subject, source: 'pasted' });
}

export const listMaterials = async () => (await db.list('materials')).filter((m) => m.status === 'ready').sort((a, b) => b.addedAt - a.addedAt);
export const getMaterial = (id) => db.get(`materials/${id}`);
export async function loadChunks(id) {
  const hit = cache.get(id); if (hit?.chunks) return hit.chunks;
  const pages = (await db.list(`materials/${id}/chunks`)).sort((a, b) => Number(a.id) - Number(b.id));
  const chunks = pages.flatMap((p) => p.items || []);
  cache.set(id, { chunks, index: null });
  return chunks;
}
export async function updateMaterial(id, patch) { const m = await db.get(`materials/${id}`); if (m) await db.set(`materials/${id}`, { ...m, ...patch }); }
export async function deleteMaterial(id) { await db.removeTree(`materials/${id}`); cache.delete(id); }

const idxCache = new Map();
export async function retrieve(materialIds, query, k = 6) {
  const key = materialIds.slice().sort().join(',');
  let entry = idxCache.get(key);
  if (!entry) { const all = (await Promise.all(materialIds.map(loadChunks))).flat(); entry = buildIndex(all); idxCache.set(key, entry); }
  return search(entry, query, k);
}
export const invalidateIndex = () => idxCache.clear();
// Whole-material payload for plan generation (the server shrinks it to budget and reports truncation).
export async function payloadFor(materialIds) {
  const out = [];
  for (const id of materialIds) { const m = await getMaterial(id); if (!m) continue; out.push({ id, name: m.name, kind: m.kind, chunks: (await loadChunks(id)).map((c) => ({ id: c.id, label: c.label, text: c.text })) }); }
  return out;
}
