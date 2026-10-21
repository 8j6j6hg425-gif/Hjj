// Efficiency model: possessions, offensive/defensive rating per 100 possessions, pace
// and the Four Factors, opponent-adjusted and blended with a prior (last season,
// regressed one third toward league average) — a Bayesian shrinkage that matters most
// early in the season when a team has played only a handful of games.
export const EFF = Object.freeze({ priorGames: 10, regress: 1 / 3, fallbackLg: 114, fallbackPace: 99 });

const possOf = (t, o) => (t.fga ?? 0) - (t.oreb ?? 0) + (t.tov ?? 0) + 0.44 * (t.fta ?? 0) + ((o.fga ?? 0) - (o.oreb ?? 0) + (o.tov ?? 0) + 0.44 * (o.fta ?? 0));

/** One row per team per game from parsed box scores. */
export function gameLogs(games, boxes) {
  const logs = [];
  for (const g of games) {
    const b = boxes[g.id];
    if (g.status !== 'final' || !b) continue;
    const H = b.teams[g.home.abbr];
    const A = b.teams[g.away.abbr];
    if (!H || !A || !H.fga || !A.fga || H.tov === undefined || A.tov === undefined) continue;
    const poss = possOf(H, A) / 2;
    if (!(poss > 60 && poss < 160)) continue;
    // Game length from summed player minutes (240 per team in regulation, +25 per OT).
    const m = b.players.filter((p) => p.team === g.home.abbr).reduce((s, p) => s + (p.min || 0), 0) / 5;
    const minutes = m >= 50 && m <= 80 ? 48 + 5 * Math.round((m - 48) / 5) : 48;
    for (const [team, opp, me, them, home] of [[g.home.abbr, g.away.abbr, H, A, true], [g.away.abbr, g.home.abbr, A, H, false]]) {
      logs.push({
        gameId: g.id, day: g.day, date: g.date, season: g.season, team, opp, home,
        poss, pace: (poss * 48) / minutes,
        pts: g.home.abbr === team ? g.home.score : g.away.score,
        oppPts: g.home.abbr === team ? g.away.score : g.home.score,
        fga: me.fga, fgm: me.fgm, fg3m: me.fg3m ?? 0, fta: me.fta ?? 0, ftm: me.ftm ?? 0, oreb: me.oreb ?? 0, dreb: me.dreb ?? 0, tov: me.tov,
        o_fga: them.fga, o_fgm: them.fgm, o_fg3m: them.fg3m ?? 0, o_fta: them.fta ?? 0, o_ftm: them.ftm ?? 0, o_oreb: them.oreb ?? 0, o_dreb: them.dreb ?? 0, o_tov: them.tov,
      });
    }
  }
  return logs;
}

function fourFactors(rows, p = '') {
  const s = (k) => rows.reduce((acc, r) => acc + (r[p + k] || 0), 0);
  const fga = s('fga');
  if (!fga) return null;
  const otherDreb = rows.reduce((acc, r) => acc + (p ? r.dreb : r.o_dreb), 0);
  return {
    efg: (s('fgm') + 0.5 * s('fg3m')) / fga,
    tov: s('tov') / (fga + 0.44 * s('fta') + s('tov')),
    orb: s('oreb') / (s('oreb') + otherDreb || 1),
    ftr: s('ftm') / fga,
  };
}

/**
 * Ratings as of `beforeDay` for one season.
 * priors: { [team]: { oRel, dRel, paceRel } } relative to league average.
 */
