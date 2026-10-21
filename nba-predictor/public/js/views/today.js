import { esc, pct, signed, ml, fairML, tipTime, stamp, NA } from '../fmt.js';
import { histogram } from '../svg.js';
import { watchButtons } from './watch.js';

const statusChip = (g) => {
  if (g.status === 'final') return `<span class="chip">Final${g.home.score !== null ? ` · ${g.away.abbr} ${g.away.score}–${g.home.score} ${g.home.abbr}` : ''}</span>`;
  if (g.status === 'live') return `<span class="chip live">Live · ${esc(g.statusDetail || '')}</span>`;
  if (g.status === 'postponed') return '<span class="chip">Postponed</span>';
  return `<span class="chip">${tipTime(g.date)}</span>`;
};

// Spread for a side, given the home margin.
const sideLine = (g, homeLine) => {
  if (homeLine === null || homeLine === undefined) return null;
  if (homeLine === 0) return 'PK';
  return homeLine < 0 ? `${g.home.abbr} ${homeLine.toFixed(1).replace('-', '−')}` : `${g.away.abbr} −${homeLine.toFixed(1)}`;
};

export function probBar(g, p) {
  const pa = 1 - p.pHome;
  const winHome = p.winnerSide === 'home';
  const mk = g.latestMarket?.noVigHome ?? p.market?.noVigHome ?? null;
  return `<div class="pbar" role="img" aria-label="Win probability: ${g.away.abbr} ${pct(pa)}, ${g.home.abbr} ${pct(p.pHome)}">
    <div class="track">
      <div class="seg ${winHome ? 'b' : 'a'}" style="width:${(pa * 100).toFixed(1)}%" data-tip="${g.away.abbr} wins ${pct(pa)} of 10,000 simulations"></div>
      <div class="seg home ${winHome ? 'a' : 'b'}" style="width:${(p.pHome * 100).toFixed(1)}%;${winHome ? 'border-radius:0 6px 6px 0' : ''}" data-tip="${g.home.abbr} wins ${pct(p.pHome)} of 10,000 simulations"></div>
      ${mk !== null ? `<div class="mkt" style="left:calc(${((1 - mk) * 100).toFixed(1)}% - 1px)" data-tip="Market (no-vig): ${g.away.abbr} ${pct(1 - mk)} · ${g.home.abbr} ${pct(mk)}"></div>` : ''}
    </div>
    <div class="legend"><span><b>${g.away.abbr}</b> ${pct(pa)}</span>${mk !== null ? '<span class="muted small">▏market</span>' : ''}<span>${pct(p.pHome)} <b>${g.home.abbr}</b></span></div>
  </div>`;
}

function marketTable(g, p) {
  const m = p.market;
  const winner = p.winner;
  const wSide = p.winnerSide;
  const mw = m && m.noVigHome !== null ? (wSide === 'home' ? m.noVigHome : 1 - m.noVigHome) : null;
  const best = p.bestPrice;
  const edge = mw !== null ? p.pWin - mw : null;
  const snapAt = g.publishedAt ? stamp(g.publishedAt) : null;
  const latest = g.latestMarket;
  const latestW = latest && latest.noVigHome !== null ? (wSide === 'home' ? latest.noVigHome : 1 - latest.noVigHome) : null;
  const moved = latestW !== null && mw !== null && Math.abs(latestW - mw) >= 0.005;
  return `<table class="cmp">
    <tr><th></th><th>Model</th><th>Market</th><th>Gap</th></tr>
    <tr><td>${winner} ML</td><td>${pct(p.pWin)}<br><span class="muted small">fair ${ml(fairML(p.pWin))}</span></td>
      <td>${mw !== null ? `${pct(mw)} <span class="muted small">no-vig</span>${best ? `<br><span class="muted small">best ${ml(best.ml)}, ${esc(best.book)}</span>` : ''}` : NA}</td>
      <td>${edge !== null ? `${signed(edge * 100)}${Math.abs(edge) >= 0.03 ? '<br><span class="chip flag">gap</span>' : ''}` : '—'}</td></tr>
    <tr><td>Spread</td><td>${sideLine(g, -p.components.spread)}</td>
      <td>${m && m.spread !== null ? sideLine(g, m.spread) : NA}</td>
      <td>${m && m.coverHome !== null ? `<span class="small">${g.home.abbr} cover ${pct(m.coverHome, 0)}</span>` : '—'}</td></tr>
    <tr><td>Total</td><td>${p.components.baseTotal.toFixed(1)}</td>
      <td>${m && m.total !== null ? m.total : NA}</td>
      <td>${m && m.over !== null ? `<span class="small">Over ${pct(m.over, 0)}</span>` : '—'}</td></tr>
  </table>
  <p class="meta">${m ? `Market = median of ${m.bookCount} book${m.bookCount > 1 ? 's' : ''} (${m.books.map((b) => esc(b.book)).join(', ')}) via ESPN feed, snapshot ${snapAt || '—'}.` : 'No odds were posted in the feed at refresh.'}
  ${moved ? ` Latest: ${winner} ${pct(latestW)} no-vig (${signed((latestW - mw) * 100)} since publish).` : ''}</p>`;
}

