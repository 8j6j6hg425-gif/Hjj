// ESPN's public site API: schedule/scores, box scores, multi-book odds, the ESPN
// matchup predictor, injuries, broadcasts and news. Every parser is defensive —
// a field the feed doesn't carry comes back null and the UI shows "not available".
import { fetchJson } from './http.js';
import { normAbbr, BY_ABBR } from '../teams.js';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
export const SOURCE_NAME = 'ESPN public API';

export const urls = {
  scoreboard: (from, to = from) => `${SITE}/scoreboard?dates=${from}${to !== from ? `-${to}` : ''}&limit=1000`,
  summary: (id) => `${SITE}/summary?event=${id}`,
  injuries: () => `${SITE}/injuries`,
  news: (teamAbbr) => `${SITE}/news?limit=6&team=${encodeURIComponent(teamAbbr.toLowerCase())}`,
};

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.+-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export function americanOdds(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0 ? v : null;
  const s = String(v).trim().toUpperCase();
  if (s === 'EVEN' || s === 'EV') return 100;
  const n = num(s);
  return n && Math.abs(n) >= 100 ? n : null;
}

// "YYYY-MM-DD" of an instant in a zone. NBA slates are keyed by the US Eastern date.
export function dayKey(when, tz = 'America/New_York') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(when));
}
export const compact = (day) => day.replaceAll('-', '');

function statusOf(type = {}) {
  const name = String(type.name || '').toUpperCase();
  if (type.completed || type.state === 'post') {
    if (name.includes('POSTPONED')) return 'postponed';
    if (name.includes('CANCELED') || name.includes('CANCELLED')) return 'canceled';
    return 'final';
  }
  if (name.includes('POSTPONED')) return 'postponed';
  if (name.includes('CANCELED') || name.includes('CANCELLED')) return 'canceled';
  if (type.state === 'in') return 'live';
  return 'scheduled';
}

