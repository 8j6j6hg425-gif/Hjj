// App shell: router, bottom tab bar, session bootstrap.
import { api, auth } from './api.js';
import { h, icon, avatar, toastErr } from './ui.js';

const app = document.getElementById('app');
export const state = { me: null, config: null, unread: 0 };

const ROUTES = [
  [/^\/$/, () => import('./screens/home.js'), 'home'],
  [/^\/reels$/, () => import('./screens/reels.js'), 'reels'],
  [/^\/watch\/([\w-]+)$/, () => import('./screens/reels.js'), 'reels'],
  [/^\/create$/, () => import('./screens/create.js'), 'create'],
  [/^\/director\/([\w-]+)$/, () => import('./screens/director.js'), null],
  [/^\/p\/([\w-]+)$/, () => import('./screens/project.js'), 'studio'],
  [/^\/studio$/, () => import('./screens/studio.js'), 'studio'],
  [/^\/activity$/, () => import('./screens/activity.js'), 'home'],
  [/^\/me$/, () => import('./screens/me.js'), 'me'],
  [/^\/privacy$/, () => import('./screens/privacy.js'), 'me', true],
  [/^\/i\/([\w-]+)$/, () => import('./screens/invite.js'), null, true],
  [/^\/e\/([\w-]+)$/, () => import('./screens/shared.js'), null, true],
];

let current = null;

export function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path);
  render();
}
export const back = (fallback = '/') => (history.length > 1 && document.referrer !== '' ? history.back() : navigate(fallback, { replace: true }));

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || a.hasAttribute('download') || e.metaKey || e.ctrlKey) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.preventDefault();
  navigate(url.pathname + url.search);
});
window.addEventListener('popstate', () => render());

function tabbar(active, onVideo) {
  const tab = (href, name, label, filled) => h('a', { href, class: active === name ? 'active' : '', 'aria-label': label }, icon(active === name && filled ? filled : name === 'home' ? 'home' : name));
  return h('nav', { class: `tabbar${onVideo ? ' on-video' : ''}`, 'aria-label': 'Main' },
    tab('/', 'home', 'Home', 'homeFill'),
    h('a', { href: '/studio', class: active === 'studio' ? 'active' : '', 'aria-label': 'Studio' }, icon('studio')),
    h('a', { href: '/create', class: active === 'create' ? 'active' : '', 'aria-label': 'Pitch a movie' }, icon('plus')),
    h('a', { href: '/reels', class: active === 'reels' ? 'active' : '', 'aria-label': 'Premieres' }, icon('reels')),
    h('a', { href: '/me', class: active === 'me' ? 'active' : '', 'aria-label': 'Profile' }, avatar(state.me)));
}

export async function refreshMe() {
  try {
    const r = await api('/api/me');
    state.me = r.user; state.unread = r.unread;
  } catch (e) {
    if (e.status === 401) { auth.token = null; state.me = null; }
  }
  document.querySelectorAll('[data-unread]').forEach((el) => { el.textContent = state.unread; el.hidden = !state.unread; });
}

async function render() {
  const path = location.pathname;
  const match = ROUTES.map(([re, load, tab, open]) => ({ m: path.match(re), load, tab, open })).find((r) => r.m);
  current?.cleanup?.();
  current = null;
  document.querySelectorAll('.sheet,.sheet-backdrop').forEach((n) => n.remove());
  if (!match) { navigate('/', { replace: true }); return; }
  if (!match.open && !state.me) {
    const mod = await import('./screens/onboarding.js');
    const view = await mod.render({ done: async () => { await refreshMe(); render(); } });
    app.replaceChildren(view.el);
    return;
  }
  try {
    const mod = await match.load();
    const view = await mod.render({ params: match.m.slice(1), path, state });
    if (location.pathname !== path) { view.cleanup?.(); return; }
    current = view;
    const children = [view.el];
    if (view.tabs !== false && state.me) children.push(tabbar(match.tab, view.onVideo));
    app.replaceChildren(...children);
    view.mounted?.();
  } catch (e) {
    console.error(e);
    app.replaceChildren(h('div', { class: 'screen pad' },
      h('div', { class: 'topbar' }, h('a', { class: 'iconbtn', href: '/', 'aria-label': 'Home' }, icon('back')), h('div', { class: 'title' }, 'Hmm')),
      h('div', { class: 'notice red' }, e.message || 'Something went wrong.')), state.me ? tabbar(match.tab) : '');
    if (e.status) toastErr(e);
  }
}

async function boot() {
  try { state.config = await api('/api/config'); } catch { state.config = null; }
  if (auth.token) await refreshMe();
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
  setInterval(() => state.me && refreshMe(), 30000);
}
boot();
