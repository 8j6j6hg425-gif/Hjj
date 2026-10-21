import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phi, liveWinProb, minutesRemaining, parseLive } from '../../server/live.js';

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `expected ${b}±${eps}, got ${a}`);

test('normal CDF', () => {
  near(phi(0), 0.5, 1e-7);
  near(phi(1.96), 0.975, 1e-3);
  near(phi(-1), 0.1587, 1e-3);
});

test('live win probability: tip-off equals the pregame normal model, end equals the lead', () => {
  near(liveWinProb(0, 7, 48, 12.5), phi(7 / 12.5), 1e-12);
  assert.equal(liveWinProb(3, -10, 0), 1);
  assert.equal(liveWinProb(-1, 10, 0), 0);
  // Same lead matters more late.
  assert.ok(liveWinProb(5, 0, 2) > liveWinProb(5, 0, 30));
  near(minutesRemaining(3, '5:32'), 12 + 5 + 32 / 60, 1e-9);
  assert.equal(minutesRemaining(5, '2:00'), 2);
});

test('parseLive: score, run, streak, leaders', () => {
  const comp = {
    status: { displayClock: '1:00', period: 4, type: { state: 'in', shortDetail: '1:00 - 4th' } },
    competitors: [
      { homeAway: 'home', score: '100', team: { id: '2', abbreviation: 'BOS' }, linescores: [{ value: 25 }, { value: 25 }, { value: 25 }, { value: 25 }] },
      { homeAway: 'away', score: '95', team: { id: '18', abbreviation: 'NY' }, linescores: [{ value: 24 }, { value: 24 }, { value: 24 }, { value: 23 }] },
    ],
  };
  const mk = (k, tid, v, ath) => ({ id: String(k), period: { number: 4 }, clock: { displayValue: '2:00' }, team: { id: tid }, shootingPlay: true, scoringPlay: v > 0, scoreValue: v, participants: [{ athlete: { id: ath } }], homeScore: 90 + k, awayScore: 95, text: v ? 'makes jumper' : 'misses jumper' });
  const summary = { header: { id: '77', competitions: [comp] }, plays: [mk(1, '18', 0, 'x'), mk(2, '2', 2, 'a'), mk(3, '2', 3, 'a'), mk(4, '2', 2, 'a'), mk(5, '2', 3, 'b')] };
  const l = parseLive(summary, { prediction: { components: { spread: 2 }, winner: 'BOS', pWin: 0.6, pHome: 0.6 } }, 12.5);
  assert.equal(l.state, 'live');
  assert.equal(l.home.abbr, 'BOS');
  assert.equal(l.away.abbr, 'NYK');
  assert.deepEqual(l.run, { team: 'BOS', pts: 10, opp: 0 });
  assert.equal(l.hot[0].made, 3);
  assert.ok(l.winProb.model > 0.8);
  assert.equal(l.home.lines.length, 4);
});
