// Integration: synthetic feed → refresh → locked picks → grading the next day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gtbot-'));
process.env.NBA_DATA_DIR = path.join(tmp, 'data');
process.env.NBA_FIXTURE_DIR = path.join(tmp, 'feed');
delete process.env.ANTHROPIC_API_KEY;

const { generate } = await import('../fixtures/generate.js');
const { useFixtures } = await import('../../server/fixtures.js');
const { refreshAll, todayKey } = await import('../../server/refresh.js');
const { dueReason } = await import('../../server/scheduler.js');
useFixtures(process.env.NBA_FIXTURE_DIR);
const quiet = { info() {}, warn() {}, error() {} };

test('the app day flips at 06:00 Phoenix', () => {
  assert.equal(todayKey(new Date('2026-10-21T12:59:00Z')), '2026-10-20'); // 5:59 AM MST
  assert.equal(todayKey(new Date('2026-10-21T13:00:00Z')), '2026-10-21'); // 6:00 AM MST
});

test('scheduler cadence', () => {
  const s = { day: '2026-10-21' };
  assert.equal(dueReason(new Date('2026-10-21T13:00:00Z'), { day: '2026-10-20' }, null), 'morning publish');
  assert.equal(dueReason(new Date('2026-10-21T16:00:00Z'), s, new Date('2026-10-21T13:00:00Z')), 'market snapshot'); // 9 AM
  assert.equal(dueReason(new Date('2026-10-21T16:00:00Z'), s, new Date('2026-10-21T15:30:00Z')), null);
  assert.equal(dueReason(new Date('2026-10-22T01:00:00Z'), s, new Date('2026-10-22T00:30:00Z')), 'finals'); // 6 PM
});

test('publish → lock → grade', { timeout: 180000 }, async () => {
  generate(process.env.NBA_FIXTURE_DIR, '2026-10-21');
  const s1 = await refreshAll({ now: new Date('2026-10-21T14:00:00Z'), log: quiet });
  assert.equal(s1.day, '2026-10-21');
  assert.equal(s1.slate.length, 6);
  for (const g of s1.slate) {
    const p = g.prediction;
    assert.ok(p.pWin >= 0.5 && p.pWin < 1);
    assert.equal(p.confidence, p.pWin);
    assert.ok(g.publishedAt, 'pre-tip games are published');
    assert.ok(!p.retro);
    assert.ok(g.consensus.sources.length >= 1);
  }
  assert.ok(s1.pick);
  assert.equal(s1.pick.trueProbability, Math.max(...s1.slate.map((g) => g.prediction.pWin)));
  assert.equal(s1.record.n, 0);
  assert.ok(s1.backtest.n > 1000, 'walk-forward backtest over last season');

  // Later the same day: the published numbers don't move.
  const s2 = await refreshAll({ now: new Date('2026-10-21T19:00:00Z'), log: quiet });
  assert.deepEqual(s2.slate.map((g) => g.prediction.pWin), s1.slate.map((g) => g.prediction.pWin));
  assert.deepEqual(s2.slate.map((g) => g.publishedAt), s1.slate.map((g) => g.publishedAt));
  assert.equal(s2.pick.gameId, s1.pick.gameId);

  // Next morning: yesterday's games are final and graded against the locked picks.
  generate(process.env.NBA_FIXTURE_DIR, '2026-10-22');
  const s3 = await refreshAll({ now: new Date('2026-10-22T14:00:00Z'), log: quiet });
  assert.equal(s3.day, '2026-10-22');
  assert.equal(s3.record.n, 6);
  assert.ok(s3.record.brier > 0 && s3.record.brier < 0.5);
  const graded = s3.seasonGames.filter((g) => g.pick);
  assert.equal(graded.length, 6);
});

test('a prediction made after tip-off is labelled and never locked', { timeout: 120000 }, async () => {
  process.env.NBA_DATA_DIR = path.join(tmp, 'data-late');
  generate(process.env.NBA_FIXTURE_DIR, '2026-10-21');
  const s = await refreshAll({ now: new Date('2026-10-22T05:00:00Z'), log: quiet }); // 10 PM MST, games "scheduled" in feed but past tip
  assert.ok(s.slate.length > 0);
  for (const g of s.slate) {
    assert.ok(g.prediction.retro, 'flagged as computed after tip');
    assert.equal(g.publishedAt, undefined);
  }
  assert.equal(s.pick, null);
});
