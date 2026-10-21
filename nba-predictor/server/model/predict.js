// Combines the stack for one game:
//   1. Elo spread        = (R_home − R_away + HCA_elo) / 28
//   2. Efficiency spread = projected home − away points (pace × ratings, + home court)
//   3. Base spread       = 0.5 · Elo + 0.5 · efficiency; base total from efficiency
//   4. + rest / travel / injury adjustments (points)
//   5. 10,000 Monte Carlo games → win probability, score range, spread/total distributions
//   6. Compare with the no-vig market probability → edge
import { ELO, eloDiff, eloToPoints, expected } from './elo.js';
import { project } from './efficiency.js';
import { ADJ } from './adjust.js';
import { simulate, seedFrom, MC } from './montecarlo.js';
import { consensus, EDGE_FLAG, evPer100 } from './market.js';

export const BLEND = Object.freeze({ elo: 0.5, eff: 0.5 });
export const RARE = 0.85;

const r1 = (x) => Math.round(x * 10) / 10;
const pct = (p) => `${(p * 100).toFixed(1)}%`;

export function predictGame({ game, elo, eff, ctx, injuries, books = [], marginSd = MC.marginSd, earlyUncertainty = 0 }) {
  const H = game.home.abbr;
  const A = game.away.abbr;
  const eh = elo[H] ?? ELO.base;
  const ea = elo[A] ?? ELO.base;
  const dElo = eloDiff(eh, ea, game.neutral);
  const eloSpread = eloToPoints(dElo);
  const proj = project(eff, H, A, { neutral: game.neutral, hcaPts: ADJ.hcaPts });
  const effSpread = proj.home - proj.away;
  const baseSpread = BLEND.elo * eloSpread + BLEND.eff * effSpread;
  const baseTotal = proj.home + proj.away;

  const adjHome = ctx.home.pts + injuries.home.pts;
  const adjAway = ctx.away.pts + injuries.away.pts;
  const spread = baseSpread + adjHome - adjAway; // home margin
  const homePts = baseTotal / 2 + spread / 2;
  const awayPts = baseTotal / 2 - spread / 2;

  const sd = Math.sqrt(marginSd ** 2 + earlyUncertainty ** 2);
  const sim = simulate({ home: homePts, away: awayPts, marginSd: sd, seed: seedFrom(`${game.id}|${game.day}`) });
  const pHome = sim.homeWinProb;
  const winner = pHome >= 0.5 ? H : A;
  const pWin = Math.max(pHome, 1 - pHome);

  const mkt = consensus(books);
  const market = mkt.bookCount ? {
    ...mkt,
    edgeHome: mkt.noVigHome !== null ? pHome - mkt.noVigHome : null,
    coverHome: mkt.spread !== null ? sim.cover(mkt.spread) : null,
    pushSpread: mkt.spread !== null ? sim.push(mkt.spread) : null,
    over: mkt.total !== null ? sim.over(mkt.total) : null,
  } : null;
  if (market && market.edgeHome !== null) market.flag = Math.abs(market.edgeHome) >= EDGE_FLAG;

  const winnerSide = winner === H ? 'home' : 'away';
  const loser = winner === H ? A : H;
  const lines = [];
  lines.push(`Elo: ${H} ${Math.round(eh)} vs ${A} ${Math.round(ea)}${game.neutral ? ' (neutral site)' : ` + ${ELO.hca} home`} → ${H} ${eloSpread >= 0 ? '+' : ''}${r1(eloSpread)} pts (Elo win prob ${pct(expected(dElo))}).`);
  const th = eff.teams[H]; const ta = eff.teams[A];
  lines.push(`Efficiency: net rating ${H} ${th.net >= 0 ? '+' : ''}${r1(th.net)} vs ${A} ${ta.net >= 0 ? '+' : ''}${r1(ta.net)} per 100; pace ${r1(proj.pace)} → ${H} ${r1(proj.home)}–${r1(proj.away)} ${A}.`);
  const adjNotes = [
    ...ctx.home.notes.map((n) => `${H} ${n}`), ...ctx.away.notes.map((n) => `${A} ${n}`),
    ...(injuries.home.pts ? [`${H} injuries ${r1(injuries.home.pts)}`] : []), ...(injuries.away.pts ? [`${A} injuries ${r1(injuries.away.pts)}`] : []),
  ];
  lines.push(adjNotes.length ? `Adjustments: ${adjNotes.join('; ')} → net ${H} ${adjHome - adjAway >= 0 ? '+' : ''}${r1(adjHome - adjAway)}.` : 'Adjustments: no rest, travel or injury edge either way.');
  lines.push(`Simulation: ${sim.n.toLocaleString('en-US')} games (σ ${r1(sd)}) → ${winner} wins ${pct(pWin)}; median margin ${H} ${sim.margin.p50 >= 0 ? '+' : ''}${sim.margin.p50}, 80% range ${sim.margin.p10} to ${sim.margin.p90}.`);
  if (market && market.noVigHome !== null) {
    const mw = winnerSide === 'home' ? market.noVigHome : 1 - market.noVigHome;
    const e = pWin - mw;
    lines.push(`Market: no-vig ${winner} ${pct(mw)} across ${market.bookCount} book${market.bookCount > 1 ? 's' : ''} → model ${e >= 0 ? '+' : ''}${(e * 100).toFixed(1)} pts${Math.abs(e) >= EDGE_FLAG ? ' (flagged gap)' : ''}.`);
  } else lines.push('Market: no moneyline available at refresh — no edge computed.');

  const best = market ? (winnerSide === 'home' ? market.bestHome : market.bestAway) : null;
  return {
    winner, loser, winnerSide, pHome, pWin,
    confidence: pWin,
    rare: pWin >= RARE,
    projected: { home: Math.round(homePts), away: Math.round(awayPts), homeExact: r1(homePts), awayExact: r1(awayPts), pace: r1(proj.pace) },
    components: {
      eloHome: r1(eh), eloAway: r1(ea), eloDiff: r1(dElo), eloSpread: r1(eloSpread), eloProb: expected(dElo),
      effSpread: r1(effSpread), baseSpread: r1(baseSpread), baseTotal: r1(baseTotal),
      adjHome: r1(adjHome), adjAway: r1(adjAway), spread: r1(spread), sd: r1(sd),
    },
    sim: { n: sim.n, seed: sim.seed, otRate: sim.otRate, margin: sim.margin, total: sim.total, homeScore: sim.homeScore, awayScore: sim.awayScore },
    market,
    bestPrice: best ? { ...best, ev: evPer100(pWin, best.ml) } : null,
    analysis: lines,
  };
}
