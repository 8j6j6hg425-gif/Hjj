import { api, auth } from '../api.js';
import { h, icon, avatar, ringed, pickPhoto, toast, toastErr, sheet } from '../ui.js';
import { t, LANGS, getLang, setLang } from '../i18n.js';
import { state, refreshMe, navigate } from '../app.js';

export async function render() {
  const [projects, consents] = await Promise.all([api('/api/projects'), api('/api/me/consents')]);
  const created = projects.filter((p) => p.isOwner);
  const premieres = projects.reduce((n, p) => n + p.episodes.filter((e) => e.renderedAt).length, 0);
  const d = state.config?.director;
  const row = (ic, title, sub, attrs = {}) => h(attrs.href ? 'a' : 'button', { class: 'list-item', style: { width: '100%', textAlign: 'left' }, ...attrs }, h('span', { class: 'iconbtn' }, icon(ic)), h('div', { class: 'grow' }, h('b', null, title), sub ? h('small', null, sub) : null));
  const langSheet = () => {
    const s = sheet(t('Language'), h('div', { class: 'lang-list' }, ...Object.entries(LANGS).map(([code, l]) => h('button', { class: code === getLang() ? 'on' : '', onclick: async () => {
      await setLang(code); await api('/api/me', { method: 'PATCH', body: { lang: code } }).catch(() => {}); s.close(); navigate('/me', { replace: true });
    } }, l.native))));
  };
  return { el: h('div', { class: 'screen' },
    h('div', { class: 'profile-head' },
      ringed(avatar(state.me, { cls: 'big' }), 'seen'),
      h('div', { class: 'profile-stats' },
        h('div', null, h('b', null, created.length), h('span', null, t('movies'))),
        h('div', null, h('b', null, consents.filter((c) => c.status === 'approved').length), h('span', null, t('starring'))),
        h('div', null, h('b', null, premieres), h('span', null, t('premieres'))))),
    h('div', { class: 'profile-bio' }, h('b', null, state.me.name), h('div', { class: 'muted' }, `@${state.me.handle}`)),
    h('div', { class: 'btn-row', style: { padding: '0 16px 12px' } },
      h('button', { class: 'btn small', onclick: async () => { const a = await pickPhoto(); if (!a) return; try { await api('/api/me', { method: 'PATCH', body: { avatar: a } }); await refreshMe(); navigate('/me', { replace: true }); } catch (e) { toastErr(e); } } }, t('Edit photo')),
      h('a', { class: 'btn small', href: '/studio' }, t('My studio'))),
    h('div', { class: 'section-title' }, t('My consents')),
    consents.length ? h('div', null, ...consents.map((c) => h('a', { class: 'list-item', href: c.invitePath },
      h('span', { class: 'iconbtn' }, icon('shield')),
      h('div', { class: 'grow' }, h('b', null, `${c.characterName ? `${c.characterName} · ` : ''}${c.projectTitle || ''}`), h('small', null, c.status === 'approved' ? t('Approved {date} · {n} photos · tap to manage or revoke', { date: new Date(c.receipt.approvedAt).toLocaleDateString(), n: c.receipt.photos }) : t(c.status))),
      h('span', { class: `pill ${c.status === 'approved' ? 'ok' : 'bad'}` }, t(c.status)))))
      : h('div', { class: 'pad small muted', style: { paddingTop: 0 } }, t('When friends cast you and you approve, your consent receipts live here — revoke any time.')),
    h('div', { class: 'section-title' }, t('Settings')),
    row('dm', t('Language'), LANGS[getLang()].native, { onclick: langSheet }),
    row('sparkle', t(d?.label || 'Director'), d ? t(d.note) : ''),
    row('reels', t('Renderer'), `${t(state.config?.renderer || '')}`),
    row('mic', t('Voice notes'), state.config?.transcribe?.available ? t('Server transcription ready') : t(state.config?.transcribe?.reason || '')),
    row('download', t('MP4 export'), t(state.config?.mp4 || '')),
    row('shield', t('Data use & consent'), t('What we store and why'), { href: '/privacy' }),
    row('plus', t('Install the app'), t('iPhone: Share › Add to Home Screen'), { onclick: () => toast(t('In Safari: tap Share, then “Add to Home Screen”.')) }),
    row('user', t('Sign out on this device'), t('Your account is tied to this device'), { onclick: () => { if (confirm(t('Sign out? This device will lose access to this account.'))) { auth.token = null; state.me = null; navigate('/', { replace: true }); } } }),
    row('trash', t('Delete account'), t('Revokes all your consents and flags episodes you’re in'), { onclick: async () => {
      if (!confirm(t('Delete your account? All your consents are revoked immediately.'))) return;
      try { await api('/api/me', { method: 'DELETE' }); auth.token = null; state.me = null; navigate('/', { replace: true }); } catch (e) { toastErr(e); }
    } })) };
}