function books(p) {
  if (!p.market?.books?.length) return '';
  return `<details><summary>Sportsbook lines (${p.market.books.length})</summary>
    <table class="cmp"><tr><th>Book</th><th>Away ML</th><th>Home ML</th><th>Spread (home)</th><th>Total</th><th>Vig</th></tr>
    ${p.market.books.map((b) => `<tr><td>${esc(b.book)}</td><td>${ml(b.awayML)}</td><td>${ml(b.homeML)}</td><td>${b.spread ?? '—'}</td><td>${b.total ?? '—'}</td><td>${b.vig !== null ? pct(b.vig) : '—'}</td></tr>`).join('')}
    </table></details>`;
}

function injuries(g, p) {
  const rows = [...(p.injuries?.away?.rows || []), ...(p.injuries?.home?.rows || [])];
  const changed = g.injuryChangesSincePublish || [];
  if (!rows.length && !changed.length) return `<details><summary>Injuries</summary><p class="meta">No injuries listed for either team in the feed at publish time.</p></details>`;
  return `<details><summary>Injuries &amp; downgrades</summary>
    <ul class="list">${rows.map((r) => `<li><span><b>${esc(r.team)}</b> ${esc(r.player)} <span class="muted">· ${esc(r.status)}${r.detail ? ` (${esc(r.detail)})` : ''}</span></span><span class="num">${r.impact !== null ? `−${r.pts.toFixed(1)} pts` : '<span class="muted small">no history</span>'}</span></li>${r.source ? `<li class="small"><span class="muted">↳ from news, not yet in the official feed: <a href="${esc(r.source)}" target="_blank" rel="noopener">source</a></span></li>` : ''}`).join('')}</ul>
    <p class="meta">Downgrade = P(absent) × player impact (posterior) × share of recent games played. Capped at 10 pts per team.</p>
    ${changed.length ? `<p class="meta"><b>Changed since the pick was published:</b> ${changed.map((c) => `${esc(c.team)} ${esc(c.player)}: ${esc(c.status)}`).join('; ')}. The published probability does not include these changes.</p>` : ''}
  </details>`;
}

