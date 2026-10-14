// Studio: your projects grid + Director chats (the "DM inbox").
import { api, withAuth } from '../api.js';
import { h, icon, avatar, timeAgo } from '../ui.js';
import { state } from '../app.js';

export async function render() {
  const projects = await api('/api/projects');
  let tab = new URLSearchParams(location.search).get('tab') || 'projects';
  const body = h('div');
  const seg = h('div', { class: 'seg' });
  const draw = () => {
    seg.replaceChildren(
      h('button', { class: tab === 'projects' ? 'on' : '', onclick: () => { tab = 'projects'; history.replaceState({}, '', '/studio'); draw(); } }, 'Projects'),
      h('button', { class: tab === 'chats' ? 'on' : '', onclick: () => { tab = 'chats'; history.replaceState({}, '', '/studio?tab=chats'); draw(); } }, 'Director chats'));
    if (!projects.length) {
      body.replaceChildren(h('div', { class: 'pad stack center' }, h('p', { class: 'muted' }, 'No projects yet.'), h('a', { class: 'btn primary', href: '/create' }, 'Pitch your first movie')));
      return;
    }
    if (tab === 'chats') {
      body.replaceChildren(...projects.filter((p) => p.isOwner).map((p) => {
        const last = p.interview.messages[p.interview.messages.length - 1];
        return h('a', { class: 'list-item', href: `/director/${p.id}` }, avatar({ name: 'The Director' }, { size: 52 }),
          h('div', { class: 'grow' }, h('b', null, p.title), h('small', null, `${last?.from === 'user' ? 'You: ' : ''}${last?.text?.split('\n')[0] || ''} · ${timeAgo(p.updatedAt)}`)),
          p.status === 'writing' ? h('span', { class: 'pill warn' }, 'writing') : null);
      }));
      return;
    }
    body.replaceChildren(h('div', { class: 'grid' }, ...projects.map((p) => {
      const ready = p.episodes.find((e) => e.status === 'ready');
      return h('a', { class: 'tile', href: p.series ? `/p/${p.id}` : `/director/${p.id}` },
        ready?.poster ? h('img', { src: withAuth(ready.poster), alt: '' }) : h('div', { class: 'state' }, h('div', null, h('b', null, p.title), p.status === 'interview' ? 'In the Director\'s chair' : p.status === 'writing' ? 'Writing…' : `${p.episodes.length} episode${p.episodes.length === 1 ? '' : 's'}`)),
        h('span', { class: 'lbl' }, p.isOwner ? '' : '★ ', p.title));
    })));
  };
  draw();
  const el = h('main', { class: 'screen' },
    h('header', { class: 'topbar' }, h('div', { class: 'title', style: { fontSize: '20px' } }, 'Studio'), h('a', { class: 'iconbtn', href: '/create', 'aria-label': 'New project' }, icon('plus'))),
    h('div', { class: 'small muted', style: { padding: '0 16px 8px' } }, `${projects.filter((p) => p.isOwner).length} created · ${projects.filter((p) => !p.isOwner).length} starring in`),
    seg, body);
  void state;
  return { el };
}
