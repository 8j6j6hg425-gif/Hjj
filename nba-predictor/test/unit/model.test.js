import { test } from 'node:test';
import assert from 'node:assert/strict';
import { implied, bookLine, consensus, evPer100 } from '../../server/model/market.js';
import { runElo, expected, ELO, seasonStartRatings } from '../../server/model/elo.js';
import { simulate, seedFrom } from '../../server/model/montecarlo.js';
import { gameLogs, ratings, project } from '../../server/model/efficiency.js';
import { scheduleContext, injuryDowngrade, playerImpacts } from '../../server/model/adjust.js';
import { summarize, calibratedSd } from '../../server/model/calibration.js';
import { predictGame } from '../../server/model/predict.js';
import { milesBetween, BY_ABBR, normAbbr } from '../../server/teams.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} expected ${b}±${eps}, got ${a}`);

test('moneyline → implied → no-vig', () => {
  near(implied(-150), 0.6, 1e-9);
  near(implied(130), 100 / 230, 1e-9);
  near(implied(100), 0.5, 1e-9);
  const l = bookLine({ book: 'X', homeML: -150, awayML: 130 });
  near(l.vig, 0.6 + 100 / 230 - 1, 1e-9);
  near(l.noVigHome, 0.6 / (0.6 + 100 / 230), 1e-9);
  near(evPer100(0.6, -150), 0, 1e-9, 'fair price has zero EV');
  assert.ok(evPer100(0.65, -150) > 0);
});

test('market consensus is the median and best price is the highest payout', () => {
  const c = consensus([
    { book: 'A', homeML: -150, awayML: 130, spread: -3.5, total: 220.5 },
    { book: 'B', homeML: -140, awayML: 120, spread: -3, total: 221 },
    { book: 'C', homeML: -160, awayML: 140, spread: -4, total: 220 },
  ]);
  assert.equal(c.bookCount, 3);
  assert.equal(c.spread, -3.5);
  assert.equal(c.total, 220.5);
  assert.equal(c.bestHome.ml, -140);
  assert.equal(c.bestHome.book, 'B');
  assert.equal(c.bestAway.ml, 140);
});

const final = (id, day, home, away, hs, as, season = 2027) => ({ id, day, date: `${day}T23:00:00Z`, season, status: 'final', neutral: false, home: { abbr: home, score: hs }, away: { abbr: away, score: as } });

test('Elo: zero-sum updates, home edge, season regression', () => {
  near(expected(0), 0.5, 1e-12);
  near(expected(ELO.hca) + expected(-ELO.hca), 1, 1e-12);
  const { ratings: r } = runElo([final('1', '2026-10-21', 'BOS', 'NYK', 110, 100)]);
  near(r.BOS + r.NYK, 3000, 1e-9, 'zero-sum');
  assert.ok(r.BOS > 1500 && r.NYK < 1500);
  // A road upset moves ratings more than a home win of the same margin.
  const { ratings: u } = runElo([final('1', '2026-10-21', 'BOS', 'NYK', 100, 110)]);
  assert.ok(1500 - u.BOS > r.BOS - 1500);
  const s = seasonStartRatings({ BOS: 1600 }, 2026, 2027);
  near(s.BOS, 0.75 * 1600 + 0.25 * 1505, 1e-9);
});

test('Monte Carlo is reproducible, has no ties, and matches the normal model', () => {
  const a = simulate({ home: 112, away: 105, seed: seedFrom('g1') });
  const b = simulate({ home: 112, away: 105, seed: seedFrom('g1') });
  assert.equal(a.homeWinProb, b.homeWinProb);
  // P(N(7, 12.5) > 0) ≈ 0.712; OT handling nudges it slightly.
  near(a.homeWinProb, 0.712, 0.015);
  near(a.margin.p50, 7, 1);
  assert.equal(a.n, 10000);
  near(a.cover(-7) + (1 - a.cover(-7)), 1, 1e-9);
});

test('calibration: typical favourites land 55–80%, 85%+ needs a huge edge', () => {
  for (const spread of [3, 5, 7, 10]) {
    const p = simulate({ home: 110 + spread / 2, away: 110 - spread / 2, seed: 7 }).homeWinProb;
    assert.ok(p > 0.55 && p < 0.8, `spread ${spread} → ${p}`);
  }
  assert.ok(simulate({ home: 117, away: 103, seed: 7 }).homeWinProb >= 0.85, '14-point spread is a rare 85%+ game');
});

test('calibrated σ shrinks toward 12.5 and is bounded', () => {
  assert.equal(calibratedSd(null), 12.5);
  near(calibratedSd({ residualN: 150, residualSd: 14 }), Math.sqrt((150 * 196 + 150 * 156.25) / 300), 1e-9);
  assert.equal(calibratedSd({ residualN: 100000, residualSd: 30 }), 15);
});

test('summary: Brier, record and buckets', () => {
  const s = summarize([{ pWin: 0.6, correct: true, spread: 3, actualMargin: 5 }, { pWin: 0.7, correct: false, spread: 5, actualMargin: -2 }]);
  assert.equal(s.n, 2);
  assert.equal(s.correct, 1);
  near(s.brier, ((0.4) ** 2 + 0.7 ** 2) / 2, 1e-12);
  assert.equal(s.buckets.find((b) => b.lo === 0.6).n, 1);
  near(s.residualSd, Math.sqrt((4 + 49) / 2), 1e-12);
});

