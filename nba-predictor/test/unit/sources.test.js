import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEvent, parseOddsEntry, parseBox, parseSummaryExtras, absenceProbability, americanOdds, dayKey } from '../../server/sources/espn.js';
import { classify, watchBox } from '../../server/enrich/broadcast.js';
import { sanitize } from '../../server/enrich/insights.js';

const event = {
  id: '401700001',
  date: '2026-10-22T00:00Z',
  season: { year: 2027, type: 2 },
  status: { type: { state: 'pre', completed: false, name: 'STATUS_SCHEDULED', shortDetail: '10/21 - 8:00 PM EDT' } },
  competitions: [{
    neutralSite: false,
    venue: { fullName: 'Madison Square Garden', address: { city: 'New York', state: 'NY' } },
    competitors: [
      { homeAway: 'home', score: '0', team: { id: '18', abbreviation: 'NY', displayName: 'New York Knicks' }, records: [{ name: 'overall', type: 'total', summary: '0-0' }] },
      { homeAway: 'away', score: '0', team: { id: '2', abbreviation: 'BOS', displayName: 'Boston Celtics' }, records: [] },
    ],
    geoBroadcasts: [
      { type: { shortName: 'TV' }, market: { type: 'National' }, media: { shortName: 'NBC' } },
      { type: { shortName: 'Streaming' }, market: { type: 'National' }, media: { shortName: 'Peacock' } },
      { type: { shortName: 'Radio' }, market: { type: 'Home' }, media: { shortName: 'ESPN NY 98.7' } },
    ],
    odds: [{
      provider: { name: 'ESPN BET' }, details: 'NY -2.5', overUnder: 224.5,
      moneyline: { home: { close: { odds: '-135' } }, away: { close: { odds: '+115' } } },
      pointSpread: { home: { close: { line: '-2.5', odds: '-110' } } },
    }],
  }],
};

test('parseEvent: teams, ET day key, venue, broadcasts, odds', () => {
  const g = parseEvent(event);
  assert.equal(g.home.abbr, 'NYK');
  assert.equal(g.away.abbr, 'BOS');
  assert.equal(g.day, '2026-10-21', 'midnight UTC tip is the previous US Eastern day');
  assert.equal(g.status, 'scheduled');
  assert.equal(g.venue.name, 'Madison Square Garden');
  assert.deepEqual(g.broadcasts.map((b) => b.name), ['NBC', 'Peacock'], 'radio dropped');
  assert.equal(g.odds[0].book, 'ESPN BET');
  assert.equal(g.odds[0].homeML, -135);
  assert.equal(g.odds[0].awayML, 115);
  assert.equal(g.odds[0].spread, -2.5);
  assert.equal(g.odds[0].total, 224.5);
});

test('parseOddsEntry: legacy shape gets its sign from the details string', () => {
  const o = parseOddsEntry({ provider: { name: 'Book' }, details: 'BOS -4.5', spread: 4.5, overUnder: 219, homeTeamOdds: { moneyLine: 160 }, awayTeamOdds: { moneyLine: -190 } }, 'NYK', 'BOS');
  assert.equal(o.spread, 4.5, 'away favoured → home line positive');
  assert.equal(o.homeML, 160);
  assert.equal(parseOddsEntry({ provider: { name: 'B' } }, 'NYK', 'BOS'), null, 'empty line dropped');
  assert.equal(americanOdds('EVEN'), 100);
  assert.equal(americanOdds('OFF'), null);
});

test('parseEvent rejects non-NBA teams (All-Star etc.)', () => {
  const e = structuredClone(event);
  e.competitions[0].competitors[0].team.abbreviation = 'LEB';
  assert.equal(parseEvent(e), null);
});

test('parseBox: team stats by key, players by label, minutes', () => {
  const summary = {
    boxscore: {
      teams: [
        { team: { abbreviation: 'NY' }, statistics: [{ name: 'fieldGoalsMade-fieldGoalsAttempted', displayValue: '40-85' }, { name: 'turnovers', displayValue: '12' }, { name: 'offensiveRebounds', displayValue: '11' }, { name: 'freeThrowsMade-freeThrowsAttempted', displayValue: '18-22' }] },
        { team: { abbreviation: 'BOS' }, statistics: [{ name: 'fieldGoalsMade-fieldGoalsAttempted', displayValue: '38-90' }, { name: 'totalTurnovers', displayValue: '9' }] },
      ],
      players: [{ team: { abbreviation: 'NY' }, statistics: [{ labels: ['MIN', 'PTS', 'FG', 'TO'], athletes: [{ athlete: { id: '1', displayName: 'A' }, stats: ['35', '28', '10-19', '2'] }, { athlete: { id: '2' }, didNotPlay: true, stats: [] }] }] }],
    },
  };
  const b = parseBox(summary, { id: '1', home: { abbr: 'NYK', score: 110 }, away: { abbr: 'BOS', score: 104 } });
  assert.equal(b.teams.NYK.fga, 85);
  assert.equal(b.teams.NYK.tov, 12);
  assert.equal(b.teams.NYK.pts, 110);
  assert.equal(b.teams.BOS.tov, 9);
  assert.equal(b.players.length, 1);
  assert.deepEqual([b.players[0].min, b.players[0].pts, b.players[0].fgm, b.players[0].fga], [35, 28, 10, 19]);
});

