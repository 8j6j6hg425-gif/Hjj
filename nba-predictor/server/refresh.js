// The refresh pipeline.
//   refreshAll()     morning: schedule + results → Elo → efficiency → slate predictions (locked) → state
//   refreshFinals()  evenings: pull today's/yesterday's scores; grade; update Elo/ratings
//   refreshMarket()  intraday: new odds + injury snapshot (published picks stay locked)
import * as espn from './sources/espn.js';
import { pool } from './sources/http.js';
import * as store from './store.js';
import { TEAMS } from './teams.js';
import { runElo, seasonStartRatings, ELO } from './model/elo.js';
import { gameLogs, ratings, priorsFrom, priorsFromScores } from './model/efficiency.js';
import { scheduleContext, playerImpacts, injuryDowngrade, ADJ } from './model/adjust.js';
import { predictGame, RARE } from './model/predict.js';
import { grade, summarize, calibratedSd } from './model/calibration.js';
import { MC } from './model/montecarlo.js';
import { consensus, EDGE_FLAG } from './model/market.js';
import { watchBox } from './enrich/broadcast.js';
import { gatherInsights, INSIGHTS_MODEL } from './enrich/insights.js';

export const TZ = 'America/Phoenix';
const ABBRS = TEAMS.map((t) => t.abbr);

// The app's "today" flips at 06:00 in Phoenix (the morning publish); until then the
// previous night's slate, with its results, stays on screen.
export const PUBLISH_HOUR = 6;
export const clockNow = () => (process.env.NBA_NOW ? new Date(process.env.NBA_NOW) : new Date());
export const todayKey = (now = clockNow()) => espn.dayKey(new Date(now.getTime() - PUBLISH_HOUR * 3600e3), TZ);
export const seasonOf = (day) => (+day.slice(5, 7) >= 8 ? +day.slice(0, 4) + 1 : +day.slice(0, 4));

export function monthChunks(season) {
  const out = [];
  for (let i = 0; i < 9; i++) {
    const y = season - 1 + Math.floor((9 + i) / 12);
    const m = ((9 + i) % 12) + 1; // Oct … Jun
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    out.push([`${y}-${mm}-01`, `${y}-${mm}-${last}`]);
  }
  return out;
}

const keepGame = (g) => g.seasonType === null || g.seasonType === 2 || g.seasonType === 3 || g.seasonType === '2' || g.seasonType === '3';

/** Full season schedule/results; past seasons are fetched once and cached. */
export async function loadSeason(season, { force = false, log = console } = {}) {
  const cached = store.read(`games/${season}.json`);
  if (cached && cached.complete && !force) return cached.games;
  const chunks = monthChunks(season);
  const results = await pool(chunks, 3, ([from, to]) => espn.scoreboard(from, to));
  const failed = results.filter((r) => r?.error);
  if (failed.length === results.length) {
    if (cached) { log.warn?.(`[refresh] season ${season} fetch failed, using cache: ${failed[0].error.message}`); return cached.games; }
    throw failed[0].error;
  }
  const byId = new Map((cached?.games || []).map((g) => [g.id, g]));
  for (const r of results) if (Array.isArray(r)) for (const g of r) if (keepGame(g)) byId.set(g.id, g);
  const games = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date));
  const complete = !failed.length && games.length > 0 && games.every((g) => g.status === 'final' || g.status === 'canceled' || g.status === 'postponed') && season < seasonOf(todayKey());
  store.write(`games/${season}.json`, { season, fetchedAt: new Date().toISOString(), complete, games });
  return games;
}

