// Renders the model's structured "plot" schema to SVG. The model never supplies markup: only numbers, expressions and labels.
import { esc, raw } from '../core/html.js';
import { compile } from '../core/mathexpr.js';

const COL = { primary: 'var(--c-ink)', accent: 'var(--c-accent)', muted: 'var(--c-muted-line)', highlight: 'var(--c-sage-deep)' };
const W = 520, H = 340, PAD = 34;

export function defaultParams(d) { return Object.fromEntries((d.params || []).map((p) => [p.name, p.value])); }

export function diagramSVG(d, params = defaultParams(d), id = 'dg') {
  const [x0, x1] = d.xRange, [y0, y1] = d.yRange;
  const sx = (x) => PAD + ((x - x0) / (x1 - x0)) * (W - 2 * PAD), sy = (y) => H - PAD - ((y - y0) / (y1 - y0)) * (H - 2 * PAD);
  const r = (n) => Math.round(n * 100) / 100;
  const parts = [];
  if (d.grid) { const stepX = niceStep(x1 - x0), stepY = niceStep(y1 - y0); for (let x = Math.ceil(x0 / stepX) * stepX; x <= x1; x += stepX) parts.push(`<line x1="${r(sx(x))}" y1="${PAD}" x2="${r(sx(x))}" y2="${H - PAD}" class="dg-grid"/>`); for (let y = Math.ceil(y0 / stepY) * stepY; y <= y1; y += stepY) parts.push(`<line x1="${PAD}" y1="${r(sy(y))}" x2="${W - PAD}" y2="${r(sy(y))}" class="dg-grid"/>`); }
  if (d.axes !== false) {
    const ax = x0 <= 0 && x1 >= 0 ? sx(0) : PAD, ay = y0 <= 0 && y1 >= 0 ? sy(0) : H - PAD;
    parts.push(`<line x1="${PAD}" y1="${r(ay)}" x2="${W - PAD}" y2="${r(ay)}" class="dg-axis"/><line x1="${r(ax)}" y1="${PAD}" x2="${r(ax)}" y2="${H - PAD}" class="dg-axis"/>`);
  }
  d.elements.forEach((el, i) => {
    const col = COL[el.color || 'primary'], dash = el.style === 'dashed' ? '6 5' : el.style === 'dotted' ? '2 4' : '';
    const stroke = `stroke="${col}" ${dash ? `stroke-dasharray="${dash}"` : ''}`;
    switch (el.t) {
      case 'fn': {
        let f; try { f = compile(el.expr); } catch { break; }
        const [a, b] = el.domain || [x0, x1], pts = []; let pen = false;
        for (let k = 0; k <= 240; k++) { const x = a + ((b - a) * k) / 240; let y; try { y = f({ x, ...params }); } catch { y = NaN; }
          if (!Number.isFinite(y) || y < y0 - (y1 - y0) || y > y1 + (y1 - y0)) { pen = false; continue; } pts.push(`${pen ? 'L' : 'M'}${r(sx(x))} ${r(sy(y))}`); pen = true; }
        parts.push(`<path d="${pts.join('')}" fill="none" ${stroke} stroke-width="2.4" stroke-linecap="round"/>`);
        if (el.label) parts.push(`<text x="${W - PAD - 4}" y="${PAD + 12 + i * 0}" text-anchor="end" class="dg-label">${esc(el.label)}</text>`);
        break; }
      case 'point': parts.push(`<circle cx="${r(sx(el.x))}" cy="${r(sy(el.y))}" r="5" fill="${col}"/>${el.label ? `<text x="${r(sx(el.x) + 9)}" y="${r(sy(el.y) - 8)}" class="dg-label">${esc(el.label)}</text>` : ''}`); break;
      case 'segment': parts.push(`<line x1="${r(sx(el.x1))}" y1="${r(sy(el.y1))}" x2="${r(sx(el.x2))}" y2="${r(sy(el.y2))}" ${stroke} stroke-width="2.6" stroke-linecap="round"/>${el.label ? `<text x="${r(sx((el.x1 + el.x2) / 2) + 8)}" y="${r(sy((el.y1 + el.y2) / 2) - 6)}" class="dg-label">${esc(el.label)}</text>` : ''}`); break;
      case 'arrow': { const ax = sx(el.x1), ay = sy(el.y1), bx = sx(el.x2), by = sy(el.y2), a = Math.atan2(by - ay, bx - ax), hx = (s) => r(bx - 10 * Math.cos(a + s)), hy = (s) => r(by - 10 * Math.sin(a + s));
        parts.push(`<line x1="${r(ax)}" y1="${r(ay)}" x2="${r(bx)}" y2="${r(by)}" ${stroke} stroke-width="2.4"/><path d="M${r(bx)} ${r(by)}L${hx(0.4)} ${hy(0.4)}M${r(bx)} ${r(by)}L${hx(-0.4)} ${hy(-0.4)}" ${stroke} stroke-width="2.4" fill="none" stroke-linecap="round"/>${el.label ? `<text x="${r((ax + bx) / 2 + 8)}" y="${r((ay + by) / 2 - 6)}" class="dg-label">${esc(el.label)}</text>` : ''}`); break; }
      case 'circle': parts.push(`<ellipse cx="${r(sx(el.cx))}" cy="${r(sy(el.cy))}" rx="${r((el.r / (x1 - x0)) * (W - 2 * PAD))}" ry="${r((el.r / (y1 - y0)) * (H - 2 * PAD))}" fill="none" ${stroke} stroke-width="2.2"/>`); break;
      case 'polygon': parts.push(`<polygon points="${el.points.map(([x, y]) => `${r(sx(x))},${r(sy(y))}`).join(' ')}" fill="${col}" fill-opacity="0.12" ${stroke} stroke-width="2.2" stroke-linejoin="round"/>`); break;
      case 'text': parts.push(`<text x="${r(sx(el.x))}" y="${r(sy(el.y))}" class="dg-label" text-anchor="middle">${esc(el.text)}</text>`); break;
      case 'vline': parts.push(`<line x1="${r(sx(el.x))}" y1="${PAD}" x2="${r(sx(el.x))}" y2="${H - PAD}" ${stroke || ''} stroke-width="1.6" ${dash ? '' : 'stroke-dasharray="5 5"'}/>`); break;
      case 'hline': parts.push(`<line x1="${PAD}" y1="${r(sy(el.y))}" x2="${W - PAD}" y2="${r(sy(el.y))}" ${stroke} stroke-width="1.6" ${dash ? '' : 'stroke-dasharray="5 5"'}/>`); break;
      default:
    }
  });
  return `<svg class="diagram-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(d.caption || 'Diagram')}" id="${esc(id)}">${parts.join('')}</svg>`;
}
function niceStep(range) { const raw0 = range / 8, mag = Math.pow(10, Math.floor(Math.log10(raw0))), n = raw0 / mag; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag; }

