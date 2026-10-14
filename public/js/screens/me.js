import { api, auth } from '../api.js';
import { h, icon, avatar, ringed, pickPhoto, toast, toastErr } from '../ui.js';
import { state, refreshMe, navigate } from '../app.js';

export async function render() {
  const [projects, consents] = await Promise.all([api('/api/projects'), api('/api/me/consents')]);
  const created = projects.filter((p) => p.isOwner);
  const premieres = projects.reduce((n, p) => n + p.episodes.filter((e) => e.status === 'ready').length, 0);
  const d = state.config?.director;
  const row = (ic, title, sub, attrs = {}) => h(attrs.href ? 'a' : 'button', { class: 'list-item', style: { width: '100%', textAlign: 'left' }, ...attrs }, h('span', { class: 'iconbtn' }, icon(ic)), h('div', { class: 'grow' }, h('b', null, title), sub ? h('small', null, sub) : null));
  const el = h('main', { class: 'screen' },
    h('header', { class: 'topbar' }, h('div', { class: 'title', style: { fontSize: '20px' } }, state.me.handle), h('a', { class: 'iconbtn', href: '/create', 'aria-label': 'New project' }, icon('plus'))),
    h('div', { class: 'profile-head' },
      ringed(avatar(state.me, { cls: 'big' }), 'seen'),
      h('div', { class: 'profile-stats' },
        h('div', null, h('b', null, created.length), h('span', null, 'movies')),
        h('div', null, h('b', null, consents.filter((c) => c.status === 'approved').length), h('span', null, 'starring')),
        h('div', null, h('b', null, premieres), h('span', null, 'premieres')))),
    h('div', { class: 'profile-bio' }, h('b', null, state.me.name), h('div', { class: 'muted' }, 'Pocket Premiere studio')),
    h('div', { class: 'btn-row', style: { padding: '0 16px 12px' } },
      h('button', { class: 'btn small', onclick: async () => { const a = await pickPhoto(); if (!a) return; try { await api('/api/me', { method: 'PATCH', body: { avatar: a } }); await refreshMe(); navigate('/me', { replace: true }); } catch (e) { toastErr(e); } } }, 'Edit photo'),
      h('a', { class: 'btn small', href: '/studio' }, 'My studio')),
    h('div', { class: 'section-title' }, 'My consents'),
    consents.length ? h('div', null, ...consents.map((c) => h('a', { class: 'list-item', href: c.invitePath },
      h('span', { class: 'iconbtn' }, icon('shield')),
      h('div', { class: 'grow' }, h('b', null, `${c.characterName} in ${c.projectTitle}`), h('small', null, c.status === 'approved' ? `Approved ${new Date(c.receipt.approvedAt).toLocaleDateString()} · tap to manage or revoke` : c.status)),
      h('span', { class: `pill ${c.status === 'approved' ? 'ok' : 'bad'}` }, c.status))))
      : h('div', { class: 'pad small muted', style: { paddingTop: 0 } }, 'When friends cast you and you approve, your consent receipts live here — revoke any time.'),
    h('div', { class: 'section-title' }, 'Settings'),
    row('sparkle', d?.label || 'Director', d?.note),
    row('reels', 'Renderer', `${state.config?.renderer || ''} · ${state.config?.sceneArt || ''}`),
    row('download', 'MP4 export', state.config?.mp4),
    row('shield', 'Data use & consent', 'What we store and why', { href: '/privacy' }),
    row('plus', 'Install the app', 'iPhone: Share › Add to Home Screen', { onclick: () => toast('In Safari: tap Share, then “Add to Home Screen”.') }),
    row('user', 'Sign out on this device', 'Your account is tied to this device — save nothing you can\'t lose', { onclick: () => { if (confirm('Sign out? This device will lose access to this account.')) { auth.token = null; state.me = null; navigate('/', { replace: true }); } } }),
    row('trash', 'Delete account', 'Revokes all your consents and flags episodes you\'re in', { onclick: async () => {
      if (!confirm('Delete your account? All your consents are revoked immediately.')) return;
      try { await api('/api/me', { method: 'DELETE' }); auth.token = null; state.me = null; navigate('/', { replace: true }); } catch (e) { toastErr(e); }
    } }));
  return { el };
}