/** Box scores for finals that don't have one yet (failed fetches retried after a day). */
export async function loadBoxes(season, games, { log = console, limit = Infinity } = {}) {
  const rel = `boxes/${season}.json`;
  const boxes = store.read(rel, {});
  const now = Date.now();
  const todo = games.filter((g) => g.status === 'final' && (!boxes[g.id] || (boxes[g.id].error && now - boxes[g.id].at > 864e5))).slice(0, limit);
  if (todo.length) {
    let done = 0;
    await pool(todo, 6, async (g) => {
      try {
        const s = await espn.summary(g.id);
        boxes[g.id] = espn.parseBox(s, g) || { error: 'no box score in feed', at: now };
      } catch (e) {
        boxes[g.id] = { error: e.message, at: now };
      }
      if (++done % 100 === 0) { store.write(rel, boxes); log.info?.(`[refresh] box scores ${season}: ${done}/${todo.length}`); }
    });
    store.write(rel, boxes);
  }
  return Object.fromEntries(Object.entries(boxes).filter(([, b]) => !b.error));
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

// Walk-forward backtest of last season: each game predicted only from data before it.
// No injuries or odds (not archived), so it measures the Elo + efficiency + schedule core.
function backtest(season, allGames, boxes, prevPriors) {
  const cached = store.read(`backtest/${season}.json`);
  if (cached?.version === 2) return cached;
  const games = allGames.filter((g) => g.season === season && g.status === 'final');
  if (games.length < 200) return null;
  const { preGame } = runElo(allGames);
  const logs = gameLogs(games, boxes);
  const byDay = {};
  for (const g of games) (byDay[g.day] ??= []).push(g);
  const graded = [];
  for (const day of Object.keys(byDay).sort()) {
    const R = ratings(logs, { season, beforeDay: day, priors: prevPriors, teams: ABBRS });
    for (const g of byDay[day]) {
      const pre = preGame[g.id];
      if (!pre) continue;
      const ctx = { home: scheduleContext(allGames, g, g.home.abbr), away: scheduleContext(allGames, g, g.away.abbr) };
      const p = predictGame({
        game: g, elo: { [g.home.abbr]: pre.home, [g.away.abbr]: pre.away }, eff: R, ctx,
        injuries: { home: { pts: 0 }, away: { pts: 0 } },
        earlyUncertainty: 3 * ((R.teams[g.home.abbr].priorWeight + R.teams[g.away.abbr].priorWeight) / 2),
      });
      graded.push({
        gameId: g.id, day: g.day, winner: p.winner, pWin: p.pWin, spread: p.components.spread,
        correct: (p.winner === g.home.abbr) === (g.home.score > g.away.score), actualMargin: g.home.score - g.away.score,
      });
    }
  }
  const s = summarize(graded);
  const out = { version: 2, season, computedAt: new Date().toISOString(), ...s, graded: undefined };
  store.write(`backtest/${season}.json`, out);
  return out;
}

function teamTables(games, season, eloRatings, eloHist, R, injuries) {
  const cur = games.filter((g) => g.season === season && g.status === 'final').sort((a, b) => a.date.localeCompare(b.date));
  const rank = Object.entries(eloRatings).sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return TEAMS.map((t) => {
    const mine = cur.filter((g) => g.home.abbr === t.abbr || g.away.abbr === t.abbr);
    const results = mine.map((g) => {
      const home = g.home.abbr === t.abbr;
      const us = home ? g.home.score : g.away.score;
      const them = home ? g.away.score : g.home.score;
      return { day: g.day, opp: home ? g.away.abbr : g.home.abbr, home, result: us > them ? 'W' : 'L', score: `${us}-${them}` };
    });
    const w = results.filter((r) => r.result === 'W').length;
    let streak = '';
    if (results.length) {
      const last = results.at(-1).result;
      let n = 0;
      for (let i = results.length - 1; i >= 0 && results[i].result === last; i--) n++;
      streak = `${last}${n}`;
    }
    const r = R.teams[t.abbr];
    return {
      abbr: t.abbr, name: t.name, conf: t.conf,
      elo: Math.round(eloRatings[t.abbr] ?? ELO.base), eloRank: rank.indexOf(t.abbr) + 1,
      record: results.length ? `${w}-${results.length - w}` : '0-0', streak,
      last10: results.slice(-10),
      ratings: r ? { o: r.o, d: r.d, net: r.net, pace: r.pace, gp: r.gp, priorWeight: r.priorWeight, ff: r.ff, dff: r.dff } : null,
      injuries: injuries.filter((i) => i.team === t.abbr),
      // Last ~season of games (spans the off-season regression early in a new season).
      eloHistory: (eloHist[t.abbr] || []).slice(-100).map((h) => ({ day: h.day, elo: h.elo, season: h.season })),
    };
  });
}

function pickOfDay(slate) {
  const open = slate.filter((s) => s.publishedAt && !s.prediction.retro);
  if (!open.length) return null;
  const top = [...open].sort((a, b) => b.prediction.pWin - a.prediction.pWin)[0];
  const p = top.prediction;
  const side = p.winnerSide;
  const team = side === 'home' ? top.home : top.away;
  const opp = side === 'home' ? top.away : top.home;
  const m = p.market;
  const marketP = m && m.noVigHome !== null ? (side === 'home' ? m.noVigHome : 1 - m.noVigHome) : null;
  const why = [];
  const c = p.components;
  const eloGap = side === 'home' ? c.eloHome - c.eloAway : c.eloAway - c.eloHome;
  if (eloGap > 0) why.push(`${team.abbr} carries a ${Math.round(eloGap)}-point Elo edge.`);
  const effEdge = side === 'home' ? c.effSpread : -c.effSpread;
  if (effEdge > 0) why.push(`The efficiency model projects ${team.abbr} by ${effEdge.toFixed(1)} on pace and ratings alone.`);
  const adj = side === 'home' ? c.adjHome - c.adjAway : c.adjAway - c.adjHome;
  if (adj > 0.2) why.push(`Rest, travel and injuries add ${adj.toFixed(1)} points in ${team.abbr}'s favour.`);
  else if (adj < -0.2) why.push(`Situational factors cut against ${team.abbr} (${adj.toFixed(1)} pts) and it still rates as the strongest play.`);
  if (marketP !== null) {
    const e = p.pWin - marketP;
    why.push(e >= EDGE_FLAG
      ? `The model is ${(e * 100).toFixed(1)} points higher than the no-vig market (${(marketP * 100).toFixed(1)}%): a flagged gap.`
      : e <= -EDGE_FLAG
        ? `Caution: the market is ${(-e * 100).toFixed(1)} points more bullish than the model. This is the most likely winner, but the price holds no value by the model's numbers.`
        : `Model and market agree within ${Math.abs(e * 100).toFixed(1)} points, so this is a high-probability side rather than a value play.`);
  }
  return {
    gameId: top.id, team: team.abbr, teamName: team.name, opponent: opp.abbr, side,
    trueProbability: p.pWin, rare: p.rare,
    marketProbability: marketP,
    bestPrice: p.bestPrice,
    breakEven: p.bestPrice ? (p.bestPrice.ml < 0 ? -p.bestPrice.ml / (-p.bestPrice.ml + 100) : 100 / (p.bestPrice.ml + 100)) : null,
    why,
  };
}

function oddsSnapshot(gameId, books, at) {
  if (!books.length) return store.read(`odds/${gameId}.json`, []);
  const snaps = store.read(`odds/${gameId}.json`, []);
  const last = snaps.at(-1);
  const sig = JSON.stringify(books.map((b) => [b.book, b.homeML, b.awayML, b.spread, b.total]));
  if (!last || last.sig !== sig) snaps.push({ at, sig, books });
  store.write(`odds/${gameId}.json`, snaps);
  return snaps;
}

async function gameExtras(g, log) {
  try {
    return espn.parseSummaryExtras(await espn.summary(g.id), g);
  } catch (e) {
    log.warn?.(`[refresh] summary ${g.id} failed: ${e.message}`);
    return { books: [], predictor: null, injuries: [], broadcasts: [], venue: null };
  }
}

/** Everything the model needs, rebuilt from the cached feeds. */
async function buildContext({ day, log, forceCurrent = true }) {
  const season = seasonOf(day);
  const [g2, g1] = await Promise.all([
    loadSeason(season - 2, { log }).catch((e) => { log.warn?.(`[refresh] season ${season - 2}: ${e.message}`); return []; }),
    loadSeason(season - 1, { log }).catch((e) => { log.warn?.(`[refresh] season ${season - 1}: ${e.message}`); return []; }),
  ]);
  const g0 = await loadSeason(season, { force: forceCurrent, log });
  const games = [...g2, ...g1, ...g0];
  const boxesPrev = await loadBoxes(season - 1, g1, { log });
  const boxesCur = await loadBoxes(season, g0, { log });
  const boxes = { ...boxesPrev, ...boxesCur };

  // Efficiency priors: last season's box-score ratings, else last season's point differential.
  const logsPrev = gameLogs(g1, boxesPrev);
  const prevR = logsPrev.length > 400 ? ratings(logsPrev, { season: season - 1, teams: ABBRS }) : null;
  const priors = prevR ? priorsFrom(prevR) : priorsFromScores(g1, season - 1);
  const prevPriors = priorsFromScores(g2, season - 2);

  const eloRun = runElo(games);
  const elo = seasonStartRatings(eloRun.ratings, eloRun.lastSeason, season);
  const R = ratings(gameLogs(g0, boxesCur), { season, beforeDay: day, priors, teams: ABBRS });
  const impacts = playerImpacts(games, boxes, season);
  const bt = boxesPrev && g1.length ? backtest(season - 1, games, boxesPrev, prevPriors) : null;
  return { season, games, g0, boxes, elo, eloRun, R, impacts, backtest: bt, priorsSource: prevR ? 'box scores' : Object.keys(priors).length ? 'point differential' : 'none' };
}

function gradeLive(season, gamesById) {
  const preds = [];
  for (const f of store.list('predictions')) {
    const snap = store.read(`predictions/${f}`);
    if (snap?.season !== season) continue;
    for (const p of snap.games || []) preds.push({ gameId: p.id, day: snap.day, winner: p.prediction.winner, pWin: p.prediction.pWin, spread: p.prediction.components.spread });
  }
  return grade(preds, gamesById);
}

export async function refreshAll({ now = clockNow(), republish = false, log = console } = {}) {
  const started = Date.now();
  const day = todayKey(now);
  const at = now.toISOString();
  const C = await buildContext({ day, log });
  const gamesById = Object.fromEntries(C.games.map((g) => [g.id, g]));
  const live = gradeLive(C.season, gamesById);
  const pooled = {
    residualN: (live.residualN || 0) + (C.backtest?.residualN || 0),
    residualSd: Math.sqrt(((live.residualN || 0) * (live.residualSd || 0) ** 2 + (C.backtest?.residualN || 0) * (C.backtest?.residualSd || 0) ** 2) / Math.max(1, (live.residualN || 0) + (C.backtest?.residualN || 0))),
  };
  const marginSd = calibratedSd(pooled);

  const slateGames = C.g0.filter((g) => g.day === day && g.status !== 'canceled');
  const extras = {};
  await pool(slateGames, 4, async (g) => { extras[g.id] = await gameExtras(g, log); });
  let leagueInj = [];
  if (slateGames.some((g) => !extras[g.id].injuries.length)) {
    try { leagueInj = await espn.leagueInjuries(); } catch (e) { log.warn?.(`[refresh] injuries: ${e.message}`); }
  }

  // Research (consensus, pulse, cited late injury news) runs before the model so
  // cited injury news can feed the injury downgrade. Cached for the day.
  let insights = store.read(`insights/${day}.json`);
  const slateIds = slateGames.map((g) => g.id).join();
  if (!insights || insights.gameIds?.join() !== slateIds || republish) {
    insights = await gatherInsights(slateGames, day, log);
    insights.gameIds = slateGames.map((g) => g.id);
    insights.at = at;
    if (slateGames.length) store.write(`insights/${day}.json`, insights);
  }

  const prevSnap = store.read(`predictions/${day}.json`);
  const locked = Object.fromEntries((prevSnap?.games || []).map((p) => [p.id, p]));
  const slate = [];
  for (const g of slateGames) {
    const ex = extras[g.id];
    const feedInj = ex.injuries.length ? ex.injuries : leagueInj.filter((i) => i.team === g.home.abbr || i.team === g.away.abbr);
    // Cited news adds players the feed doesn't list yet; the feed wins on conflicts.
    const listed = new Set(feedInj.map((i) => String(i.player).toLowerCase()));
    const news = (insights?.byGame?.[g.id]?.injuryNews || []).filter((n) => !listed.has(n.player.toLowerCase()));
    const inj = [...feedInj, ...news];
    const books = ex.books.length ? ex.books : g.odds;
    const snaps = oddsSnapshot(g.id, books, at);
    let prediction;
    let publishedAt;
    let injuriesAtPublish;
    if (locked[g.id] && !republish) {
      ({ prediction, publishedAt, injuriesAtPublish } = locked[g.id]);
    } else {
      const ctx = { home: scheduleContext(C.games, g, g.home.abbr), away: scheduleContext(C.games, g, g.away.abbr) };
      const injuries = {
        home: injuryDowngrade(g.home.abbr, inj, C.impacts, C.games, C.boxes, C.season, g.date),
        away: injuryDowngrade(g.away.abbr, inj, C.impacts, C.games, C.boxes, C.season, g.date),
      };
      const pw = (C.R.teams[g.home.abbr].priorWeight + C.R.teams[g.away.abbr].priorWeight) / 2;
      prediction = predictGame({ game: g, elo: C.elo, eff: C.R, ctx, injuries, books, marginSd, earlyUncertainty: 3 * pw });
      prediction.context = ctx;
      prediction.injuries = { home: injuries.home, away: injuries.away };
      injuriesAtPublish = inj;
      // Only a game that hasn't tipped can be published (and later graded).
      if (g.status === 'scheduled' && g.date > at) publishedAt = at;
      else prediction.retro = true;
    }
    // Latest market vs the locked model probability.
    const latest = books.length ? consensus(books) : null;
    if (latest && latest.noVigHome !== null) latest.edgeHome = prediction.pHome - latest.noVigHome;
    const changedInjuries = inj.filter((i) => !(injuriesAtPublish || []).some((j) => j.player === i.player && j.status === i.status));
    slate.push({
      id: g.id, day: g.day, date: g.date, status: g.status, statusDetail: g.statusDetail, neutral: g.neutral, note: g.note,
      home: g.home, away: g.away,
      venue: ex.venue || g.venue,
      watch: watchBox(ex.broadcasts.length ? ex.broadcasts : g.broadcasts, g),
      prediction, publishedAt,
      latestMarket: latest, oddsSnapshots: snaps.map((s) => ({ at: s.at, books: s.books })),
      injuries: inj, injuryChangesSincePublish: publishedAt === at ? [] : changedInjuries,
      espnPredictor: ex.predictor,
    });
  }

  // Lock today's predictions and Pick of the Day (first publish wins unless --republish).
  const pick = (!republish && prevSnap?.pick) || pickOfDay(slate);
  const toLock = slate.filter((s) => s.publishedAt).map((s) => ({ id: s.id, prediction: s.prediction, publishedAt: s.publishedAt, injuriesAtPublish: s.publishedAt === at ? s.injuries : locked[s.id]?.injuriesAtPublish || [] }));
  if (toLock.length) store.write(`predictions/${day}.json`, { day, season: C.season, publishedAt: prevSnap?.publishedAt || at, pick, games: toLock });

  // Consensus + pulse (sources cited; pulse never touches the math).
  for (const s of slate) {
    const got = insights?.byGame?.[s.id] || { consensus: [], pulse: null };
    const sources = [
      { source: 'This model (Game Theory Bot)', pick: s.prediction.winner, winProbability: s.prediction.pWin, url: null, kind: 'model' },
      ...(s.espnPredictor ? [{ source: s.espnPredictor.source, pick: s.espnPredictor.home >= 0.5 ? s.home.abbr : s.away.abbr, winProbability: Math.max(s.espnPredictor.home, 1 - s.espnPredictor.home), url: `https://www.espn.com/nba/game/_/gameId/${s.id}`, kind: 'model' }] : []),
      ...(s.prediction.market?.noVigHome != null ? [{ source: `Betting market (no-vig, ${s.prediction.market.bookCount} book${s.prediction.market.bookCount > 1 ? 's' : ''})`, pick: s.prediction.market.noVigHome >= 0.5 ? s.home.abbr : s.away.abbr, winProbability: Math.max(s.prediction.market.noVigHome, 1 - s.prediction.market.noVigHome), url: null, kind: 'market' }] : []),
      ...got.consensus.map((c) => ({ ...c, kind: 'published' })),
    ];
    const homeVotes = sources.filter((x) => x.pick === s.home.abbr).length;
    const probs = sources.filter((x) => x.winProbability !== null).map((x) => (x.pick === s.home.abbr ? x.winProbability : 1 - x.winProbability));
    s.consensus = {
      sources,
      summary: sources.length > 1
        ? `${Math.max(homeVotes, sources.length - homeVotes)} of ${sources.length} sources pick ${homeVotes >= sources.length - homeVotes ? s.home.abbr : s.away.abbr}${probs.length > 1 ? `; median ${s.home.abbr} win probability ${(median(probs) * 100).toFixed(0)}%` : ''}.`
        : 'Only this model\'s pick is available. No other published picks were found at refresh.',
    };
    s.pulse = got.pulse;
  }

  const injuriesAll = leagueInj.length ? leagueInj : slate.flatMap((s) => s.injuries);
  const teams = teamTables(C.games, C.season, C.elo, C.eloRun.history, C.R, injuriesAll);
  const seasonGames = C.g0.map((g) => ({
    id: g.id, day: g.day, date: g.date, status: g.status, home: g.home, away: g.away, note: g.note,
  }));
  const liveGraded = Object.fromEntries(live.graded.map((x) => [x.gameId, x]));

  const state = {
    version: 1,
    generatedAt: at,
    day,
    timezone: TZ,
    season: C.season,
    source: espn.SOURCE_NAME,
    fixture: process.env.NBA_FIXTURE_DIR ? true : undefined,
    slate,
    pick,
    teams,
    league: { lg: C.R.lg, lgPace: C.R.lgPace, sampleGames: C.R.sampleGames, priorsSource: C.priorsSource },
    record: { ...live, graded: undefined },
    backtest: C.backtest ? { ...C.backtest } : null,
    seasonGames: seasonGames.map((g) => ({ ...g, pick: liveGraded[g.id] ? { winner: liveGraded[g.id].winner, pWin: liveGraded[g.id].pWin, correct: liveGraded[g.id].correct } : null })),
    lockedPicks: Object.fromEntries(store.list('predictions').flatMap((f) => (store.read(`predictions/${f}`)?.games || []).map((p) => [p.id, { winner: p.prediction.winner, pWin: p.prediction.pWin }]))),
    params: { marginSd, mcRuns: MC.n, hcaPts: ADJ.hcaPts, eloHca: ELO.hca, eloK: ELO.k, rare: RARE, edgeFlag: EDGE_FLAG, insightsEngine: insights?.engine || 'none', insightsModel: insights?.engine === 'claude-web-search' ? INSIGHTS_MODEL : null },
    tookMs: Date.now() - started,
  };
  store.write('state.json', state);
  store.write('meta.json', { lastFull: at, lastError: null });
  log.info?.(`[refresh] ${day}: ${slate.length} games, pick ${pick ? `${pick.team} ${(pick.trueProbability * 100).toFixed(1)}%` : 'none'}, ${state.tookMs} ms`);
  return state;
}

/** Light refresh used in the evening loop: new finals → regrade and rebuild (picks stay locked). */
export const refreshFinals = (opts) => refreshAll({ ...opts, republish: false });
