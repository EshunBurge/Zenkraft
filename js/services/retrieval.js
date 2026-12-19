// Client-side lexical retrieval (BM25-style) used to pick the few source chunks that go with each lesson or tutor call.
const STOP = new Set('a an and are as at be by for from has have in is it its of on or that the this to was were will with you your we our can do does how what when which who why not but if then than so such these those there their they them into about over under between during each per'.split(' '));
export const tokens = (s) => (String(s).toLowerCase().match(/[a-z0-9]+(?:[.'][a-z0-9]+)*/g) || []).filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
function stem(t) { return t.length > 4 ? t.replace(/(ing|ed|es|s|ly)$/, '') : t; }

export function buildIndex(chunks) {
  const docs = chunks.map((c) => { const tf = new Map(); const toks = tokens(c.label + ' ' + c.text); toks.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1)); return { c, tf, len: toks.length }; });
  const df = new Map(); docs.forEach((d) => d.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
  const avg = docs.reduce((a, d) => a + d.len, 0) / (docs.length || 1);
  return { docs, df, avg, n: docs.length };
}
export function search(index, query, k = 6) {
  const q = [...new Set(tokens(query))];
  if (!q.length || !index.n) return [];
  const k1 = 1.4, b = 0.75;
  return index.docs.map((d) => {
    let s = 0;
    for (const t of q) { const f = d.tf.get(t); if (!f) continue; const idf = Math.log(1 + (index.n - index.df.get(t) + 0.5) / (index.df.get(t) + 0.5)); s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / index.avg))); }
    return { chunk: d.c, score: s };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k).map((x) => x.chunk);
}
