// Elo for all 30 teams, updated after every final (FiveThirtyEight-style NBA Elo):
//   expected  E = 1 / (1 + 10^(-(R_home + HCA - R_away) / 400))
//   update    R' = R + K · MOVmult · (S - E)
//   MOVmult   = (MOV + 3)^0.8 / (7.5 + 0.006 · EloDiff_winner)   (dampens blowouts by favourites)
// Between seasons every rating is carried 75% and regressed 25% toward 1505.
export const ELO = Object.freeze({ base: 1500, k: 20, hca: 70, mean: 1505, carry: 0.75, perPoint: 28 });

export const expected = (diff) => 1 / (1 + 10 ** (-diff / 400));

export function movMultiplier(mov, winnerEloDiff) {
  return (Math.abs(mov) + 3) ** 0.8 / (7.5 + 0.006 * winnerEloDiff);
}

export function eloDiff(home, away, neutral = false) {
  return home - away + (neutral ? 0 : ELO.hca);
}

// Points-equivalent of an Elo gap (28 Elo ≈ 1 point of scoring margin).
export const eloToPoints = (diff) => diff / ELO.perPoint;

/** Replays finals in date order. Returns current ratings, per-team history and pre-game ratings. */
export function runElo(games, { stopBefore = null } = {}) {
  const ratings = {};
  const history = {};
  const preGame = {};
  let season = null;
  const finals = games
    .filter((g) => g.status === 'final' && g.home.score !== null && g.away.score !== null && g.home.score !== g.away.score)
    .filter((g) => !stopBefore || g.date < stopBefore)
    .sort((a, b) => a.date.localeCompare(b.date));
  const get = (t) => (ratings[t] ??= ELO.base);
  for (const g of finals) {
    if (season !== null && g.season !== null && g.season !== season) {
      for (const t of Object.keys(ratings)) ratings[t] = ELO.carry * ratings[t] + (1 - ELO.carry) * ELO.mean;
    }
    season = g.season ?? season;
    const h = get(g.home.abbr);
    const a = get(g.away.abbr);
    preGame[g.id] = { home: h, away: a };
    const diff = eloDiff(h, a, g.neutral);
    const e = expected(diff);
    const homeWon = g.home.score > g.away.score;
    const mov = Math.abs(g.home.score - g.away.score);
    const winnerDiff = homeWon ? diff : -diff;
    const delta = ELO.k * movMultiplier(mov, winnerDiff) * ((homeWon ? 1 : 0) - e);
    ratings[g.home.abbr] = h + delta;
    ratings[g.away.abbr] = a - delta;
    for (const t of [g.home.abbr, g.away.abbr]) (history[t] ??= []).push({ day: g.day, season: g.season, elo: Math.round(ratings[t] * 10) / 10 });
  }
  return { ratings, history, preGame, lastSeason: season };
}

// If the current season hasn't started in the replay yet, apply the off-season regression.
export function seasonStartRatings(ratings, lastSeason, currentSeason) {
  if (lastSeason === null || currentSeason === null || lastSeason === currentSeason) return { ...ratings };
  return Object.fromEntries(Object.entries(ratings).map(([t, r]) => [t, ELO.carry * r + (1 - ELO.carry) * ELO.mean]));
}
