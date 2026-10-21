import { esc, pct, dayLabel, tipTime } from '../fmt.js';

const ui = { month: null };

function calibration(rec, title, note) {
  if (!rec || !rec.n) return `<section class="card"><h3>${title}</h3><p class="meta">${note}</p></section>`;
  const rows = rec.buckets.filter((b) => b.n);
  return `<section class="card"><h3>${title}</h3>
    <div class="stats">
      <div class="stat"><div class="k">Record (winner)</div><div class="v">${rec.correct}–${rec.n - rec.correct}</div><div class="small muted">${pct(rec.pct)}</div></div>
      <div class="stat"><div class="k">Brier score</div><div class="v">${rec.brier.toFixed(3)}</div><div class="small muted">lower is better · coin flip 0.250</div></div>
      <div class="stat"><div class="k">Log loss</div><div class="v">${rec.logLoss.toFixed(3)}</div><div class="small muted">coin flip 0.693</div></div>
      ${rec.residualSd ? `<div class="stat"><div class="k">Margin error σ</div><div class="v">${rec.residualSd.toFixed(1)}</div><div class="small muted">points vs projected spread</div></div>` : ''}
    </div>
    <h3 style="margin-top:12px">Calibration</h3>
    <p class="meta">When the model says X%, does the favourite win about X% of the time?</p>
    <table class="cmp"><tr><th>Confidence</th><th>Games</th><th>Avg. predicted</th><th>Actual win rate</th></tr>
      ${rows.map((b) => `<tr><td>${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}%</td><td>${b.n}</td><td>${pct(b.avgP)}</td><td>${pct(b.hitRate)}${b.n < 20 ? ' <span class="muted small">(small sample)</span>' : ''}</td></tr>`).join('')}
    </table>
    ${note ? `<p class="meta">${note}</p>` : ''}
  </section>`;
}

function gameLine(g, pick) {
  const final = g.status === 'final' && g.home.score !== null;
  let res = '';
  if (pick) {
    const won = final ? (g.home.score > g.away.score ? g.home.abbr : g.away.abbr) : null;
    res = `<span class="small">Pick <b>${pick.winner}</b> ${pct(pick.pWin, 0)}${won ? (won === pick.winner ? ' <span class="chip win">✓ hit</span>' : ' <span class="chip loss">✗ miss</span>') : ''}</span>`;
  }
  return `<div class="gline"><span>${g.away.abbr} ${final ? `<b class="num">${g.away.score}</b>` : ''} @ ${g.home.abbr} ${final ? `<b class="num">${g.home.score}</b>` : ''}
    <span class="muted small"> · ${final ? 'Final' : g.status === 'postponed' ? 'Postponed' : g.status === 'canceled' ? 'Canceled' : tipTime(g.date)}${g.note ? ` · ${esc(g.note)}` : ''}</span></span>${res}</div>`;
}

export default function season(state) {
  const games = state.seasonGames;
  const months = [...new Set(games.map((g) => g.day.slice(0, 7)))];
  if (!ui.month || !months.includes(ui.month)) ui.month = months.includes(state.day.slice(0, 7)) ? state.day.slice(0, 7) : months.at(-1);
  const inMonth = games.filter((g) => g.day.startsWith(ui.month));
  const byDay = {};
  for (const g of inMonth) (byDay[g.day] ??= []).push(g);
  const label = (m) => new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-15T00:00:00Z`));
  const bt = state.backtest;
  return `<div id="season-root"><h2>Season ${state.season - 1}–${String(state.season).slice(2)}</h2>
    ${calibration(state.record, 'Model record (live, this season)', state.record?.n ? 'Graded only against predictions locked before tip-off.' : 'No graded predictions yet. The record starts with the first final after a published pick.')}
    ${bt ? calibration(bt, `Backtest: ${bt.season - 1}–${String(bt.season).slice(2)} (walk-forward)`, 'Every game predicted only from data available before it. No injury reports or odds were archived, so this measures the Elo + efficiency + schedule core. It is not the live record.') : ''}
    <section class="card"><h3>Schedule &amp; results</h3>
      ${months.length ? `<div class="seg-ctl" id="months">${months.map((m) => `<button type="button" data-month="${m}" aria-pressed="${m === ui.month}">${label(m)}</button>`).join('')}</div>` : '<p class="meta">Schedule not available.</p>'}
      ${Object.keys(byDay).sort().reverse().map((d) => `<div class="daygroup"><h3>${dayLabel(d)}</h3>${byDay[d].map((g) => gameLine(g, state.lockedPicks?.[g.id])).join('')}</div>`).join('')}
    </section></div>`;
}

season.mount = (view, state) => {
  view.querySelector('#season-root').addEventListener('click', (e) => {
    const b = e.target.closest('[data-month]');
    if (!b) return;
    ui.month = b.dataset.month;
    view.innerHTML = season(state);
    season.mount(view, state);
  });
};
