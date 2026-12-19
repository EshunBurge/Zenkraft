// Safe lightweight markdown + KaTeX. Input is untrusted (model output): everything is escaped first, only a small tag set is produced.
import katex from '../../vendor/katex/katex.mjs';
import { esc, raw } from '../core/html.js';

function tex(src, display) {
  try { return katex.renderToString(src, { throwOnError: false, displayMode: display, output: 'htmlAndMathml', strict: 'ignore', trust: false, maxSize: 20, maxExpand: 200 }); }
  catch { return `<code>${esc(src)}</code>`; }
}
export const renderTeX = (s, display = false) => raw(tex(s, display));

function inline(s) {
  const slots = [];
  const keep = (h) => `\u0000${slots.push(h) - 1}\u0000`;
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep(tex(m, true)));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, m) => keep(tex(m, false)));
  s = s.replace(/`([^`]+)`/g, (_, m) => keep(`<code>${esc(m)}</code>`));
  s = esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[+i]);
}

export function rich(text) {
  const src = String(text ?? '').replace(/\r/g, '');
  const blocks = src.split(/\n{2,}/), out = [];
  for (const b of blocks) {
    const t = b.trim(); if (!t) continue;
    if (/^\$\$[\s\S]+\$\$$/.test(t)) { out.push(`<div class="math-block">${tex(t.slice(2, -2), true)}</div>`); continue; }
    const lines = t.split('\n');
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) { out.push('<ul>' + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ''))}</li>`).join('') + '</ul>'); continue; }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) { out.push('<ol>' + lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('') + '</ol>'); continue; }
    const h = /^(#{1,4})\s+(.+)$/.exec(lines[0]);
    if (h && lines.length === 1) { out.push(`<p class="rt-h">${inline(h[2])}</p>`); continue; }
    out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
  }
  return raw(out.join(''));
}
export const richInline = (t) => raw(inline(String(t ?? '')));