function boxFor(id, home, away, hs, as) {
  const t = (pts) => ({ fga: 88, fgm: 41, fg3m: 13, fta: 22, ftm: 17, oreb: 10, dreb: 34, tov: 13, pts });
  return { id, teams: { [home]: t(hs), [away]: t(as) }, players: [{ id: `${home}1`, name: 'H Star', team: home, min: 36, pts: 30, fgm: 11, fga: 20, fta: 8, ftm: 7, oreb: 1, dreb: 6, ast: 6, stl: 1, blk: 1, tov: 3, pf: 2 }] };
}

test('efficiency: possessions, ratings and prior blending', () => {
  const games = [final('1', '2026-10-21', 'BOS', 'NYK', 120, 100)];
  const boxes = { 1: boxFor('1', 'BOS', 'NYK', 120, 100) };
  const logs = gameLogs(games, boxes);
  assert.equal(logs.length, 2);
  near(logs[0].poss, 88 - 10 + 13 + 0.44 * 22, 1e-9);
  const R = ratings(logs, { season: 2027, teams: ['BOS', 'NYK'], priors: { __lg: 114, __pace: 99 } });
  // One game against a prior worth 10: the blend is 1/11 of the way to the raw number.
  assert.ok(R.teams.BOS.o > 114 && R.teams.BOS.o < 118);
  near(R.teams.BOS.priorWeight, 10 / 11, 1e-12);
  const p = project(R, 'BOS', 'NYK', { hcaPts: 2.3 });
  assert.ok(p.home > p.away);
});

test('rest and travel: back-to-back detection and mileage', () => {
  near(milesBetween(BY_ABBR.BOS, BY_ABBR.LAL), 2600, 60);
  const g1 = { ...final('1', '2026-10-21', 'LAL', 'BOS', 100, 90), date: '2026-10-22T02:30:00Z' };
  const g2 = { id: '2', day: '2026-10-22', date: '2026-10-23T02:00:00Z', season: 2027, status: 'scheduled', neutral: false, home: { abbr: 'BOS' }, away: { abbr: 'MIA' } };
  const ctx = scheduleContext([g1, g2], g2, 'BOS');
  assert.equal(ctx.restDays, 0);
  assert.ok(ctx.b2b);
  assert.ok(ctx.miles > 2500);
  assert.ok(ctx.pts < -1.5);
  assert.ok(ctx.zonesEast >= 3);
});

test('injury downgrade: Bayesian shrinkage and status weighting', () => {
  const games = Array.from({ length: 6 }, (_, i) => final(String(i), `2026-10-2${i}`, 'BOS', 'NYK', 110, 100));
  const boxes = Object.fromEntries(games.map((g) => [g.id, boxFor(g.id, 'BOS', 'NYK', 110, 100)]));
  const imp = playerImpacts(games, boxes, 2027);
  const p = imp.BOS1;
  near(p.shrink, 6 / 11, 1e-9);
  assert.ok(p.impact > 0 && p.impact < p.observed);
  const out = injuryDowngrade('BOS', [{ team: 'BOS', playerId: 'BOS1', player: 'H Star', status: 'Out' }], imp, games, boxes, 2027, '2026-10-30');
  const q = injuryDowngrade('BOS', [{ team: 'BOS', playerId: 'BOS1', player: 'H Star', status: 'Questionable' }], imp, games, boxes, 2027, '2026-10-30');
  near(out.pts, -p.impact, 1e-9);
  near(q.pts, -0.5 * p.impact, 1e-9);
});

test('predictGame produces a full, coherent prediction', () => {
  const games = [final('1', '2026-10-21', 'BOS', 'NYK', 120, 100)];
  const boxes = { 1: boxFor('1', 'BOS', 'NYK', 120, 100) };
  const R = ratings(gameLogs(games, boxes), { season: 2027, teams: ['BOS', 'NYK'] });
  const game = { id: '9', day: '2026-10-23', date: '2026-10-23T23:00:00Z', neutral: false, home: { abbr: 'BOS' }, away: { abbr: 'NYK' } };
  const ctx0 = { pts: 0, notes: [] };
  const p = predictGame({ game, elo: { BOS: 1550, NYK: 1500 }, eff: R, ctx: { home: ctx0, away: ctx0 }, injuries: { home: { pts: 0 }, away: { pts: 0 } }, books: [{ book: 'A', homeML: -200, awayML: 170, spread: -5, total: 225 }] });
  assert.equal(p.winner, 'BOS');
  assert.equal(p.confidence, p.pWin);
  assert.ok(p.pWin > 0.5 && p.pWin < 0.85);
  assert.equal(p.analysis.length, 5);
  near(p.market.edgeHome, p.pHome - p.market.noVigHome, 1e-12);
  assert.ok(p.sim.homeScore.p25 <= p.sim.homeScore.p75);
});

test('team abbreviation aliases', () => {
  assert.equal(normAbbr('GS'), 'GSW');
  assert.equal(normAbbr('UTAH'), 'UTA');
  assert.equal(normAbbr('WSH'), 'WAS');
  assert.equal(normAbbr('XYZ'), null);
});
