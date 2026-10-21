// Monte Carlo: simulate N games from the projected scores.
//   margin ~ Normal(projected margin, σ_margin)   total ~ Normal(projected total, σ_total)
//   home = (total + margin) / 2, away = (total − margin) / 2, rounded to whole points;
//   tied games go to 5-minute overtimes until someone wins.
// The RNG is seeded per game so a published number is reproducible.
export const MC = Object.freeze({ n: 10000, marginSd: 12.5, totalSd: 17, otPts: 11, otSd: 3.5 });

export function seedFrom(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function rng(seed) {
  let a = seed >>> 0;
  const uni = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  const normal = () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u = 0; let v = 0;
    while (u === 0) u = uni();
    while (v === 0) v = uni();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
  return { uni, normal };
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];

export function simulate({ home, away, marginSd = MC.marginSd, totalSd = MC.totalSd, n = MC.n, seed = 1 }) {
  const R = rng(seed);
  const meanMargin = home - away;
  const meanTotal = home + away;
  const hs = new Int16Array(n);
  const as = new Int16Array(n);
  let homeWins = 0;
  let ots = 0;
  for (let i = 0; i < n; i++) {
    const m = meanMargin + marginSd * R.normal();
    const t = meanTotal + totalSd * R.normal();
    let h = Math.round((t + m) / 2);
    let a = Math.round((t - m) / 2);
    let guard = 0;
    while (h === a && guard++ < 6) {
      ots++;
      h += Math.max(0, Math.round(MC.otPts + (meanMargin / 48) * 5 / 2 + MC.otSd * R.normal()));
      a += Math.max(0, Math.round(MC.otPts - (meanMargin / 48) * 5 / 2 + MC.otSd * R.normal()));
    }
    if (h === a) h += R.uni() < 0.5 ? 1 : -1;
    hs[i] = h; as[i] = a;
    if (h > a) homeWins++;
  }
  const margins = Array.from(hs, (h, i) => h - as[i]).sort((x, y) => x - y);
  const totals = Array.from(hs, (h, i) => h + as[i]).sort((x, y) => x - y);
  const hSorted = Array.from(hs).sort((x, y) => x - y);
  const aSorted = Array.from(as).sort((x, y) => x - y);
  const hist = (arr, width) => {
    const bins = new Map();
    for (const v of arr) { const b = Math.floor(v / width) * width; bins.set(b, (bins.get(b) || 0) + 1); }
    return [...bins.entries()].sort((x, y) => x[0] - y[0]).map(([lo, c]) => ({ lo, hi: lo + width, p: c / arr.length }));
  };
  return {
    n,
    seed,
    homeWinProb: homeWins / n,
    otRate: ots / n,
    margin: { mean: meanMargin, sd: marginSd, p10: quantile(margins, 0.1), p25: quantile(margins, 0.25), p50: quantile(margins, 0.5), p75: quantile(margins, 0.75), p90: quantile(margins, 0.9), hist: hist(margins, 3) },
    total: { mean: meanTotal, sd: totalSd, p10: quantile(totals, 0.1), p25: quantile(totals, 0.25), p50: quantile(totals, 0.5), p75: quantile(totals, 0.75), p90: quantile(totals, 0.9), hist: hist(totals, 5) },
    homeScore: { p25: quantile(hSorted, 0.25), p50: quantile(hSorted, 0.5), p75: quantile(hSorted, 0.75) },
    awayScore: { p25: quantile(aSorted, 0.25), p50: quantile(aSorted, 0.5), p75: quantile(aSorted, 0.75) },
    // Probability the home side covers a home line L (home −5.5 → L = −5.5): margin + L > 0.
    cover: (line) => margins.filter((m) => m + line > 0).length / n,
    over: (line) => totals.filter((t) => t > line).length / n,
    push: (line) => (Number.isInteger(line) ? margins.filter((m) => m + line === 0).length / n : 0),
  };
}
