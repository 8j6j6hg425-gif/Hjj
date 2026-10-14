import { api } from '../api.js';
import { h, icon, timeAgo } from '../ui.js';
import { t } from '../i18n.js';
import { refreshMe } from '../app.js';

const ICON = { consent: '🛡️', episode: '🎬', like: '❤️', comment: '💬', proposal: '✨', share: '🔗', render: '⚠️' };

export async function render() {
  const items = await api('/api/notifications');
  api('/api/notifications/read', { method: 'POST' }).then(refreshMe).catch(() => {});
  return { el: h('div', { class: 'screen' },
    h('div', { class: 'subbar' }, h('a', { class: 'iconbtn', href: '/', 'aria-label': t('Back') }, icon('back')), h('div', { class: 'title' }, t('Activity'))),
    items.length ? h('div', null, ...items.map((n) => h('a', { class: 'list-item', href: n.link || '/', style: { background: n.read ? '' : 'rgba(245,197,66,.05)' } },
      h('span', { class: 'avatar', style: { width: '44px', height: '44px', fontSize: '20px', background: 'var(--elev3)' } }, ICON[n.kind] || '•'),
      h('div', { class: 'grow' }, h('div', { style: { whiteSpace: 'normal' } }, n.text, ' ', h('span', { class: 'faint' }, timeAgo(n.at)))))))
      : h('div', { class: 'pad center muted' }, t('Nothing yet. Consent approvals, new episodes, comments and sequel pitches show up here.'))) };
}
