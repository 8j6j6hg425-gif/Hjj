// Grading + calibration. A prediction is graded only against the pre-tip snapshot that
// was published, never re-computed after the fact.
import { MC } from './montecarlo.js';

const BUCKETS = [[0.5, 0.55], [0.55, 0.6], [0.6, 0.65], [0.65, 0.7], [0.7, 0.75], [0.75, 0.8], [0.8, 0.85], [0.85, 1.0001]];

export function grade(preds, gamesById) {
  const graded = [];
  for (const p of preds) {
    const g = gamesById[p.gameId];
    if (!g || g.status !== 'final' || g.home.score === null) continue;
    const homeWon = g.home.score > g.away.score;
    const winnerWon = (p.winner === g.home.abbr) === homeWon;
    graded.push({ ...p, final: { home: g.home.score, away: g.away.score }, correct: winnerWon, actualMargin: g.home.score - g.away.score });
  }
  return summarize(graded);
}

export function summarize(graded) {
  const n = graded.length;
  if (!n) return { n: 0, correct: 0, pct: null, brier: null, logLoss: null, buckets: [], residualSd: null, graded: [] };
  let brier = 0; let ll = 0; let correct = 0; let resid = 0; let residN = 0;
  for (const g of graded) {
    const y = g.correct ? 1 : 0;
    brier += (g.pWin - y) ** 2;
    ll += -Math.log(Math.max(1e-6, y ? g.pWin : 1 - g.pWin));
    correct += y;
    if (g.spread !== undefined && g.spread !== null) { resid += (g.actualMargin - g.spread) ** 2; residN++; }
  }
  const buckets = BUCKETS.map(([lo, hi]) => {
    const inB = graded.filter((g) => g.pWin >= lo && g.pWin < hi);
    return {
      lo, hi: Math.min(1, hi), n: inB.length,
      avgP: inB.length ? inB.reduce((s, g) => s + g.pWin, 0) / inB.length : null,
      hitRate: inB.length ? inB.filter((g) => g.correct).length / inB.length : null,
    };
  });
  return {
    n, correct, pct: correct / n,
    brier: brier / n,
    brierBaseline: 0.25, // always saying 50%
    logLoss: ll / n,
    buckets,
    residualSd: residN ? Math.sqrt(resid / residN) : null,
    residualN: residN,
    graded,
  };
}

/** Margin σ used by the simulator, shrunk from the season's residuals toward the prior. */
export function calibratedSd(record, priorWeight = 150) {
  if (!record?.residualN) return MC.marginSd;
  const n = record.residualN;
  const v = (n * record.residualSd ** 2 + priorWeight * MC.marginSd ** 2) / (n + priorWeight);
  return Math.min(15, Math.max(10.5, Math.sqrt(v)));
}
