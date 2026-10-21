import { stamp, dayLabel, esc } from './fmt.js';
import today from './views/today.js';
import pick from './views/pick.js';
import charts from './views/charts.js';
import teams from './views/teams.js';
import season from './views/season.js';
import method from './views/method.js';
import watch from './views/watch.js';
import game from './views/game.js';

const VIEWS = { today, watch, pick, charts, teams, season, method, game };
let current = null;
const API = document.querySelector('meta[name="api-base"]')?.content || '';
const view = document.getElementById('view');
let state = null;
let loadError = null;

async function load() {
  try {
    const res = await fetch(`${API}/api/state`, { cache: 'no-cache' });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    state = body;
    loadError = null;
  } catch (e) {
    loadError = e.message;
  }
}

function header() {
  const s = document.getElementById('stamp');
  const b = document.getElementById('banner');
  if (!state) { s.textContent = loadError ? 'Data unavailable' : 'Loading…'; return; }
  s.textContent = `${dayLabel(state.day)} · updated ${stamp(state.generatedAt)}`;
  b.innerHTML = state.fixture
    ? '<div class="banner"><b>Test mode.</b> This build is showing synthetic fixture data, not real NBA games.</div>'
    : loadError ? `<div class="banner">Couldn't reach the server (${esc(loadError)}). Showing the last data loaded.</div>` : '';
}

function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const v = VIEWS[name || 'today'] ? name || 'today' : 'today';
  current?.unmount?.();
  current = null;
  for (const a of document.querySelectorAll('.tabs a')) a.removeAttribute('aria-current');
  document.querySelector(`.tabs a[data-tab="${v === 'game' ? 'watch' : v}"]`)?.setAttribute('aria-current', 'page');
  header();
  if (!state) {
    view.innerHTML = loadError
      ? `<div class="empty"><p><b>No predictions available.</b></p><p class="small">${esc(loadError)}</p><p class="small">The data refresh runs every morning at 6:00 AM MST. If it failed, nothing is shown rather than guessing.</p></div>`
      : '<div class="empty">Loading…</div>';
    if (v === 'method') view.innerHTML = VIEWS.method(null);
    return;
  }
  view.innerHTML = VIEWS[v](state, arg);
  VIEWS[v].mount?.(view, state, arg);
  current = VIEWS[v];
  window.scrollTo(0, 0);
}

addEventListener('hashchange', route);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && !location.hash.startsWith('#/game/')) { await load(); route(); }
});

// Shared tooltip for charts: any element with data-tip.
const tip = document.getElementById('tip');
function showTip(e) {
  const t = e.target.closest?.('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.getAttribute('data-tip');
  tip.hidden = false;
  const x = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, e.clientX - tip.offsetWidth / 2));
  const y = Math.max(8, e.clientY - tip.offsetHeight - 14);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
document.addEventListener('pointermove', showTip);
document.addEventListener('pointerdown', showTip);
document.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

route();
await load();
route();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
