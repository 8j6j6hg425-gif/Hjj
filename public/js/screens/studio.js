// Studio: your movies + Director chats (the "DM inbox").
import { api, withAuth } from '../api.js';
import { h, setKids, icon, avatar, timeAgo } from '../ui.js';
import { t } from '../i18n.js';

export async function render() {
  const projects = await api('/api/projects');
  let tab = new URLSearchParams(location.search).get('tab') || 'projects';
  const body = h('div');
  const seg = h('div', { class: 'seg' });
  const link = (p) => (p.series ? `/p/${p.id}` : p.interview ? `/director/${p.id}` : `/new/${p.id}/${p.current === 'generate' ? 'idea' : p.current}`);
  const draw = () => {
    seg.replaceChildren(
      h('button', { class: tab === 'projects' ? 'on' : '', onclick: () => { tab = 'projects'; history.replaceState({}, '', '/studio'); draw(); } }, t('Movies')),
      h('button', { class: tab === 'chats' ? 'on' : '', onclick: () => { tab = 'chats'; history.replaceState({}, '', '/studio?tab=chats'); draw(); } }, t('Director chats')));
    if (!projects.length) { setKids(body, h('div', { class: 'pad stack center' }, h('p', { class: 'muted' }, t('No movies yet.')), h('a', { class: 'btn primary', href: '/new' }, t('Start your movie')))); return; }
    if (tab === 'chats') {
      setKids(body, ...projects.filter((p) => p.isOwner && p.interview).map((p) => {
        const last = p.interview.messages[p.interview.messages.length - 1];
        return h('a', { class: 'list-item', href: `/director/${p.id}` }, avatar({ name: 'The Director' }, { size: 52 }),
          h('div', { class: 'grow' }, h('b', null, p.title || t('Untitled movie')), h('small', null, `${last?.from === 'user' ? `${t('You')}: ` : ''}${last?.text?.split('\n')[0] || ''} · ${timeAgo(p.updatedAt)}`)),
          p.status === 'writing' ? h('span', { class: 'pill warn' }, t('writing')) : null);
      }));
      return;
    }
    setKids(body, h('div', { class: 'grid' }, ...projects.map((p) => {
      const ready = p.episodes.find((e) => e.renderedAt);
      return h('a', { class: 'tile', href: link(p) },
        ready?.poster ? h('img', { src: withAuth(ready.poster), alt: '' }) : h('div', { class: 'state' }, h('div', null, h('b', null, p.title || t('Untitled movie')), t('Step {n} of 6', { n: ['cast', 'style', 'idea', 'generate', 'premiere', 'share'].indexOf(p.current) + 1 }))),
        h('span', { class: 'lbl' }, p.isOwner ? '' : '★ ', p.title || ''));
    })));
  };
  draw();
  return { el: h('div', { class: 'screen' },
    h('div', { class: 'subbar' }, h('div', { class: 'title' }, t('Studio'), h('span', { class: 'sub' }, t('{a} created · {b} starring in', { a: projects.filter((p) => p.isOwner).length, b: projects.filter((p) => !p.isOwner).length }))), h('a', { class: 'iconbtn', href: '/new', 'aria-label': t('New movie') }, icon('plus'))),
    seg, body) };
}
