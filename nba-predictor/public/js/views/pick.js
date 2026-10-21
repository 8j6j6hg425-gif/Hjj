import { esc, pct, ml, signed, fairML, tipTime } from '../fmt.js';
import { gameCard } from './today.js';

export default function pick(state) {
  const p = state.pick;
  if (!p) return '<div class="empty"><p><b>No Pick of the Day.</b></p><p class="small">There are no games with a published (pre-tip) prediction on this slate.</p></div>';
  const g = state.slate.find((x) => x.id === p.gameId);
  const edge = p.marketProbability !== null ? p.trueProbability - p.marketProbability : null;
  return `<h2>Pick of the Day</h2>
    <section class="card hero">
      <div class="muted small">Highest-probability moneyline play on the slate</div>
      <div class="p">${pct(p.trueProbability)}</div>
      <div class="who">${esc(p.teamName)} <span class="muted">${p.side === 'home' ? 'vs' : 'at'} ${esc(p.opponent)}</span></div>
      ${g ? `<div class="meta" style="margin-top:6px">${tipTime(g.date)}</div>` : ''}
      ${p.rare ? '<p><span class="chip flag">Rare: 85%+ games are uncommon. Treat with appropriate scepticism.</span></p>' : ''}
    </section>
    <section class="card">
      <div class="stats">
        <div class="stat"><div class="k">True probability (model)</div><div class="v">${pct(p.trueProbability)}</div><div class="small muted">fair price ${ml(fairML(p.trueProbability))}</div></div>
        <div class="stat"><div class="k">Market probability (no-vig)</div><div class="v">${p.marketProbability !== null ? pct(p.marketProbability) : '<span class="muted">n/a</span>'}</div><div class="small muted">${edge !== null ? `gap ${signed(edge * 100)} pts` : 'no line in feed'}</div></div>
        <div class="stat"><div class="k">Best market price</div><div class="v">${p.bestPrice ? ml(p.bestPrice.ml) : '<span class="muted">n/a</span>'}</div><div class="small muted">${p.bestPrice ? `${esc(p.bestPrice.book)} · break-even ${pct(p.breakEven)}` : ''}</div></div>
        <div class="stat"><div class="k">Model expected value</div><div class="v">${p.bestPrice ? `${p.bestPrice.ev >= 0 ? '+' : '−'}$${Math.abs(p.bestPrice.ev).toFixed(2)}` : '<span class="muted">n/a</span>'}</div><div class="small muted">per $100 at best price, if the model is right</div></div>
      </div>
      <h3 style="margin-top:14px">Why the model likes it</h3>
      <ul class="analysis">${p.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <p class="meta">"Highest probability" is not the same as "best value". A heavy favourite can be the most likely winner and still be priced above its true probability. Locked at the morning publish.</p>
    </section>
    ${g ? gameCard(g) : ''}
    <p class="footer-note">Analysis, not a guarantee. Nothing in this app places a bet.</p>`;
}