export function parseBroadcasts(comp = {}) {
  const out = [];
  const seen = new Set();
  const add = (name, market, kind) => {
    if (!name) return;
    const key = `${name}|${market}|${kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, market, kind });
  };
  for (const g of comp.geoBroadcasts || []) {
    const kindRaw = String(g.type?.shortName || g.type?.longName || 'TV').toLowerCase();
    const kind = kindRaw.includes('stream') ? 'streaming' : kindRaw.includes('radio') ? 'radio' : 'tv';
    const market = String(g.market?.type || g.market || 'national').toLowerCase();
    add(g.media?.shortName || g.media?.name, market, kind);
  }
  if (!out.length) {
    for (const b of comp.broadcasts || []) {
      const market = String(b.market || 'national').toLowerCase();
      for (const n of b.names || []) add(n, market, 'tv');
    }
  }
  return out.filter((b) => b.kind !== 'radio');
}

// One sportsbook line, normalised to the home team's perspective.
export function parseOddsEntry(o = {}, homeAbbr, awayAbbr) {
  const book = o.provider?.displayName || o.provider?.name || null;
  if (!book) return null;
  let homeML = americanOdds(o.moneyline?.home?.close?.odds ?? o.moneyline?.home?.current?.odds ?? o.homeTeamOdds?.moneyLine ?? o.homeTeamOdds?.current?.moneyLine?.american);
  let awayML = americanOdds(o.moneyline?.away?.close?.odds ?? o.moneyline?.away?.current?.odds ?? o.awayTeamOdds?.moneyLine ?? o.awayTeamOdds?.current?.moneyLine?.american);
  const openHomeML = americanOdds(o.moneyline?.home?.open?.odds ?? o.homeTeamOdds?.open?.moneyLine?.american);
  const openAwayML = americanOdds(o.moneyline?.away?.open?.odds ?? o.awayTeamOdds?.open?.moneyLine?.american);

  let spread = num(o.pointSpread?.home?.close?.line ?? o.pointSpread?.home?.current?.line);
  if (spread === null && o.spread !== undefined && o.spread !== null) {
    spread = num(o.spread);
    // ESPN's bare `spread` is unsigned in some payloads; the details string ("BOS -5.5") says who is favoured.
    const m = /^([A-Z]{2,4})\s*([+-]?\d+(\.\d+)?)/.exec(String(o.details || '').toUpperCase());
    if (m && spread !== null) {
      const fav = normAbbr(m[1]);
      const mag = Math.abs(spread);
      if (fav === homeAbbr) spread = -mag;
      else if (fav === awayAbbr) spread = mag;
    } else if (o.homeTeamOdds?.favorite === true && spread !== null) spread = -Math.abs(spread);
    else if (o.awayTeamOdds?.favorite === true && spread !== null) spread = Math.abs(spread);
  }
  if (/^\s*EVEN\b|PK|PICK/i.test(String(o.details || '')) && spread === null) spread = 0;
  const total = num(o.total?.over?.close?.line ?? o.total?.over?.current?.line ?? o.overUnder);
  if (homeML === null && awayML === null && spread === null && total === null) return null;
  return { book, homeML, awayML, openHomeML, openAwayML, spread, total, details: o.details || null };
}

function competitor(comp, side) {
  const c = (comp.competitors || []).find((x) => x.homeAway === side);
  if (!c) return null;
  const abbr = normAbbr(c.team?.abbreviation);
  if (!abbr) return null;
  const rec = (c.records || []).find((r) => (r.type || r.name) === 'total' || r.name === 'overall') || (c.records || [])[0];
  return {
    abbr,
    name: c.team?.displayName || BY_ABBR[abbr].name,
    espnId: c.team?.id || c.id || null,
    score: num(c.score),
    record: rec?.summary || null,
  };
}

export function parseEvent(ev) {
  const comp = ev.competitions?.[0];
  if (!comp) return null;
  const home = competitor(comp, 'home');
  const away = competitor(comp, 'away');
  if (!home || !away) return null; // All-Star / exhibition teams aren't NBA franchises
  const status = statusOf(ev.status?.type || comp.status?.type);
  const venue = comp.venue ? {
    name: comp.venue.fullName || comp.venue.name || null,
    city: comp.venue.address?.city || null,
    state: comp.venue.address?.state || comp.venue.address?.country || null,
  } : null;
  return {
    id: String(ev.id),
    date: ev.date || comp.date,
    day: dayKey(ev.date || comp.date),
    season: ev.season?.year ?? null,
    seasonType: ev.season?.type ?? comp.type?.id ?? null,
    status,
    statusDetail: ev.status?.type?.shortDetail || comp.status?.type?.shortDetail || null,
    neutral: !!comp.neutralSite,
    note: (comp.notes || []).map((n) => n.headline).filter(Boolean).join(' · ') || null,
    home, away, venue,
    broadcasts: parseBroadcasts(comp),
    odds: (comp.odds || []).map((o) => parseOddsEntry(o, home.abbr, away.abbr)).filter(Boolean),
  };
}

export async function scoreboard(fromDay, toDay = fromDay) {
  const data = await fetchJson(urls.scoreboard(compact(fromDay), compact(toDay)));
  return (data?.events || []).map(parseEvent).filter(Boolean);
}

// ── box scores ────────────────────────────────────────────────────────────────
const TEAM_STAT_KEYS = {
  'fieldGoalsMade-fieldGoalsAttempted': ['fgm', 'fga'],
  'threePointFieldGoalsMade-threePointFieldGoalsAttempted': ['fg3m', 'fg3a'],
  'freeThrowsMade-freeThrowsAttempted': ['ftm', 'fta'],
  offensiveRebounds: 'oreb', defensiveRebounds: 'dreb', totalRebounds: 'reb',
  turnovers: 'tov', totalTurnovers: 'tov', assists: 'ast', steals: 'stl', blocks: 'blk', fouls: 'pf',
};
const LABEL_KEYS = { FG: ['fgm', 'fga'], '3PT': ['fg3m', 'fg3a'], FT: ['ftm', 'fta'], OREB: 'oreb', DREB: 'dreb', REB: 'reb', AST: 'ast', STL: 'stl', BLK: 'blk', TO: 'tov', PF: 'pf', PTS: 'pts', MIN: 'min', '+/-': 'pm' };
const PLAYER_KEYS = { minutes: 'min', points: 'pts', rebounds: 'reb', offensiveRebounds: 'oreb', defensiveRebounds: 'dreb', assists: 'ast', steals: 'stl', blocks: 'blk', turnovers: 'tov', fouls: 'pf', plusMinus: 'pm', ...TEAM_STAT_KEYS };

function assign(target, key, raw) {
  if (!key) return;
  if (Array.isArray(key)) {
    const [a, b] = String(raw ?? '').split('-').map(num);
    if (a !== null && a !== undefined) target[key[0]] = a;
    if (b !== null && b !== undefined) target[key[1]] = b;
  } else {
    const v = key === 'min' ? num(String(raw ?? '').split(':')[0]) : num(raw);
    if (v !== null) target[key] = v;
  }
}

export function parseBox(summary, game) {
  const box = summary?.boxscore;
  if (!box) return null;
  const teams = {};
  for (const t of box.teams || []) {
    const abbr = normAbbr(t.team?.abbreviation);
    if (!abbr) continue;
    const s = {};
    for (const st of t.statistics || []) assign(s, TEAM_STAT_KEYS[st.name] || LABEL_KEYS[st.label], st.displayValue);
    teams[abbr] = s;
  }
  if (game) {
    if (teams[game.home.abbr] && game.home.score !== null) teams[game.home.abbr].pts = game.home.score;
    if (teams[game.away.abbr] && game.away.score !== null) teams[game.away.abbr].pts = game.away.score;
  }
  const players = [];
  for (const group of box.players || []) {
    const team = normAbbr(group.team?.abbreviation);
    if (!team) continue;
    for (const block of group.statistics || []) {
      const keys = block.keys || [];
      const labels = block.labels || [];
      for (const a of block.athletes || []) {
        if (a.didNotPlay || !a.stats?.length) continue;
        const p = { id: String(a.athlete?.id || ''), name: a.athlete?.displayName || a.athlete?.shortName || 'Unknown', team };
        a.stats.forEach((raw, i) => assign(p, PLAYER_KEYS[keys[i]] || LABEL_KEYS[labels[i]], raw));
        if (p.min > 0) players.push(p);
      }
    }
  }
  if (Object.keys(teams).length !== 2) return null;
  return { id: game?.id || String(summary?.header?.id || ''), teams, players };
}

// ── per-game extras: multi-book odds, ESPN predictor, injuries ───────────────
const STATUS_P = { out: 1, 'out for season': 1, suspended: 1, doubtful: 0.75, questionable: 0.5, 'game time decision': 0.5, 'day-to-day': 0.35, probable: 0.15 };
export function absenceProbability(status) {
  const s = String(status || '').toLowerCase().trim();
  if (STATUS_P[s] !== undefined) return STATUS_P[s];
  for (const [k, v] of Object.entries(STATUS_P)) if (s.includes(k)) return v;
  return 0.25;
}

function parseInjuryList(list, team) {
  return (list || []).map((i) => ({
    team,
    playerId: i.athlete?.id ? String(i.athlete.id) : null,
    player: i.athlete?.displayName || i.athlete?.fullName || null,
    status: i.status || i.type?.description || i.details?.fantasyStatus?.description || 'Unknown',
    detail: [i.details?.type, i.details?.detail, i.details?.side].filter(Boolean).join(' ') || i.shortComment || null,
    returnDate: i.details?.returnDate || null,
    updated: i.date || null,
  })).filter((i) => i.player);
}

export function parseSummaryExtras(summary, game) {
  const books = (summary?.pickcenter || []).map((o) => parseOddsEntry(o, game.home.abbr, game.away.abbr)).filter(Boolean);
  const pred = summary?.predictor;
  let predictor = null;
  const hp = num(pred?.homeTeam?.gameProjection ?? pred?.homeTeam?.teamChanceWin);
  const ap = num(pred?.awayTeam?.gameProjection ?? pred?.awayTeam?.teamChanceWin);
  if (hp !== null || ap !== null) {
    const home = hp !== null ? hp / 100 : 1 - ap / 100;
    predictor = { source: 'ESPN Matchup Predictor (BPI)', home: Math.min(1, Math.max(0, home)) };
  }
  const injuries = [];
  for (const t of summary?.injuries || []) {
    const abbr = normAbbr(t.team?.abbreviation);
    if (abbr) injuries.push(...parseInjuryList(t.injuries, abbr));
  }
  const comp = summary?.header?.competitions?.[0];
  return {
    books,
    predictor,
    injuries,
    broadcasts: comp ? parseBroadcasts(comp) : [],
    venue: summary?.gameInfo?.venue ? {
      name: summary.gameInfo.venue.fullName || null,
      city: summary.gameInfo.venue.address?.city || null,
      state: summary.gameInfo.venue.address?.state || null,
    } : null,
  };
}

export async function summary(id) {
  return fetchJson(urls.summary(id));
}

export async function leagueInjuries() {
  const data = await fetchJson(urls.injuries());
  const out = [];
  for (const t of data?.injuries || []) {
    const abbr = normAbbr(t.abbreviation || t.team?.abbreviation) ||
      Object.values(BY_ABBR).find((x) => x.name === t.displayName)?.abbr;
    if (abbr) out.push(...parseInjuryList(t.injuries, abbr));
  }
  return out;
}

export async function teamNews(abbr) {
  const data = await fetchJson(urls.news(abbr));
  return (data?.articles || []).slice(0, 6).map((a) => ({
    title: a.headline || a.title,
    url: a.links?.web?.href || null,
    published: a.published || null,
    source: 'ESPN',
  })).filter((a) => a.title);
}