test('parseSummaryExtras: books, predictor, injuries', () => {
  const g = parseEvent(event);
  const x = parseSummaryExtras({
    pickcenter: [{ provider: { name: 'DraftKings' }, details: 'NY -3', spread: -3, overUnder: 223, homeTeamOdds: { moneyLine: -150 }, awayTeamOdds: { moneyLine: 130 } }],
    predictor: { homeTeam: { gameProjection: '58.3' }, awayTeam: { gameProjection: '41.7' } },
    injuries: [{ team: { abbreviation: 'BOS' }, injuries: [{ athlete: { id: '9', displayName: 'Some Player' }, status: 'Questionable', details: { type: 'Knee' } }] }],
  }, g);
  assert.equal(x.books[0].book, 'DraftKings');
  assert.equal(x.books[0].spread, -3);
  assert.equal(x.predictor.home, 0.583);
  assert.equal(x.injuries[0].team, 'BOS');
  assert.equal(x.injuries[0].status, 'Questionable');
  assert.equal(absenceProbability('Out'), 1);
  assert.equal(absenceProbability('Day-To-Day'), 0.35);
});

test('watch box: free vs subscription, unknowns not guessed', () => {
  assert.equal(classify('NBC').access, 'free');
  assert.equal(classify('ABC').label, 'FREE');
  assert.equal(classify('Peacock').access, 'subscription');
  assert.equal(classify('Prime Video').access, 'subscription');
  assert.equal(classify('NBA League Pass').access, 'subscription');
  assert.equal(classify('Some New Channel').access, 'unknown');
  assert.match(watchBox([]).note, /not available/);
});

test('insights: items without a citation or for the wrong team are dropped', () => {
  const games = [{ id: '1', home: { abbr: 'NYK' }, away: { abbr: 'BOS' } }];
  const out = sanitize({ games: [
    { gameId: '1', consensus: [
      { source: 'Site A', pick: 'NYK', winProbability: 0.6, url: 'https://a.example/x' },
      { source: 'Site B', pick: 'NYK', winProbability: 0.6, url: 'not a url' },
      { source: 'Site C', pick: 'LAL', winProbability: null, url: 'https://c.example' },
    ], pulse: { summary: 'Chatter', tone: 'split', sources: [] } },
    { gameId: 'zzz', consensus: [], pulse: { summary: 'x', tone: 'quiet', sources: [] } },
  ] }, games);
  assert.deepEqual(Object.keys(out), ['1']);
  assert.equal(out['1'].consensus.length, 1);
  assert.equal(out['1'].pulse, null, 'pulse without sources is not shown');
});

test('dayKey uses the requested zone', () => {
  assert.equal(dayKey('2026-10-22T05:30:00Z', 'America/Phoenix'), '2026-10-21');
  assert.equal(dayKey('2026-10-22T05:30:00Z', 'America/New_York'), '2026-10-22');
});

test('watch options: your services per network, antenna for free OTA', async () => {
  const { watchOptions, watchBox } = await import('../../server/enrich/broadcast.js');
  const g = { home: { name: 'Boston Celtics' }, away: { name: 'New York Knicks' } };
  const svc = (name, market = 'national') => watchOptions({ name, market, ...classify(name) }, g).map((o) => o.service);
  assert.deepEqual(svc('NBC'), ['antenna', 'peacock', 'directv']);
  assert.deepEqual(svc('Peacock'), ['peacock']);
  assert.deepEqual(svc('Prime Video'), ['prime']);
  assert.deepEqual(svc('ESPN'), ['directv', 'espn']);
  assert.deepEqual(svc('ABC'), ['antenna', 'directv', 'espn']);
  assert.ok(!svc('NBC').includes('netflix'));
  assert.deepEqual(svc('Some RSN', 'home'), ['directv', 'leaguepass']);
  const prime = watchOptions({ name: 'Prime Video', market: 'national' }, g)[0];
  assert.match(prime.url, /^https:\/\/www\.amazon\.com\/s\?k=NBA%20New%20York%20Knicks%20Boston%20Celtics&i=instant-video$/);
  assert.equal(watchBox([{ name: 'NBC', market: 'national', kind: 'tv' }, { name: 'Peacock', market: 'national', kind: 'streaming' }], g).options.filter((o) => o.service === 'peacock').length, 2);
});

test('insights: cited injury news is kept, uncited or wrong-team news dropped', () => {
  const games = [{ id: '1', home: { abbr: 'NYK' }, away: { abbr: 'BOS' } }];
  const out = sanitize({ games: [{ gameId: '1', consensus: [], pulse: null, injuryNews: [
    { team: 'BOS', player: 'A Player', status: 'Out', url: 'https://news.example/a' },
    { team: 'BOS', player: 'B Player', status: 'Out', url: '' },
    { team: 'LAL', player: 'C Player', status: 'Out', url: 'https://news.example/c' },
    { team: 'NYK', player: 'D Player', status: 'Maybe', url: 'https://news.example/d' },
  ] }] }, games);
  assert.deepEqual(out['1'].injuryNews.map((n) => n.player), ['A Player']);
  assert.equal(out['1'].injuryNews[0].fromNews, true);
});
