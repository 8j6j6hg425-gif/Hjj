// Live game data for Game Mode: score, clock, linescore, recent plays, scoring runs,
// shooting streaks, leaders, and a live win probability. Pulled from the ESPN game
// summary at most every 15 s per game. The live probability is this model's pregame
// spread scaled by time remaining (formula below), shown next to ESPN's own when the
// feed carries it.
import * as espn from './sources/espn.js';
import * as store from './store.js';
import { normAbbr } from './teams.js';
import { MC } from './model/montecarlo.js';

const TTL_MS = 15000;
const cache = new Map();

// Standard normal CDF (Abramowitz–Stegun 7.1.26).
export function phi(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

const clockMinutes = (s) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(String(s || '').trim());
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  const sec = Number(s);
  return Number.isFinite(sec) ? sec / 60 : null;
};

export function minutesRemaining(period, displayClock) {
  const c = clockMinutes(displayClock);
  if (!period || c === null) return null;
  return period <= 4 ? (4 - period) * 12 + c : c;
}

/**
 *  P(home wins) = Φ( (lead + spread · f) / (σ · √f) ),  f = minutes remaining / 48
 *  At f = 0 the lead decides it. σ is the same calibrated σ the pregame simulation used.
 */
export function liveWinProb(lead, pregameSpread, minsLeft, sd = MC.marginSd) {
  if (minsLeft === null) return null;
  const f = Math.max(0, minsLeft) / 48;
  if (f <= 1e-4) return lead > 0 ? 1 : lead < 0 ? 0 : 0.5;
  return phi((lead + pregameSpread * f) / (sd * Math.sqrt(f)));
}

function parseLive(summary, locked, sd) {
  const comp = summary?.header?.competitions?.[0];
  if (!comp) return null;
  const side = (s) => (comp.competitors || []).find((c) => c.homeAway === s);
  const H = side('home');
  const A = side('away');
  const home = normAbbr(H?.team?.abbreviation);
  const away = normAbbr(A?.team?.abbreviation);
  if (!home || !away) return null;
  const teamById = { [H.team.id]: home, [A.team.id]: away };
  const st = comp.status || summary.header?.status || {};
  const state = st.type?.state === 'in' ? 'live' : st.type?.completed ? 'final' : 'scheduled';
  const period = st.period ?? null;
  const hs = Number(H.score ?? 0);
  const as = Number(A.score ?? 0);
  const minsLeft = state === 'live' ? minutesRemaining(period, st.displayClock) : state === 'final' ? 0 : 48;
  const lines = (c) => (c.linescores || []).map((l) => Number(l.value ?? l.displayValue ?? 0));

  // Names for athlete ids, from the box score.
  const names = {};
  for (const g of summary.boxscore?.players || []) for (const s of g.statistics || []) for (const a of s.athletes || []) if (a.athlete?.id) names[a.athlete.id] = a.athlete.shortName || a.athlete.displayName;

  const plays = (summary.plays || []).map((p) => ({
    id: String(p.id ?? p.sequenceNumber ?? ''),
    text: p.text || '',
    period: p.period?.number ?? null,
    clock: p.clock?.displayValue ?? null,
    team: teamById[p.team?.id] || null,
    scoring: !!p.scoringPlay,
    value: Number(p.scoreValue || 0),
    shooting: !!p.shootingPlay,
    athlete: p.participants?.[0]?.athlete?.id ? String(p.participants[0].athlete.id) : null,
    homeScore: p.homeScore ?? null,
    awayScore: p.awayScore ?? null,
  }));

  // Current scoring run: points by one team since the other last scored.
  let run = null;
  for (let i = plays.length - 1; i >= 0; i--) {
    const p = plays[i];
    if (!p.scoring || !p.team || !p.value) continue;
    if (!run) run = { team: p.team, pts: 0, opp: 0 };
    if (p.team !== run.team) break;
    run.pts += p.value;
  }
  if (run && run.pts < 6) run = null;

  // Shooting streaks: consecutive made field goals / threes per player (free throws ignored).
  const streak = {};
  for (const p of plays) {
    if (!p.shooting || !p.athlete || /free throw/i.test(p.text)) continue;
    const s = (streak[p.athlete] ??= { made: 0, threes: 0, team: p.team });
    if (p.scoring) { s.made++; if (p.value === 3) s.threes++; } else { s.made = 0; s.threes = 0; }
  }
  const hot = Object.entries(streak)
    .filter(([, s]) => s.made >= 3)
    .map(([id, s]) => ({ player: names[id] || 'Player', team: s.team, made: s.made, threes: s.threes }))
    .sort((a, b) => b.made - a.made)
    .slice(0, 3);

  const box = espn.parseBox(summary, { id: String(summary.header?.id || ''), home: { abbr: home, score: hs }, away: { abbr: away, score: as } });
  const leaders = box ? ['pts', 'reb', 'ast'].map((k) => {
    const top = [...box.players].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0];
    return top ? { stat: k.toUpperCase(), player: top.name, team: top.team, value: top[k] || 0 } : null;
  }).filter(Boolean) : [];
  const teamStats = box ? Object.fromEntries(Object.entries(box.teams).map(([t, s]) => [t, {
    fg: s.fga ? `${s.fgm}-${s.fga}` : null, fgPct: s.fga ? s.fgm / s.fga : null,
    three: s.fg3a ? `${s.fg3m}-${s.fg3a}` : null, threePct: s.fg3a ? s.fg3m / s.fg3a : null,
    reb: s.reb ?? ((s.oreb ?? 0) + (s.dreb ?? 0) || null), tov: s.tov ?? null,
  }])) : {};

  const spread = locked?.prediction?.components?.spread ?? 0;
  const modelNow = state === 'scheduled' ? locked?.prediction?.pHome ?? null : liveWinProb(hs - as, spread, minsLeft, sd);
  // Model win-probability path over the game, sampled at scoring plays.
  const path = [];
  for (const p of plays) {
    if (!p.scoring || p.homeScore === null || p.period === null) continue;
    const m = minutesRemaining(p.period, p.clock);
    if (m === null) continue;
    path.push({ t: p.period <= 4 ? 48 - m : 48 + (p.period - 4) * 5 - m, p: liveWinProb(Number(p.homeScore) - Number(p.awayScore), spread, m, sd) });
  }
  const espnWp = (summary.winprobability || []).map((w) => Number(w.homeWinPercentage)).filter((x) => Number.isFinite(x));

  return {
    id: String(summary.header?.id || ''),
    state, period, clock: st.displayClock || null, detail: st.type?.shortDetail || st.type?.detail || null,
    home: { abbr: home, score: hs, lines: lines(H) },
    away: { abbr: away, score: as, lines: lines(A) },
    winProb: { model: modelNow, espn: espnWp.length ? espnWp.at(-1) : null, path, espnPath: espnWp.filter((_, i) => i % Math.max(1, Math.floor(espnWp.length / 120)) === 0) },
    pregame: locked ? { winner: locked.prediction.winner, pWin: locked.prediction.pWin, spread } : null,
    run, hot, leaders, teamStats,
    recent: plays.slice(-12).reverse().map(({ text, period, clock, team, scoring, value }) => ({ text, period, clock, team, scoring, value })),
    fetchedAt: new Date().toISOString(),
  };
}

export async function liveGame(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const state = store.read('state.json');
  const g = state?.slate?.find((x) => x.id === id);
  const locked = g?.publishedAt ? g : null;
  const data = parseLive(await espn.summary(id), locked, state?.params?.marginSd);
  cache.set(id, { at: Date.now(), data });
  return data;
}

export { parseLive };
