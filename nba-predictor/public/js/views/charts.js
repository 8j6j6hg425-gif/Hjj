import { pct, shortDay, stamp } from '../fmt.js';
import { slateBars, lineChart } from '../svg.js';

const COLORS = ['var(--accent)', 'var(--series-2)', 'var(--series-3)'];
const ui = { teams: null, game: null, slot: {} };
// Colour follows the team, not its position: a team keeps its slot until deselected.
const slotFor = (abbr) => {
  if (ui.slot[abbr] === undefined) ui.slot[abbr] = [0, 1, 2].find((i) => !Object.entries(ui.slot).some(([t, s]) => s === i && ui.teams.includes(t))) ?? 0;
  return ui.slot[abbr];
};

function eloSection(state) {
  if (!ui.teams) {
    const fromPick = state.pick ? [state.pick.team, state.pick.opponent] : [];
    const top = [...state.teams].sort((a, b) => a.eloRank - b.eloRank).map((t) => t.abbr);
    ui.teams = [...new Set([...fromPick, ...top])].slice(0, 3);
  }
  const series = ui.teams.map((abbr) => {
    const t = state.teams.find((x) => x.abbr === abbr);
    // x = games before today (negative), so the off-season gap doesn't eat the chart.
    const hist = t?.eloHistory || [];
    return { name: abbr, color: COLORS[slotFor(abbr)], points: hist.map((h, i) => ({ x: i - hist.length + 1, y: h.elo, tip: `${abbr} ${shortDay(h.day)}${h.season !== state.season ? ' (last season)' : ''}: Elo ${h.elo.toFixed(0)}` })) };
  });
  return `<section class="card"><h3>Elo trend</h3><p class="meta">Pick up to 3 teams. The x-axis counts each team's games, most recent at the right. Ratings move after every final, and the drop between seasons is the 25% regression to the mean.</p>
    <div class="seg-ctl" id="elo-teams">${[...state.teams].sort((a, b) => a.eloRank - b.eloRank).map((t) => `<button type="button" data-team="${t.abbr}" aria-pressed="${ui.teams.includes(t.abbr)}">${t.abbr}</button>`).join('')}</div>
    ${lineChart(series, { yLabel: 'Elo', xFmt: (v) => (Math.round(v) === 0 ? 'latest' : `${Math.round(v)} games`) })}
    <div class="row wrap small" style="gap:12px;margin-top:6px">${series.map((s) => `<span class="row" style="gap:4px"><svg width="14" height="4"><rect width="14" height="4" rx="2" fill="${s.color}"/></svg>${s.name}</span>`).join('')}</div>
  </section>`;
}

function movementSection(state) {
  const games = state.slate;
  if (!games.length) return '';
  if (!ui.game || !games.some((g) => g.id === ui.game)) ui.game = games[0].id;
  const g = games.find((x) => x.id === ui.game);
  const snaps = g.oddsSnapshots || [];
  const books = [...new Set(snaps.flatMap((s) => s.books.map((b) => b.book)))].slice(0, 3);
  const series = books.map((book, i) => ({
    name: book.length > 12 ? `${book.slice(0, 11)}…` : book,
    color: COLORS[i],
    points: snaps.map((s) => {
      const b = s.books.find((x) => x.book === book);
      if (!b || b.homeML === null || b.awayML === null) return null;
      const ih = b.homeML < 0 ? -b.homeML / (-b.homeML + 100) : 100 / (b.homeML + 100);
      const ia = b.awayML < 0 ? -b.awayML / (-b.awayML + 100) : 100 / (b.awayML + 100);
      return { x: new Date(s.at).getTime(), y: ih / (ih + ia), tip: `${book} ${stamp(s.at)}: ${g.home.abbr} ${pct(ih / (ih + ia))} no-vig (ML ${b.homeML})` };
    }).filter(Boolean),
  })).filter((s) => s.points.length);
  const enough = snaps.length >= 2 && series.some((s) => s.points.length >= 2);
  return `<section class="card"><h3>Line movement</h3><p class="meta">${g.home.abbr} no-vig win probability by book, from the snapshots this app has taken (morning plus every 2 hours).</p>
    <div class="seg-ctl" id="move-game">${games.map((x) => `<button type="button" data-game="${x.id}" aria-pressed="${x.id === ui.game}">${x.away.abbr} @ ${x.home.abbr}</button>`).join('')}</div>
    ${enough ? lineChart(series, { yLabel: 'No-vig probability', yFmt: (v) => `${Math.round(v * 100)}%`, xFmt: (v) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Phoenix' }).format(new Date(v)) })
      : `<p class="meta">${snaps.length ? `Only ${snaps.length} snapshot so far (${stamp(snaps[0].at)}). Movement appears after the next one with changed lines.` : 'No odds in the feed for this game yet.'}</p>`}
  </section>`;
}

function formSection(state) {
  const teams = [...state.teams].sort((a, b) => a.eloRank - b.eloRank);
  return `<section class="card"><h3>Last-10 form</h3><p class="meta">Most recent game on the right. W = win, L = loss. Hover or tap for the score.</p>
    ${teams.map((t) => {
      const cells = Array.from({ length: 10 }, (_, i) => t.last10[t.last10.length - 10 + i]);
      return `<div class="form"><b>${t.abbr}</b>${cells.map((c) => (c ? `<div class="c ${c.result}" data-tip="${shortDay(c.day)} ${c.home ? 'vs' : '@'} ${c.opp}: ${c.result} ${c.score}">${c.result}</div>` : '<div class="c N" aria-hidden="true"></div>')).join('')}</div>`;
    }).join('')}
  </section>`;
}

export default function charts(state) {
  return `<div id="charts-root"><h2>Charts</h2>
    ${state.slate.length ? `<section class="card"><h3>Win probability: today's slate</h3><p class="meta">Bar = model probability for the predicted winner. Orange tick = market no-vig probability.</p>${slateBars(state.slate)}</section>` : ''}
    <div id="elo">${eloSection(state)}</div>
    <div id="move">${movementSection(state)}</div>
    ${formSection(state)}</div>`;
}

charts.mount = (view, state) => {
  const root = view.querySelector('#charts-root');
  root.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-team]');
    if (tb) {
      const t = tb.dataset.team;
      if (ui.teams.includes(t)) { if (ui.teams.length > 1) { ui.teams = ui.teams.filter((x) => x !== t); delete ui.slot[t]; } }
      else {
        if (ui.teams.length >= 3) delete ui.slot[ui.teams.shift()];
        ui.teams = [...ui.teams, t];
      }
      root.querySelector('#elo').innerHTML = eloSection(state);
      return;
    }
    const gb = e.target.closest('[data-game]');
    if (gb) { ui.game = gb.dataset.game; root.querySelector('#move').innerHTML = movementSection(state); }
  });
};