export function diagramHTML(d, id = 'dg') {
  if (!d) return raw('');
  const params = defaultParams(d);
  const sliders = (d.params || []).map((p) => `<label class="dg-slider"><span class="dg-name">${esc(p.name)} = <output data-dg-out="${esc(p.name)}">${p.value}</output></span><input type="range" min="${p.min}" max="${p.max}" step="${p.step || (p.max - p.min) / 50}" value="${p.value}" data-dg="${esc(id)}" data-dg-param="${esc(p.name)}" aria-label="Adjust ${esc(p.name)}"></label>`).join('');
  return raw(`<figure class="diagram" data-dg-root="${esc(id)}" data-dg-spec='${esc(JSON.stringify(d))}'>${diagramSVG(d, params, id)}${d.caption ? `<figcaption>${esc(d.caption)}</figcaption>` : ''}${sliders ? `<div class="dg-controls">${sliders}</div>` : ''}</figure>`);
}
// Called once from main: makes every slider update its own diagram.
export function installDiagramInteractions(root = document) {
  root.addEventListener('input', (e) => {
    const t = e.target; if (!t.matches?.('[data-dg-param]')) return;
    const fig = t.closest('[data-dg-root]'); if (!fig) return;
    let spec; try { spec = JSON.parse(fig.dataset.dgSpec); } catch { return; }
    const params = Object.fromEntries([...fig.querySelectorAll('[data-dg-param]')].map((i) => [i.dataset.dgParam, parseFloat(i.value)]));
    fig.querySelectorAll('[data-dg-out]').forEach((o) => { o.textContent = params[o.dataset.dgOut]; });
    const svg = fig.querySelector('svg'); const tmp = document.createElement('div'); tmp.innerHTML = diagramSVG(spec, params, svg.id); svg.replaceWith(tmp.firstChild);
  });
}