export function ratings(logs, { season, beforeDay = null, priors = {}, teams = [] } = {}) {
  const rows = logs.filter((r) => r.season === season && (!beforeDay || r.day < beforeDay));
  const poss = rows.reduce((s, r) => s + r.poss, 0);
  const enough = rows.length >= 60;
  const lg = enough ? (100 * rows.reduce((s, r) => s + r.pts, 0)) / poss : priors.__lg ?? EFF.fallbackLg;
  const lgPace = enough ? rows.reduce((s, r) => s + r.pace, 0) / rows.length : priors.__pace ?? EFF.fallbackPace;
  const byTeam = {};
  for (const r of rows) (byTeam[r.team] ??= []).push(r);
  const all = new Set([...teams, ...Object.keys(byTeam)]);

  const raw = {};
  for (const t of all) {
    const rs = byTeam[t] || [];
    const p = rs.reduce((s, r) => s + r.poss, 0);
    raw[t] = rs.length ? {
      o: (100 * rs.reduce((s, r) => s + r.pts, 0)) / p,
      d: (100 * rs.reduce((s, r) => s + r.oppPts, 0)) / p,
      pace: rs.reduce((s, r) => s + r.pace, 0) / rs.length,
      gp: rs.length,
    } : { o: lg, d: lg, pace: lgPace, gp: 0 };
  }
  // Opponent adjustment (SRS-style fixed point, a few passes is plenty).
  let adj = Object.fromEntries(Object.entries(raw).map(([t, r]) => [t, { o: r.o, d: r.d }]));
  for (let it = 0; it < 4; it++) {
    const next = {};
    for (const t of all) {
      const rs = byTeam[t] || [];
      if (!rs.length) { next[t] = { o: lg, d: lg }; continue; }
      const oppD = rs.reduce((s, r) => s + (adj[r.opp]?.d ?? lg), 0) / rs.length;
      const oppO = rs.reduce((s, r) => s + (adj[r.opp]?.o ?? lg), 0) / rs.length;
      next[t] = { o: raw[t].o - (oppD - lg), d: raw[t].d - (oppO - lg) };
    }
    adj = next;
  }
  const out = {};
  for (const t of all) {
    const n = raw[t].gp;
    const pr = priors[t] || { oRel: 0, dRel: 0, paceRel: 0 };
    const k = EFF.priorGames;
    const blend = (cur, prior) => (n * cur + k * prior) / (n + k);
    const o = blend(adj[t].o, lg + pr.oRel);
    const d = blend(adj[t].d, lg + pr.dRel);
    const pace = blend(raw[t].pace, lgPace + pr.paceRel);
    const rs = byTeam[t] || [];
    out[t] = {
      o, d, net: o - d, pace, gp: n,
      rawO: n ? raw[t].o : null, rawD: n ? raw[t].d : null,
      priorWeight: k / (n + k),
      ff: fourFactors(rs, ''), dff: fourFactors(rs, 'o_'),
    };
  }
  return { lg, lgPace, teams: out, sampleGames: rows.length / 2 };
}

/** Priors for next season from a finished season's ratings (relative to league, regressed). */
export function priorsFrom(prev) {
  const keep = 1 - EFF.regress;
  const pr = { __lg: prev.lg, __pace: prev.lgPace };
  for (const [t, r] of Object.entries(prev.teams)) {
    if (!r.gp) continue;
    pr[t] = { oRel: keep * (r.o - prev.lg), dRel: keep * (r.d - prev.lg), paceRel: keep * (r.pace - prev.lgPace) };
  }
  return pr;
}

/** Fallback priors when last season's box scores are unavailable: point differential only. */
export function priorsFromScores(games, season) {
  const fin = games.filter((g) => g.season === season && g.status === 'final' && g.home.score !== null);
  if (fin.length < 100) return {};
  const agg = {};
  let pts = 0;
  for (const g of fin) {
    for (const [t, f, a] of [[g.home.abbr, g.home.score, g.away.score], [g.away.abbr, g.away.score, g.home.score]]) {
      const x = (agg[t] ??= { f: 0, a: 0, n: 0 });
      x.f += f; x.a += a; x.n += 1; pts += f;
    }
  }
  const lgPpg = pts / (fin.length * 2);
  const keep = 1 - EFF.regress;
  const scale = 100 / EFF.fallbackPace;
  const pr = {};
  for (const [t, x] of Object.entries(agg)) {
    pr[t] = { oRel: keep * scale * (x.f / x.n - lgPpg), dRel: keep * scale * (x.a / x.n - lgPpg), paceRel: 0 };
  }
  return pr;
}

/** Projected points for each side from the efficiency model (before situational adjustments). */
export function project(R, home, away, { neutral = false, hcaPts = 0 } = {}) {
  const h = R.teams[home];
  const a = R.teams[away];
  const pace = (h.pace * a.pace) / R.lgPace;
  const half = neutral ? 0 : hcaPts / 2;
  return {
    pace,
    home: (pace / 100) * (h.o + a.d - R.lg) + half,
    away: (pace / 100) * (a.o + h.d - R.lg) - half,
  };
}
