import { esc, pct, signed } from '../fmt.js';

const f1 = (x) => (x === null || x === undefined ? '—' : x.toFixed(1));
const ui = { sort: 'elo' };

function card(t) {
  const r = t.ratings;
  const form = t.last10.map((g) => g.result).join('');
  return `<details class="card" style="padding:12px 14px">
    <summary style="border:0"><div class="teamrow" style="flex:1"><span class="rank">${t.eloRank}</span>
      <span><b>${esc(t.name)}</b><br><span class="small muted">${esc(t.conf)} · ${esc(t.record)}${t.streak ? ` · ${t.streak}` : ''}${t.injuries.length ? ` · ${t.injuries.length} injured` : ''}</span></span>
      <span class="num" style="text-align:right"><b>${t.elo}</b><br><span class="small muted">Elo</span></span></div></summary>
    <div class="stats" style="margin-top:8px">
      <div class="stat"><div class="k">Off. rating</div><div class="v">${f1(r?.o)}</div></div>
      <div class="stat"><div class="k">Def. rating</div><div class="v">${f1(r?.d)}</div></div>
      <div class="stat"><div class="k">Net rating</div><div class="v">${r ? signed(r.net) : '—'}</div></div>
      <div class="stat"><div class="k">Pace</div><div class="v">${f1(r?.pace)}</div></div>
    </div>
    <p class="meta">Per 100 possessions, opponent-adjusted. ${r ? `${r.gp} game${r.gp === 1 ? '' : 's'} this season; prior (last season, regressed) weight ${pct(r.priorWeight, 0)}.` : ''}</p>
    ${r?.ff ? `<div class="label-note">Four Factors: offense / defense allowed</div><div class="ff">
      <div class="stat"><div class="k">eFG%</div><div class="v">${pct(r.ff.efg)}</div><div class="small muted">${pct(r.dff?.efg)}</div></div>
      <div class="stat"><div class="k">TOV%</div><div class="v">${pct(r.ff.tov)}</div><div class="small muted">${pct(r.dff?.tov)}</div></div>
      <div class="stat"><div class="k">ORB%</div><div class="v">${pct(r.ff.orb)}</div><div class="small muted">${pct(r.dff?.orb)}</div></div>
      <div class="stat"><div class="k">FT/FGA</div><div class="v">${(r.ff.ftr * 100).toFixed(1)}</div><div class="small muted">${(r.dff?.ftr * 100).toFixed(1)}</div></div>
    </div>` : '<p class="meta">Four Factors appear once this season\'s box scores are in.</p>'}
    <p class="small"><b>Last 10:</b> ${form ? form.split('').map((c) => `<span class="chip ${c === 'W' ? 'win' : 'loss'}">${c}</span>`).join(' ') : '<span class="muted">no games yet</span>'}</p>
    <div class="label-note" style="margin-top:8px">Injuries (feed)</div>
    ${t.injuries.length ? `<ul class="list">${t.injuries.map((i) => `<li><span>${esc(i.player)}${i.detail ? ` <span class="muted small">${esc(i.detail)}</span>` : ''}</span><span class="small">${esc(i.status)}</span></li>`).join('')}</ul>` : '<p class="meta">None listed in the feed at refresh (league-wide list is only fetched when needed).</p>'}
  </details>`;
}

export default function teams(state) {
  const sorters = {
    elo: (a, b) => a.eloRank - b.eloRank,
    net: (a, b) => (b.ratings?.net ?? -99) - (a.ratings?.net ?? -99),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  const list = [...state.teams].sort(sorters[ui.sort]);
  return `<h2>Teams</h2>
    <div class="seg-ctl" id="team-sort">${[['elo', 'Elo'], ['net', 'Net rating'], ['name', 'A–Z']].map(([k, l]) => `<button type="button" data-sort="${k}" aria-pressed="${ui.sort === k}">${l}</button>`).join('')}</div>
    <p class="meta">League average ${state.league.lg.toFixed(1)} points per 100 possessions, pace ${state.league.lgPace.toFixed(1)}. Priors from last season's ${esc(state.league.priorsSource)}.</p>
    <div id="team-list">${list.map(card).join('')}</div>`;
}

teams.mount = (root, state) => {
  root.querySelector('#team-sort').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    ui.sort = b.dataset.sort;
    root.innerHTML = teams(state);
    teams.mount(root, state);
  });
};
