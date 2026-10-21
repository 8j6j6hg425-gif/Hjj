// Situational adjustments, all expressed in points of scoring margin for one team.
// The sizes are model priors (stated in Methodology), not measurements of tonight's game.
import { BY_ABBR, milesBetween, utcOffsetHours } from '../teams.js';
import { absenceProbability } from '../sources/espn.js';

export const ADJ = Object.freeze({
  hcaPts: 2.3,           // home-court advantage (pre-2020 ≈ 3; recent seasons ≈ 2–2.5)
  rest: { 0: -1.5, 1: 0, 2: 0.3, 3: 0.5 }, // by days of rest; 0 = second night of a back-to-back
  travelPer1000mi: -0.25,
  travelCap: -0.75,
  eastZonePts: -0.2,     // per time zone crossed eastbound within 2 days (body-clock)
  injuryCap: 10,
  replacementGmSc36: 8,  // Game Score per 36 of a replacement-level player
  gmScToPoints: 0.3,     // Game Score per 36 above replacement → points of team margin per 36 min
  priorGames: 5,         // shrinkage weight toward 0 impact (Bayesian prior strength)
  prevSeasonWeight: 0.5, // last-season games count half
});

const dayNum = (day) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86400000;

function lastGameBefore(games, team, date) {
  let best = null;
  for (const g of games) {
    if (g.date >= date || (g.home.abbr !== team && g.away.abbr !== team)) continue;
    if (g.status === 'postponed' || g.status === 'canceled') continue;
    if (!best || g.date > best.date) best = g;
  }
  return best;
}

const siteOf = (g) => (g.neutral ? null : BY_ABBR[g.home.abbr]);

/** Rest days + travel for one team before game g. */
export function scheduleContext(games, g, team) {
  const prev = lastGameBefore(games, team, g.date);
  if (!prev || dayNum(g.day) - dayNum(prev.day) > 10) return { restDays: null, b2b: false, miles: 0, zonesEast: 0, pts: 0, notes: [] };
  const restDays = dayNum(g.day) - dayNum(prev.day) - 1;
  const from = siteOf(prev);
  const to = siteOf(g);
  const miles = from && to ? milesBetween(from, to) : 0;
  const zonesEast = from && to && restDays <= 1 ? Math.max(0, Math.round(utcOffsetHours(to.tz, new Date(g.date)) - utcOffsetHours(from.tz, new Date(g.date)))) : 0;
  const restPts = ADJ.rest[Math.min(3, restDays)] ?? 0;
  const travelPts = Math.max(ADJ.travelCap, (miles / 1000) * ADJ.travelPer1000mi);
  const zonePts = zonesEast * ADJ.eastZonePts;
  const notes = [];
  if (restDays === 0) notes.push(`2nd night of back-to-back (${restPts.toFixed(1)})`);
  else if (restDays >= 2) notes.push(`${restDays} days rest (+${restPts.toFixed(1)})`);
  if (miles >= 300) notes.push(`${Math.round(miles).toLocaleString('en-US')} mi travel (${travelPts.toFixed(1)})`);
  if (zonesEast) notes.push(`${zonesEast} time zone${zonesEast > 1 ? 's' : ''} east (${zonePts.toFixed(1)})`);
  return { restDays, b2b: restDays === 0, miles: Math.round(miles), zonesEast, pts: restPts + travelPts + zonePts, notes };
}

// ── players ─────────────────────────────────────────────────────────────────
const gameScore = (p) => (p.pts || 0) + 0.4 * (p.fgm || 0) - 0.7 * (p.fga || 0) - 0.4 * ((p.fta || 0) - (p.ftm || 0)) +
  0.7 * (p.oreb || 0) + 0.3 * (p.dreb ?? Math.max(0, (p.reb || 0) - (p.oreb || 0))) + (p.stl || 0) + 0.7 * (p.ast || 0) + 0.7 * (p.blk || 0) - 0.4 * (p.pf || 0) - (p.tov || 0);

/**
 * Player impact table from box scores: posterior mean of points-of-margin a player adds
 * per game over a replacement, shrunk toward 0 by a normal prior worth ADJ.priorGames games.
 */
export function playerImpacts(games, boxes, season) {
  const acc = {};
  const sorted = games.filter((g) => g.status === 'final' && boxes[g.id]).sort((a, b) => a.date.localeCompare(b.date));
  for (const g of sorted) {
    const w = g.season === season ? 1 : g.season === season - 1 ? ADJ.prevSeasonWeight : 0;
    if (!w) continue;
    for (const p of boxes[g.id].players) {
      if (!p.id || !(p.min > 0)) continue;
      const a = (acc[p.id] ??= { id: p.id, name: p.name, team: p.team, w: 0, min: 0, gs: 0, curGames: [] });
      a.w += w; a.min += w * p.min; a.gs += w * gameScore(p);
      if (g.season === season) { a.team = p.team; a.curGames.push(g.id); }
      else if (!a.curGames.length) a.team = p.team;
      a.name = p.name;
    }
  }
  const out = {};
  for (const a of Object.values(acc)) {
    const mpg = a.min / a.w;
    const gs36 = a.min ? (a.gs / a.min) * 36 : 0;
    const observed = (gs36 - ADJ.replacementGmSc36) * (mpg / 36) * ADJ.gmScToPoints;
    const shrink = a.w / (a.w + ADJ.priorGames);
    out[a.id] = { ...a, mpg, gs36, observed, impact: Math.max(0, shrink * observed), shrink };
  }
  return out;
}

/** Injury downgrade (points) for one team, net of absences already baked into recent ratings. */
export function injuryDowngrade(team, injuries, impacts, games, boxes, season, beforeDate) {
  const teamGames = games
    .filter((g) => g.season === season && g.status === 'final' && boxes[g.id] && g.date < beforeDate && (g.home.abbr === team || g.away.abbr === team))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 10);
  const byName = {};
  for (const p of Object.values(impacts)) if (p.team === team) byName[p.name.toLowerCase()] = p;
  const rows = [];
  let total = 0;
  for (const inj of injuries.filter((i) => i.team === team)) {
    const p = (inj.playerId && impacts[inj.playerId]) || byName[String(inj.player).toLowerCase()];
    const pAbsent = absenceProbability(inj.status);
    if (!p) { rows.push({ ...inj, pAbsent, impact: null, presence: null, pts: 0, note: 'no box-score history' }); continue; }
    let presence = 1;
    if (teamGames.length >= 3) presence = teamGames.filter((g) => boxes[g.id].players.some((x) => x.id === p.id)).length / teamGames.length;
    const pts = pAbsent * p.impact * presence;
    total += pts;
    rows.push({ ...inj, pAbsent, impact: p.impact, mpg: p.mpg, presence, pts });
  }
  rows.sort((a, b) => b.pts - a.pts);
  return { pts: -Math.min(ADJ.injuryCap, total), rows };
}
