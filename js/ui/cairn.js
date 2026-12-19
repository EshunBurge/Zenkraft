// Progress as balancing stones: one cairn per unit; a stone per concept. Descriptive states, no numbers, nothing is ever removed.
import { esc, raw } from '../core/html.js';
import { hash } from '../adaptive/rng.js';

const FILL = { understood: ['#293E50', '#7198B5', '#4A6D8C'], exploring: ['#DCECF5'], revisit: ['#E8DCC4'], next: ['none'], new: ['none'] };
export function cairnSVG(stones, { height = 190, label = '' } = {}) {
  const n = Math.max(stones.length, 1), W = 120, base = height - 10, gap = Math.min(34, (height - 30) / n);
  const parts = [`<ellipse cx="60" cy="${base + 6}" rx="46" ry="5" class="cairn-ground"/>`];
  stones.forEach((s, i) => {
    const h = hash(s.id), rx = Math.max(16, 44 - i * (22 / n) - (h % 7)), ry = Math.min(13, gap * 0.52), cy = base - i * gap - ry, cx = 60 + ((h >> 3) % 9) - 4 + (i % 2 ? 2 : -2);
    const f = FILL[s.state] || FILL.new, fill = f[i % f.length];
    const cls = `stone st-${s.state}${s.review ? ' st-review' : ''}`;
    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" class="${cls}" transform="rotate(${((h >> 5) % 7) - 3} ${cx} ${cy})"><title>${esc(s.name)}</title></ellipse>`);
  });
  return raw(`<svg class="cairn" viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(label || 'Stones for this unit')}">${parts.join('')}</svg>`);
}
