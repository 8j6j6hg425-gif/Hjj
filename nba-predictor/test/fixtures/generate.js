// Generates a SYNTHETIC set of ESPN-shaped feed files for tests and screenshots.
// Teams get hidden strengths, games are simulated, and nothing here is real NBA data.
// The server only reads these when NBA_FIXTURE_DIR is set and labels the UI as fixture mode.
//   node test/fixtures/generate.js <outDir> [today=2026-10-21]
import fs from 'node:fs';
import path from 'node:path';
import { TEAMS } from '../../server/teams.js';
import { monthChunks } from '../../server/refresh.js';
import { fixtureKey } from '../../server/fixtures.js';
import { rng } from '../../server/model/montecarlo.js';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

export function generate(outDir, today = '2026-10-21', opener = '2026-10-19') {
  fs.mkdirSync(outDir, { recursive: true });
  const R = rng(20261021);
  const put = (url, data) => fs.writeFileSync(path.join(outDir, fixtureKey(url)), JSON.stringify(data));
  const strength = Object.fromEntries(TEAMS.map((t, i) => [t.abbr, ((i * 7919) % 30) / 29 * 16 - 8 + R.normal() * 1.5]));
  const roster = Object.fromEntries(TEAMS.map((t) => [t.abbr, Array.from({ length: 10 }, (_, i) => ({ id: `${t.abbr}${i}`, name: `${t.abbr} Player ${i + 1}`, min: [36, 34, 32, 30, 28, 22, 20, 16, 12, 10][i], usage: [1.6, 1.3, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4][i] }))]));
  const espnId = Object.fromEntries(TEAMS.map((t, i) => [t.abbr, String(i + 1)]));
  let gid = 401800000;

  const box = (abbr, pts, poss) => {
    const fga = Math.round(poss * 0.88 + R.normal() * 3);
    const fg3a = Math.round(fga * 0.42);
    const fta = Math.round(poss * 0.24 + R.normal() * 2);
    const ftm = Math.round(fta * 0.78);
    const fg3m = Math.round(fg3a * 0.36);
    const fgm = Math.max(20, Math.round((pts - ftm - fg3m) / 2));
    const oreb = Math.round(10 + R.normal() * 2);
    const dreb = Math.round(33 + R.normal() * 3);
    const tov = Math.max(5, Math.round(poss * 0.13 + R.normal() * 2));
    return { abbr, fgm, fga, fg3m, fg3a, ftm, fta, oreb, dreb, tov, pts };
  };
  const teamStats = (b) => [
    { name: 'fieldGoalsMade-fieldGoalsAttempted', displayValue: `${b.fgm}-${b.fga}` },
    { name: 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', displayValue: `${b.fg3m}-${b.fg3a}` },
    { name: 'freeThrowsMade-freeThrowsAttempted', displayValue: `${b.ftm}-${b.fta}` },
    { name: 'offensiveRebounds', displayValue: String(b.oreb) },
    { name: 'defensiveRebounds', displayValue: String(b.dreb) },
    { name: 'turnovers', displayValue: String(b.tov) },
  ];
  const players = (b, out = new Set()) => {
    const ps = roster[b.abbr].filter((p) => !out.has(p.id));
    const tot = ps.reduce((s, p) => s + p.usage, 0);
    return ps.map((p) => {
      const share = p.usage / tot;
      const pts = Math.round(b.pts * share);
      return { athlete: { id: p.id, displayName: p.name }, stats: [String(p.min), String(pts), `${Math.round(b.fgm * share)}-${Math.round(b.fga * share)}`, `${Math.round(b.fg3m * share)}-${Math.round(b.fg3a * share)}`, `${Math.round(b.ftm * share)}-${Math.round(b.fta * share)}`, String(Math.round(7 * share * 5)), String(Math.round(6 * share * 5)), String(Math.round(b.tov * share)), '1', '0', String(Math.round(b.oreb * share)), String(Math.round(b.dreb * share)), '2', '+0'] };
    });
  };
  const LABELS = ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'];

  function season(year, { untilDay = null, slateDay = null, startDay = null } = {}) {
    const events = [];
    const start = startDay ? Date.parse(startDay) : Date.UTC(year - 1, 9, 21);
    const end = Date.UTC(year, 3, 12);
    const teams = TEAMS.map((t) => t.abbr);
    for (let d = start, k = 0; d <= end; d += 864e5, k++) {
      const day = new Date(d).toISOString().slice(0, 10);
      if (untilDay && day > untilDay) break;
      const shuffled = [...teams].sort(() => R.uni() - 0.5);
      const n = k % 3 === 0 ? 10 : 6;
      for (let i = 0; i < n; i++) {
        const home = shuffled[2 * i];
        const away = shuffled[2 * i + 1];
        const id = String(gid++);
        const date = `${day}T${['23:00', '23:30', '00:00', '02:00', '02:30'][i % 5]}Z`;
        const realDate = date.includes('T00') || date.includes('T02') ? new Date(Date.parse(date) + 864e5).toISOString().replace('.000', '') : date;
        const final = day < (slateDay || '9999');
        const poss = 99 + R.normal() * 3;
        const margin = strength[home] - strength[away] + 2.3 + R.normal() * 12;
        const total = 228 + R.normal() * 17;
        let hp = Math.round((total + margin) / 2);
        let ap = Math.round((total - margin) / 2);
        if (hp === ap) hp += 3;
        const hb = box(home, hp, poss);
        const ab = box(away, ap, poss);
        const comp = {
          id, date: realDate, neutralSite: false,
          venue: { fullName: `${home} Arena (synthetic)`, address: { city: 'Fixture City', state: 'XX' } },
          competitors: [
            { homeAway: 'home', score: final ? String(hp) : '0', team: { id: espnId[home], abbreviation: home, displayName: TEAMS.find((t) => t.abbr === home).name }, records: [{ type: 'total', summary: '0-0' }] },
            { homeAway: 'away', score: final ? String(ap) : '0', team: { id: espnId[away], abbreviation: away, displayName: TEAMS.find((t) => t.abbr === away).name }, records: [{ type: 'total', summary: '0-0' }] },
          ],
          broadcasts: [], geoBroadcasts: [],
          odds: [],
        };
        const ev = { id, date: realDate, season: { year, type: 2 }, status: { type: final ? { state: 'post', completed: true, name: 'STATUS_FINAL', shortDetail: 'Final' } : { state: 'pre', completed: false, name: 'STATUS_SCHEDULED', shortDetail: '7:00 PM ET' } }, competitions: [comp] };
        events.push(ev);
        const outSet = new Set();
        if (final && (year === 2026 || year === 2027)) {
          put(`${SITE}/summary?event=${id}`, {
            header: { id },
            boxscore: {
              teams: [{ team: { abbreviation: home }, statistics: teamStats(hb) }, { team: { abbreviation: away }, statistics: teamStats(ab) }],
              players: [
                { team: { abbreviation: home }, statistics: [{ labels: LABELS, athletes: players(hb, outSet) }] },
                { team: { abbreviation: away }, statistics: [{ labels: LABELS, athletes: players(ab, outSet) }] },
              ],
            },
          });
        }
        if (!final && day === slateDay) {
          const fair = 1 / (1 + Math.exp(-(strength[home] - strength[away] + 2.3) / 7));
          const toML = (p) => (p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
          const vig = 0.022;
          const book = (name, shift) => {
            const p = Math.min(0.95, Math.max(0.05, fair + shift));
            return { provider: { name }, details: `${p >= 0.5 ? home : away} -${Math.abs(Math.round((p - 0.5) * 30 * 2) / 2)}`, spread: Math.abs(Math.round((p - 0.5) * 30 * 2) / 2), overUnder: 228.5, homeTeamOdds: { moneyLine: toML(p + vig / 2) }, awayTeamOdds: { moneyLine: toML(1 - p + vig / 2) } };
          };
          comp.geoBroadcasts = [
            { type: { shortName: 'TV' }, market: { type: 'National' }, media: { shortName: i % 2 ? 'NBC' : 'Prime Video' } },
            { type: { shortName: 'TV' }, market: { type: 'Home' }, media: { shortName: 'FanDuel SN' } },
          ];
          comp.odds = [book('Fixture Book A', 0)];
          // The first slate game's summary is mid-game (3rd quarter) so Game Mode can be exercised.
          let header = { id, competitions: [comp] };
          let liveExtras = {};
          if (i === 0) {
            const lc = structuredClone(comp);
            lc.status = { displayClock: '5:32', period: 3, type: { state: 'in', completed: false, name: 'STATUS_IN_PROGRESS', shortDetail: '5:32 - 3rd' } };
            lc.competitors[0].score = '78'; lc.competitors[0].linescores = [{ value: 28 }, { value: 30 }, { value: 20 }];
            lc.competitors[1].score = '71'; lc.competitors[1].linescores = [{ value: 25 }, { value: 27 }, { value: 19 }];
            header = { id, competitions: [lc] };
            const hid = espnId[home]; const aid = espnId[away];
            const plays = [];
            let hsc = 65; let asc = 66;
            const seq = [[aid, 2], [hid, 0], [aid, 3], [hid, 3], [hid, 2], [aid, 0], [hid, 3], [hid, 2], [hid, 3]];
            seq.forEach(([tid, v], k) => {
              const isHome = tid === hid;
              if (isHome) hsc += v; else asc += v;
              const who = isHome ? `${home}1` : `${away}2`;
              plays.push({ id: String(9000 + k), period: { number: 3 }, clock: { displayValue: `${11 - k}:0${k % 6}` }, team: { id: tid }, shootingPlay: true, scoringPlay: v > 0, scoreValue: v, participants: [{ athlete: { id: who } }], homeScore: hsc, awayScore: asc,
                text: `${isHome ? `${home} Player 2` : `${away} Player 3`} ${v ? 'makes' : 'misses'} ${v === 3 ? '26-foot three point jumper' : '14-foot jumper'}` });
            });
            const hb2 = box(home, 78, 70); const ab2 = box(away, 71, 70);
            liveExtras = {
              plays,
              winprobability: plays.map((pl, k) => ({ playId: pl.id, homeWinPercentage: 0.55 + k * 0.012 })),
              boxscore: {
                teams: [{ team: { abbreviation: home }, statistics: teamStats(hb2) }, { team: { abbreviation: away }, statistics: teamStats(ab2) }],
                players: [
                  { team: { abbreviation: home }, statistics: [{ labels: LABELS, athletes: players(hb2) }] },
                  { team: { abbreviation: away }, statistics: [{ labels: LABELS, athletes: players(ab2) }] },
                ],
              },
            };
          }
          put(`${SITE}/summary?event=${id}`, {
            ...liveExtras,
            header,
            gameInfo: { venue: comp.venue },
            pickcenter: [book('Fixture Book A', 0), book('Fixture Book B', 0.015), book('Fixture Book C', -0.01)],
            predictor: { homeTeam: { gameProjection: String((fair * 100).toFixed(1)) }, awayTeam: { gameProjection: String(((1 - fair) * 100).toFixed(1)) } },
            injuries: [{ team: { abbreviation: away }, injuries: [{ athlete: { id: `${away}0`, displayName: `${away} Player 1` }, status: 'Out', details: { type: 'Ankle' } }] }],
          });
        }
      }
    }
    for (const [from, to] of monthChunks(year)) {
      const evs = events.filter((e) => { const d = e.date.slice(0, 10); return d >= from && d <= to; });
      put(`${SITE}/scoreboard?dates=${from.replaceAll('-', '')}-${to.replaceAll('-', '')}&limit=1000`, { events: evs });
    }
    return events;
  }
  season(2025);
  season(2026);
  // Current season: opened on `opener`, games before `today` final, today's slate scheduled.
  season(2027, { untilDay: today, slateDay: today, startDay: opener });
  put(`${SITE}/injuries`, { injuries: [] });
  for (const t of TEAMS) put(`${SITE}/news?limit=6&team=${t.abbr.toLowerCase()}`, { articles: [{ headline: `Synthetic headline about the ${t.name}`, links: { web: { href: 'https://example.com/fixture' } } }] });
  return outDir;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = generate(process.argv[2] || 'test/.fixture-feed', process.argv[3]);
  console.log(`synthetic fixture feed written to ${out}`);
}
