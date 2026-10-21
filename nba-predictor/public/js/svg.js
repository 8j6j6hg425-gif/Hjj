// Hand-rolled SVG charts: thin marks, recessive grid, text in ink colours, per-mark
// tooltips via data-tip (handled globally in app.js).
import { esc, pct } from './fmt.js';

const W = 340;

export function histogram(bins, { label = '', marker = null, markerLabel = '' } = {}) {
  if (!bins?.length) return '';
  const H = 110; const pad = { l: 8, r: 8, t: 12, b: 22 };
  const lo = bins[0].lo; const hi = bins.at(-1).hi;
  const maxP = Math.max(...bins.map((b) => b.p));
  const x = (v) => pad.l + ((v - lo) / (hi - lo)) * (W - pad.l - pad.r);
  const y = (p) => pad.t + (1 - p / maxP) * (H - pad.t - pad.b);
  const bw = Math.max(1, x(bins[0].hi) - x(bins[0].lo) - 2);
  const ticks = [];
  const step = (hi - lo) > 120 ? 30 : (hi - lo) > 60 ? 15 : 10;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} distribution from 10,000 simulations">
    <line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}"/>
    ${bins.map((b) => `<rect x="${x(b.lo) + 1}" y="${y(b.p)}" width="${bw}" height="${H - pad.b - y(b.p)}" rx="2" fill="var(--accent)" opacity="${b.lo < 0 && b.hi <= 0 && label.includes('margin') ? 0.55 : 1}" data-tip="${esc(label)} ${b.lo} to ${b.hi - 1}: ${pct(b.p)}"/>`).join('')}
    ${ticks.map((v) => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text>`).join('')}
    ${marker !== null && marker >= lo && marker <= hi ? `<line x1="${x(marker)}" x2="${x(marker)}" y1="${pad.t - 6}" y2="${H - pad.b}" stroke="var(--series-2)" stroke-width="2"/><text x="${Math.min(W - 40, x(marker) + 4)}" y="${pad.t}" class="lbl-strong">${esc(markerLabel)}</text>` : ''}
    <text x="${pad.l}" y="${pad.t - 2}">${esc(label)}</text>
  </svg>`;
}

/** series: [{ name, color, points: [{ x: Date|number, y, tip }] }] — max 3 series. */
export function lineChart(series, { height = 200, yFmt = (v) => v.toFixed(0), xFmt = (v) => String(v), yLabel = '' } = {}) {
  const pts = series.flatMap((s) => s.points);
  if (pts.length < 2) return '<p class="meta">Not enough data points yet.</p>';
  const H = height; const pad = { l: 38, r: 46, t: 14, b: 24 };
  const xs = pts.map((p) => +p.x); const ys = pts.map((p) => p.y);
  let x0 = Math.min(...xs); let x1 = Math.max(...xs); if (x0 === x1) { x0 -= 1; x1 += 1; }
  let y0 = Math.min(...ys); let y1 = Math.max(...ys);
  const span = Math.max(1e-6, y1 - y0); y0 -= span * 0.1; y1 += span * 0.1;
  const X = (v) => pad.l + ((+v - x0) / (x1 - x0)) * (W - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - y0) / (y1 - y0)) * (H - pad.t - pad.b);
  const yt = [0, 0.5, 1].map((f) => y0 + f * (y1 - y0));
  const xt = [x0, (x0 + x1) / 2, x1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)} line chart">
    ${yt.map((v) => `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${yFmt(v)}</text>`).join('')}
    ${xt.map((v, i) => `<text x="${X(v)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(xFmt(v))}</text>`).join('')}
    ${series.map((s) => {
      const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
      const last = s.points.at(-1);
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        ${s.points.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${s.points.length > 40 ? 6 : 8}" fill="transparent" data-tip="${esc(p.tip || `${s.name}: ${yFmt(p.y)}`)}"/>`).join('')}
        <circle cx="${X(last.x)}" cy="${Y(last.y)}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>
        <text x="${X(last.x) + 7}" y="${Y(last.y) + 4}" class="lbl-strong">${esc(s.name)}</text>`;
    }).join('')}
  </svg>`;
}

/** Slate win-probability bars: one row per game, winner probability on a 50–100% scale. */
export function slateBars(slate) {
  const rows = [...slate].sort((a, b) => b.prediction.pWin - a.prediction.pWin);
  const rh = 34; const H = rows.length * rh + 26; const pad = { l: 92, r: 44 };
  const X = (p) => pad.l + ((p - 0.5) / 0.5) * (W - pad.l - pad.r);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Win probability of the predicted winner for every game">
    ${[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((p) => `<line class="grid" x1="${X(p)}" x2="${X(p)}" y1="4" y2="${H - 20}"/><text x="${X(p)}" y="${H - 6}" text-anchor="middle">${Math.round(p * 100)}%</text>`).join('')}
    ${rows.map((g, i) => {
      const p = g.prediction;
      const y = 8 + i * rh;
      const mk = p.market?.noVigHome;
      const mw = mk !== null && mk !== undefined ? (p.winnerSide === 'home' ? mk : 1 - mk) : null;
      return `<text x="${pad.l - 8}" y="${y + 15}" text-anchor="end" class="lbl-strong">${p.winner}</text><text x="${pad.l - 8}" y="${y + 27}" text-anchor="end">vs ${p.loser}</text>
        <rect x="${X(0.5)}" y="${y + 6}" width="${Math.max(2, X(p.pWin) - X(0.5))}" height="14" rx="4" fill="var(--accent)" data-tip="${p.winner} over ${p.loser}: model ${pct(p.pWin)}${mw !== null ? ` · market ${pct(mw)}` : ''}"/>
        ${mw !== null && mw >= 0.5 ? `<line x1="${X(mw)}" x2="${X(mw)}" y1="${y + 2}" y2="${y + 24}" stroke="var(--series-2)" stroke-width="2" data-tip="Market no-vig ${pct(mw)}"/>` : ''}
        <text x="${X(p.pWin) + 5}" y="${y + 18}" class="lbl-strong">${pct(p.pWin, 0)}</text>`;
    }).join('')}
  </svg>`;
}
