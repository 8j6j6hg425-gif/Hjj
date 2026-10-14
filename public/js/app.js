// App shell. The Instagram-style frame is persistent: header, stories row (cast
// bubbles), render-progress banner and floating bottom nav stay on screen across
// the ENTIRE app — wizard, Director chat, premieres, consent and sharing all
// render inside it. Screens only fill the body.
import { api, auth } from './api.js';
import { h, icon, avatar, ringed, sheet, toast, toastErr, setKids } from './ui.js';
import { t, setLang, getLang, detectLang, LANGS, shortLang } from './i18n.js';

const app = document.getElementById('app');
export const state = { me: null, config: null, unread: 0 };

const ROUTES = [
  [/^\/$/, () => import('./screens/home.js'), 'home'],
  [/^\/reels$/, () => import('./screens/reels.js'), 'reels'],
  [/^\/watch\/([\w-]+)$/, () => import('./screens/reels.js'), 'reels'],
  [/^\/new$/, () => import('./screens/wizard.js'), 'create'],
  [/^\/new\/([\w-]+)\/(cast|style|idea)$/, () => import('./screens/wizard.js'), 'create'],
  [/^\/director\/([\w-]+)$/, () => import('./screens/director.js'), 'create'],
  [/^\/p\/([\w-]+)$/, () => import('./screens/project.js'), 'studio'],
  [/^\/studio$/, () => import('./screens/studio.js'), 'studio'],
  [/^\/activity$/, () => import('./screens/activity.js'), 'home'],
  [/^\/me$/, () => import('./screens/me.js'), 'me'],
  [/^\/privacy$/, () => import('./screens/privacy.js'), 'me', true],
  [/^\/i\/([\w-]+)$/, () => import('./screens/invite.js'), null, true],
  [/^\/e\/([\w-]+)$/, () => import('./screens/shared.js'), null, true],
];

let current = null;
let renderSeq = 0;

export function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path);
  render();
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || a.hasAttribute('download') || e.metaKey || e.ctrlKey) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.preventDefault();
  if (url.pathname + url.search === location.pathname + location.search) return;
  navigate(url.pathname + url.search);
});
window.addEventListener('popstate', () => render());

// ── shell pieces ──
const head = h('header', { class: 'shell-head' });
const stories = h('div', { class: 'shell-stories', role: 'list', 'aria-label': t('Cast & friends') });
const banner = h('div', { class: 'render-banner', hidden: true, role: 'status', 'aria-live': 'polite' });
const body = h('main', { class: 'shell-body' });
const nav = h('nav', { class: 'floating-nav', 'aria-label': 'Main' });

function drawHead() {
  setKids(head,
    h('a', { class: 'wordmark', href: '/', 'aria-label': 'Pocket Premiere home' }, 'Pocket Premiere'),
    h('button', { class: 'lang-btn', 'aria-label': t('Language'), onclick: openLanguage }, shortLang()),
    state.me ? h('a', { class: 'iconbtn', href: '/activity', 'aria-label': t('Activity') }, icon('heart'), h('span', { class: 'badge', 'data-unread': '', hidden: !state.unread }, state.unread)) : null,
    state.me ? h('a', { class: 'iconbtn', href: '/studio?tab=chats', 'aria-label': t('Director chats') }, icon('dm')) : null);
}

function drawNav(active) {
  const link = (href, name, ic, label) => h('a', { href: state.me ? href : '/', class: active === name ? 'active' : '', 'aria-label': label }, ic);
  setKids(nav,
    link('/', 'home', icon(active === 'home' ? 'homeFill' : 'home'), t('Home')),
    link('/studio', 'studio', icon('studio'), t('Studio')),
    h('a', { href: state.me ? '/new' : '/', class: `create${active === 'create' ? ' active' : ''}`, 'aria-label': t('New movie') }, icon('plus')),
    link('/reels', 'reels', icon('reels'), t('Premieres')),
    link('/me', 'me', state.me ? avatar(state.me) : icon('user'), t('Profile')));
}

const RING = { approved: '', pending: 'pending', revoked: 'revoked', friend: '', invited: 'pending' };
export async function drawStories(ctx) {
  // ctx: { projectId } | { people, title } (logged-out pages) | undefined (global)
  let people = [], first = null, label = null;
  try {
    if (ctx?.people) { people = ctx.people; label = ctx.title; }
    else if (state.me) {
      const r = await api(`/api/stories${ctx?.projectId ? `?project=${ctx.projectId}` : ''}`);
      people = r.people; label = r.project?.title || null;
      first = ctx?.projectId
        ? (ctx.isOwner !== false ? h('a', { class: 'story', href: `/new/${ctx.projectId}/cast`, role: 'listitem' }, h('span', { class: 'wrap' }, ringed(avatar({ name: '+' }), 'seen'), h('span', { class: 'plus' }, '+')), h('span', { class: 'name' }, t('Add cast'))) : null)
        : h('a', { class: 'story', href: '/new', role: 'listitem' }, h('span', { class: 'wrap' }, ringed(avatar(state.me), 'seen'), h('span', { class: 'plus' }, '+')), h('span', { class: 'name' }, t('Your movie')));
    } else {
      first = h('a', { class: 'story', href: '/', role: 'listitem' }, h('span', { class: 'wrap' }, ringed(avatar({ name: '★' }), 'seen'), h('span', { class: 'plus' }, '+')), h('span', { class: 'name' }, t('Join')));
    }
  } catch { /* stories are decoration — never block the screen */ }
  setKids(stories,
    first,
    ...people.map((p) => h(p.projectId && state.me ? 'a' : 'span', { class: 'story', role: 'listitem', href: p.projectId && state.me ? `/p/${p.projectId}${ctx?.projectId ? '?tab=cast' : ''}` : undefined },
      ringed(avatar(p, { photo: p.avatar }), RING[p.state] ?? ''),
      h('span', { class: 'name' }, p.name),
      p.character ? h('span', { class: 'sub' }, p.character) : p.state === 'pending' ? h('span', { class: 'sub' }, t('pending')) : null)),
  );
  void label;
}

