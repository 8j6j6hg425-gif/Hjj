import { esc, tipTime } from '../fmt.js';
import { getPrefs, setPrefs, SERVICE_NAMES, antennaLinks } from '../prefs.js';

const API = document.querySelector('meta[name="api-base"]')?.content || '';
let timer = null;
const live = {};

/** Buttons for one game, your services first; shared with Game Mode. */
export function watchButtons(g, prefs = getPrefs()) {
  const opts = g.watch?.options || [];
  if (!opts.length) return `<p class="meta">${esc(g.watch?.note || 'Broadcast listing not available at refresh.')}</p>`;
  const mine = [];
  const other = [];
  for (const o of opts) {
    let html;
    if (o.service === 'antenna') {
      const a = antennaLinks(prefs, o.network);
      const label = `${esc(o.network)} · Antenna${a.channel ? ` ch ${esc(a.channel)}` : ''}`;
      html = a.play
        ? `<a class="wbtn free" href="${esc(a.play)}"><span>▶ ${label}</span><small>FREE · plays your HDHomeRun tuner in VLC</small></a>`
        : `<div class="wbtn free static"><span>📡 ${label}</span><small>FREE over the air${a.channel ? ': tune your TV to this channel' : '. Set your channel in Watch settings'}</small></div>`;
    } else {
      html = `<a class="wbtn" href="${esc(o.url)}" target="_blank" rel="noopener"><span>▶ ${esc(o.name)}</span><small>${esc(o.network)} · ${esc(o.why)}</small></a>`;
    }
    // Free over-the-air options are always shown up front.
    (prefs.services[o.service] || o.service === 'antenna' ? mine : other).push(html);
  }
  return `${mine.length ? `<div class="wgrid">${mine.join('')}</div>` : '<p class="meta">None of your services carry this game.</p>'}
    ${other.length ? `<details class="wmore"><summary>Other ways to watch (${other.length})</summary><div class="wgrid">${other.join('')}</div></details>` : ''}`;
}

function scoreLine(g) {
  const l = live[g.id];
  if (l && l.state !== 'scheduled') {
    return `<div class="wscore num"><b>${l.away.abbr} ${l.away.score}</b> – <b>${l.home.score} ${l.home.abbr}</b> <span class="chip ${l.state === 'live' ? 'live' : ''}">${l.state === 'live' ? `Q${l.period > 4 ? `OT${l.period - 4}` : l.period} ${esc(l.clock || '')}` : 'Final'}</span></div>`;
  }
  if (g.status === 'final') return `<div class="wscore num"><b>${g.away.abbr} ${g.away.score}</b> – <b>${g.home.score} ${g.home.abbr}</b> <span class="chip">Final</span></div>`;
  return `<div class="wscore">${g.away.abbr} @ ${g.home.abbr} <span class="chip">${tipTime(g.date)}</span></div>`;
}

function card(g, prefs) {
  const p = g.prediction;
  return `<article class="card" data-game="${g.id}">
    <div class="row between wrap">${scoreLine(g)}<a class="gm-link" href="#/game/${g.id}">Game Mode ›</a></div>
    <p class="meta">${esc(g.away.name)} at ${esc(g.home.name)} · model: ${p.winner} ${(p.pWin * 100).toFixed(1)}%</p>
    ${watchButtons(g, prefs)}
  </article>`;
}

function settings(prefs) {
  return `<details class="card" id="wsettings"><summary>Watch settings: your services &amp; antenna</summary>
    <p class="meta">Pick the services you subscribe to. Buttons open each provider's official app or site, where you're already signed in. <b>Never enter your passwords in this app</b>; it doesn't ask for them or store them.</p>
    <div class="checks">${Object.entries(SERVICE_NAMES).map(([k, n]) => `<label><input type="checkbox" data-svc="${k}" ${prefs.services[k] ? 'checked' : ''}> ${n}</label>`).join('')}</div>
    ${prefs.services.netflix ? '<p class="meta">Netflix doesn\'t carry live NBA games this season, so it never appears as a watch option.</p>' : ''}
    <h3 style="margin-top:12px">Over-the-air channels</h3>
    <p class="meta">ABC and NBC national games are free with an antenna. Enter your local channel numbers (find them at the <a href="https://www.fcc.gov/media/engineering/dtvmaps" target="_blank" rel="noopener">FCC DTV Reception Maps</a>, by address).</p>
    <div class="chgrid">${['ABC', 'NBC', 'CBS', 'FOX'].map((n) => `<label>${n}<input inputmode="decimal" placeholder="e.g. 12.1" data-ch="${n}" value="${esc(prefs.channels[n])}"></label>`).join('')}</div>
    <label class="hdhr">HDHomeRun tuner address (optional)<input placeholder="e.g. 192.168.1.50" data-hdhr value="${esc(prefs.hdhr)}"></label>
    <p class="meta">With an HDHomeRun network tuner on your Wi-Fi, the antenna button plays the live channel in VLC on your iPhone.</p>
  </details>`;
}

async function poll(state, root) {
  const now = Date.now();
  const due = state.slate.filter((g) => g.status !== 'final' && Date.parse(g.date) - now < 15 * 60e3);
  await Promise.all(due.map(async (g) => {
    try {
      const r = await fetch(`${API}/api/live/${g.id}`, { cache: 'no-store' });
      if (r.ok) live[g.id] = await r.json();
    } catch { /* keep last */ }
  }));
  for (const g of due) {
    const el = root.querySelector(`[data-game="${g.id}"] .wscore`);
    if (el) el.outerHTML = scoreLine(g);
  }
}

export default function watch(state) {
  const prefs = getPrefs();
  const rank = (g) => (live[g.id]?.state === 'live' || g.status === 'live' ? 0 : g.status === 'final' ? 2 : 1);
  const games = [...state.slate].sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date));
  return `<div id="watch-root"><h2>Watch</h2>
    ${settings(prefs)}
    ${games.length ? games.map((g) => card(g, prefs)).join('') : '<div class="empty">No games on this slate.</div>'}
    <p class="footer-note">Links open the official Peacock, Prime Video, DIRECTV, ESPN and NBA apps or sites. Video plays there, under your own subscriptions; this app doesn't host or re-stream games.</p></div>`;
}

watch.mount = (view, state) => {
  const root = view.querySelector('#watch-root');
  const save = () => {
    const p = getPrefs();
    root.querySelectorAll('[data-svc]').forEach((c) => { p.services[c.dataset.svc] = c.checked; });
    root.querySelectorAll('[data-ch]').forEach((c) => { p.channels[c.dataset.ch] = c.value.trim(); });
    p.hdhr = root.querySelector('[data-hdhr]').value.trim();
    setPrefs(p);
    root.querySelectorAll('[data-game]').forEach((el) => {
      const g = state.slate.find((x) => x.id === el.dataset.game);
      el.outerHTML = card(g, p);
    });
  };
  root.querySelector('#wsettings').addEventListener('change', save);
  poll(state, root);
  timer = setInterval(() => poll(state, root), 30000);
};
watch.unmount = () => { clearInterval(timer); timer = null; };