function consensus(g) {
  const c = g.consensus;
  if (!c) return '';
  return `<details><summary>Consensus <span class="muted small" style="margin-left:auto;margin-right:8px">${c.sources.length} source${c.sources.length > 1 ? 's' : ''}</span></summary>
    <p class="small" style="margin:6px 0">${esc(c.summary)}</p>
    <ul class="list">${c.sources.map((s) => `<li><span>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.source)}</a>` : esc(s.source)}</span><span class="num">${esc(s.pick)}${s.winProbability !== null ? ` ${pct(s.winProbability, 0)}` : ''}</span></li>`).join('')}</ul>
  </details>`;
}

function pulse(g) {
  const p = g.pulse;
  const body = !p
    ? '<p class="meta">Not available at refresh.</p>'
    : p.kind === 'sentiment'
      ? `<p class="sentiment">${esc(p.summary)}${p.tone ? ` <span class="chip">${esc(p.tone)}</span>` : ''}</p><ul class="list">${p.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul>`
      : `<p class="meta">Latest team headlines (no sentiment analysis configured):</p><ul class="list">${p.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('')}</ul>`;
  return `<details><summary>Social pulse</summary><p class="label-note">Sentiment, not math. It never changes the probability.</p>${body}</details>`;
}

function watch(g) {
  const w = g.watch;
  if (!w?.listings?.length) return `<details><summary>Watch</summary><p class="meta">${esc(w?.note || 'Broadcast listing not available.')}</p></details>`;
  return `<details open><summary>Watch</summary>${watchButtons(g)}<ul class="list">${w.listings.map((l) => `<li><span><b>${esc(l.name)}</b> <span class="muted small">${esc(l.marketLabel)} · ${l.kind === 'streaming' ? 'stream' : 'TV'}</span></span><span class="chip ${l.access === 'free' ? 'free' : ''}" title="${esc(l.how)}">${esc(l.label)}</span></li>`).join('')}</ul>${w.note ? `<p class="meta">${esc(w.note)}</p>` : ''}</details>`;
}

export function gameCard(g) {
  const p = g.prediction;
  const ven = g.venue ? [g.venue.name, [g.venue.city, g.venue.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : null;
  const s = p.sim;
  return `<article class="card" id="g${g.id}">
    <div class="row between wrap"><span class="meta">${ven ? esc(ven) : 'Arena not available'}${g.neutral ? ' · neutral site' : ''}</span>${statusChip(g)}</div>
    ${g.note ? `<div class="meta">${esc(g.note)}</div>` : ''}
    <div class="matchup">
      <div class="team"><div class="abbr ${p.winner === g.away.abbr ? 'winner-mark' : ''}">${g.away.abbr}${p.winner === g.away.abbr ? ' ✓' : ''}</div><div class="nm">${esc(g.away.name)}</div><div class="rec">${esc(g.away.record || '')} · away</div></div>
      <div class="score"><div class="lbl">Projected</div><div class="big">${p.projected.away}–${p.projected.home}</div></div>
      <div class="team right"><div class="abbr ${p.winner === g.home.abbr ? 'winner-mark' : ''}">${p.winner === g.home.abbr ? '✓ ' : ''}${g.home.abbr}</div><div class="nm">${esc(g.home.name)}</div><div class="rec">home · ${esc(g.home.record || '')}</div></div>
    </div>
    ${probBar(g, p)}
    <div class="conf"><span class="muted small">Confidence (calibrated win probability)</span><span class="v">${p.winner} ${pct(p.confidence)}</span>
      ${p.rare ? '<span class="chip flag">Rare 85%+ game</span>' : ''}${p.retro ? '<span class="chip flag">Computed after tip, not counted in record</span>' : ''}</div>
    <p class="meta">Most likely score range: ${g.away.abbr} ${s.awayScore.p25}–${s.awayScore.p75}, ${g.home.abbr} ${s.homeScore.p25}–${s.homeScore.p75} (middle 50% of simulations).</p>
    ${marketTable(g, p)}
    <details open><summary>The math</summary><ul class="analysis">${p.analysis.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>
    <details><summary>Spread &amp; total distributions</summary>
      ${histogram(s.margin.hist, { label: `${g.home.abbr} margin`, marker: p.market?.spread !== null && p.market?.spread !== undefined ? -p.market.spread : null, markerLabel: 'market line' })}
      <p class="meta">${g.home.abbr} margin: 10th–90th percentile ${s.margin.p10} to ${s.margin.p90}; OT in ${pct(s.otRate)} of simulations.</p>
      ${histogram(s.total.hist, { label: 'Total points', marker: p.market?.total ?? null, markerLabel: 'market total' })}
      <p class="meta">Total: 10th–90th percentile ${s.total.p10}–${s.total.p90}.</p>
    </details>
    ${books(p)}
    ${injuries(g, p)}
    ${consensus(g)}
    ${pulse(g)}
    ${watch(g)}
  </article>`;
}

export default function today(state) {
  if (!state.slate.length) return `<div class="empty"><p><b>No NBA games on this slate.</b></p><p class="small">Next refresh: tomorrow at 6:00 AM MST.</p></div>`;
  const games = [...state.slate].sort((a, b) => a.date.localeCompare(b.date));
  return `<h2>Today's slate · ${games.length} game${games.length > 1 ? 's' : ''}</h2>
    ${games.map(gameCard).join('')}
    <p class="footer-note">Predictions are analysis, not guarantees. Nothing in this app places a bet. 21+ only where legal. Gambling problem? Call 1-800-GAMBLER.</p>`;
}