// ── render-progress banner (auto-started renders) ──
let bannerTimer = null;
async function pollRenders() {
  clearTimeout(bannerTimer);
  if (!state.me) { banner.hidden = true; return; }
  let jobs = [];
  try { jobs = (await api('/api/renders')).jobs; } catch { /* offline */ }
  const failed = jobs.find((j) => j.status === 'failed');
  const active = jobs.find((j) => j.status === 'running') || jobs.find((j) => j.status === 'queued');
  if (failed) {
    banner.hidden = false;
    banner.className = 'render-banner failed';
    setKids(banner, h('span', null, '⚠️'),
      h('div', { class: 'grow' }, h('b', null, t('Render failed: {title} · Ep {n}', { title: failed.title, n: failed.number })), h('small', null, failed.error)),
      h('button', { class: 'btn small primary', onclick: async () => { try { await api(`/api/episodes/${failed.episodeId}/render`, { method: 'POST' }); pollRenders(); } catch (e) { toastErr(e); } } }, t('Retry')),
      h('button', { class: 'iconbtn', 'aria-label': t('Dismiss'), onclick: async () => { await api(`/api/jobs/${failed.id}/dismiss`, { method: 'POST' }).catch(() => {}); pollRenders(); } }, icon('close')));
  } else if (active) {
    banner.hidden = false;
    banner.className = 'render-banner';
    const queued = jobs.filter((j) => j.status !== 'failed').length;
    setKids(banner, h('span', { class: 'spin' }),
      h('a', { class: 'grow', href: `/p/${active.projectId}` },
        h('b', null, t('Rendering {title} · Ep {n} of {total}', { title: active.title || '', n: active.number, total: active.total || '?' })),
        h('small', null, `${active.status === 'queued' ? t('Queued') : t(active.step?.label || 'Starting')}${active.step?.detail && active.step.key === 'art' ? ` ${active.step.detail}` : ''} · ${active.progress}%${queued > 1 ? ` · ${t('{n} in queue', { n: queued })}` : ''}`),
        h('div', { class: 'bar' }, h('i', { style: { width: `${active.progress}%` } }))));
  } else {
    if (!banner.hidden) document.dispatchEvent(new CustomEvent('pp:renders-idle'));
    banner.hidden = true;
  }
  document.dispatchEvent(new CustomEvent('pp:renders', { detail: jobs }));
  bannerTimer = setTimeout(pollRenders, jobs.length ? 1200 : 6000);
}
export const kickRenders = () => pollRenders();

function openLanguage() {
  const s = sheet(t('Language'), h('div', { class: 'stack' },
    h('p', { class: 'muted', style: { margin: 0 } }, t('The app, the Director, character voices and voice input all follow your language.')),
    h('div', { class: 'lang-list' }, ...Object.entries(LANGS).map(([code, l]) => h('button', { class: code === getLang() ? 'on' : '', onclick: async () => {
      await setLang(code);
      if (state.me) api('/api/me', { method: 'PATCH', body: { lang: code } }).catch(() => {});
      s.close();
      render();
    } }, l.native, h('small', null, code === 'yue' ? 'Cantonese' : code === 'zh' ? 'Mandarin' : code.toUpperCase()))))));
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
  const seq = ++renderSeq;
  const path = location.pathname;
  const match = ROUTES.map(([re, load, tab, open]) => ({ m: path.match(re), load, tab, open })).find((r) => r.m);
  current?.cleanup?.();
  current = null;
  document.querySelectorAll('.sheet,.sheet-backdrop').forEach((n) => n.remove());
  if (!match) { navigate('/', { replace: true }); return; }
  drawHead();
  drawNav(match.tab);
  if (!app.contains(head)) app.replaceChildren(head, stories, banner, body, nav);
  let view;
  try {
    if (!match.open && !state.me) {
      const mod = await import('./screens/onboarding.js');
      view = await mod.render({ done: async () => { await refreshMe(); if (state.me?.lang && state.me.lang !== getLang()) await setLang(state.me.lang); render(); pollRenders(); } });
    } else {
      const mod = await match.load();
      view = await mod.render({ params: match.m.slice(1), path, state });
    }
  } catch (e) {
    console.error(e);
    view = { el: h('div', { class: 'screen' }, h('div', { class: 'pad' }, h('div', { class: 'notice red' }, e.message || t('Something went wrong.')), h('a', { class: 'btn block', href: '/', style: { marginTop: '12px' } }, t('Home')))) };
    if (e.status) toastErr(e);
  }
  if (seq !== renderSeq) { view.cleanup?.(); return; }
  current = view;
  body.replaceChildren(view.el);
  drawStories(view.stories);
  view.mounted?.();
}

async function boot() {
  await setLang(detectLang());
  try { state.config = await api('/api/config'); } catch { state.config = null; }
  if (auth.token) await refreshMe();
  if (state.me?.lang && state.me.lang !== getLang()) await setLang(state.me.lang);
  render();
  pollRenders();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
  setInterval(() => state.me && refreshMe(), 30000);
}
boot();

export { toast };
