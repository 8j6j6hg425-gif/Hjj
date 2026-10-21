// Game Mode: a broadcast-style live companion inspired by stats-overlay telecasts
// (live win probability, shooting streaks, scoring runs, leaders). It runs beside the
// game you're watching in the provider's app; it shows no video itself.
import { esc, pct, tipTime } from '../fmt.js';
import { watchButtons } from './watch.js';

const API = document.querySelector('meta[name="api-base"]')?.content || '';
let timer = null;
let data = null;
let error = null;

const periodLabel = (p) => (p > 4 ? `OT${p - 4 > 1 ? p - 4 : ''}` : `Q${p}`);

function wpChart(l) {
  const pts = l.winProb.path;
  if (pts.length < 2) return '';
  const W = 340; const H = 90; const total = Math.max(48, pts.at(-1).t);
  const X = (t) => (t / total) * W;
  const Y = (p) => 4 + (1 - p) * (H - 8);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.p).toFixed(1)}`).join('');
  return `<svg class="gm-wp" viewBox="0 0 ${W} ${H}" role="img" aria-label="${l.home.abbr} win probability through the game">
    <line x1="0" x2="${W}" y1="${Y(0.5)}" y2="${Y(0.5)}" class="mid"/>
    ${[12, 24, 36].map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${H}" class="q"/>`).join('')}
    <path d="${d}" fill="none" stroke="var(--gm-accent)" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="4" y="12">${l.home.abbr}</text><text x="4" y="${H - 4}">${l.away.abbr}</text>
  </svg>`;
}

function statRow(label, a, h, fmt = (v) => v, higherIsBetter = true) {
  if (a === null || h === null || a === undefined || h === undefined) return '';
  const av = typeof a === 'number' ? a : parseFloat(a);
  const hv = typeof h === 'number' ? h : parseFloat(h);
  const sum = Math.abs(av) + Math.abs(hv) || 1;
  const aw = (Math.abs(av) / sum) * 100;
  const better = (x, y) => (higherIsBetter ? x > y : x < y);
  return `<div class="gm-stat"><span class="${better(av, hv) ? 'lead' : ''}">${fmt(a)}</span><div class="gm-split"><i style="width:${aw}%"></i><b style="width:${100 - aw}%"></b></div><span class="${better(hv, av) ? 'lead' : ''}">${fmt(h)}</span><em>${label}</em></div>`;
}

function render(g) {
  const l = data;
  const p = g.prediction;
  if (!l) {
    return `<div class="gm"><a class="gm-back" href="#/watch">‹ Watch</a>
      <div class="gm-bug"><div class="t"><b>${g.away.abbr}</b></div><div class="c">${error ? 'Live data unavailable' : 'Connecting…'}</div><div class="t"><b>${g.home.abbr}</b></div></div>
      ${error ? `<p class="gm-note">${esc(error)}</p>` : ''}
      <div class="gm-card"><h4>Watch</h4>${watchButtons(g)}</div></div>`;
  }
  const pre = l.state === 'scheduled';
  const mp = l.winProb.model;
  const fav = mp === null ? null : mp >= 0.5 ? l.home.abbr : l.away.abbr;
  const s = l.teamStats;
  const A = s[l.away.abbr] || {}; const H = s[l.home.abbr] || {};
  return `<div class="gm">
    <a class="gm-back" href="#/watch">‹ Watch</a>
    <div class="gm-bug">
      <div class="t ${l.away.score > l.home.score ? 'up' : ''}"><b>${l.away.abbr}</b><span class="num">${pre ? '' : l.away.score}</span></div>
      <div class="c">${pre ? `Tip ${tipTime(g.date)}` : l.state === 'final' ? 'FINAL' : `${periodLabel(l.period)} · ${esc(l.clock || '')}`}</div>
      <div class="t ${l.home.score > l.away.score ? 'up' : ''}"><span class="num">${pre ? '' : l.home.score}</span><b>${l.home.abbr}</b></div>
    </div>
    ${l.run ? `<div class="gm-flash">RUN · ${l.run.team} ${l.run.pts}–0</div>` : ''}
    <div class="gm-card">
      <h4>Win probability ${pre ? '(pregame model)' : '(live)'}</h4>
      ${mp !== null ? `<div class="gm-bar"><i style="width:${((1 - mp) * 100).toFixed(1)}%"></i><b></b></div>
      <div class="gm-bar-l num"><span>${l.away.abbr} ${pct(1 - mp, 0)}</span><span>${l.home.abbr} ${pct(mp, 0)}</span></div>` : '<p class="gm-note">Not available.</p>'}
      ${wpChart(l)}
      <p class="gm-note">${pre ? 'Pregame model' : `Model: ${fav} ${pct(Math.max(mp, 1 - mp))}`}${l.winProb.espn !== null ? ` · ESPN: ${l.home.abbr} ${pct(l.winProb.espn, 0)}` : ''}${l.pregame ? ` · pregame pick ${l.pregame.winner} ${pct(l.pregame.pWin)}` : ''}. Live model = pregame spread scaled by time left: Φ((lead + spread·f) / (σ·√f)).</p>
    </div>
    ${l.hot.length ? `<div class="gm-card"><h4>🔥 Shooting streaks</h4>${l.hot.map((h) => `<div class="gm-hot"><b>${esc(h.player)}</b> <span>${h.team || ''}</span><em>${h.made} straight FG${h.threes ? ` · ${h.threes} from three` : ''}</em></div>`).join('')}</div>` : ''}
    ${l.leaders.length ? `<div class="gm-card"><h4>Leaders</h4><div class="gm-leaders">${l.leaders.map((x) => `<div><em>${x.stat}</em><b class="num">${x.value}</b><span>${esc(x.player)} · ${x.team}</span></div>`).join('')}</div></div>` : ''}
    ${A.fg ? `<div class="gm-card"><h4>Team stats</h4><div class="gm-stat head"><span>${l.away.abbr}</span><span></span><span>${l.home.abbr}</span></div>
      ${statRow('FG%', A.fgPct, H.fgPct, (v) => pct(v, 0))}${statRow('3P%', A.threePct, H.threePct, (v) => pct(v, 0))}${statRow('Rebounds', A.reb, H.reb)}${statRow('Turnovers', A.tov, H.tov, (v) => v, false)}</div>` : ''}
    ${l.home.lines.length ? `<div class="gm-card"><h4>By quarter</h4><table class="gm-ls num"><tr><th></th>${l.home.lines.map((_, i) => `<th>${i < 4 ? i + 1 : `OT${i - 3}`}</th>`).join('')}<th>T</th></tr>
      <tr><td>${l.away.abbr}</td>${l.away.lines.map((v) => `<td>${v}</td>`).join('')}<td><b>${l.away.score}</b></td></tr>
      <tr><td>${l.home.abbr}</td>${l.home.lines.map((v) => `<td>${v}</td>`).join('')}<td><b>${l.home.score}</b></td></tr></table></div>` : ''}
    ${l.recent.length ? `<div class="gm-card"><h4>Play-by-play</h4><ul class="gm-plays">${l.recent.map((r) => `<li class="${r.scoring ? 'sc' : ''}"><em>${r.period ? periodLabel(r.period) : ''} ${esc(r.clock || '')}</em>${esc(r.text)}</li>`).join('')}</ul></div>` : ''}
    <div class="gm-card"><h4>Watch</h4>${watchButtons(g)}</div>
    ${p ? `<p class="gm-note">Pregame: ${p.winner} ${pct(p.pWin)}, projected ${g.away.abbr} ${p.projected.away}–${p.projected.home} ${g.home.abbr}.</p>` : ''}
    <p class="gm-note">Updated ${new Date(l.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })} · refreshes every 15 s · data: ESPN feed.</p>
  </div>`;
}

async function load(id) {
  try {
    const r = await fetch(`${API}/api/live/${id}`, { cache: 'no-store' });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
    data = body; error = null;
  } catch (e) { error = e.message; }
}

export default function game(state, id) {
  const g = state.slate.find((x) => x.id === id);
  if (!g) return '<div class="empty"><p><b>That game isn\'t on today\'s slate.</b></p><p><a href="#/watch">Back to Watch</a></p></div>';
  if (data?.id !== id) data = null;
  return `<div id="gm-root">${render(g)}</div>`;
}

game.mount = (view, state, id) => {
  const g = state.slate.find((x) => x.id === id);
  if (!g) return;
  const root = view.querySelector('#gm-root');
  const tick = async () => { await load(id); if (root.isConnected) root.innerHTML = render(g); };
  tick();
  timer = setInterval(tick, 15000);
};
game.unmount = () => { clearInterval(timer); timer = null; };
