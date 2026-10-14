import { api, withAuth } from '../api.js';
import { h, icon, avatar, ringed, timeAgo, onDoubleTap, heartBurst, fmt, toastErr } from '../ui.js';
import { navigate, state } from '../app.js';
import { openComments, openShare, openContinue, openAbout } from './sheets.js';

export async function render() {
  const feed = await api('/api/feed');
  const top = h('header', { class: 'topbar' },
    h('div', { class: 'wordmark', role: 'heading', 'aria-level': '1' }, 'Pocket Premiere'),
    h('a', { class: 'iconbtn', href: '/activity', 'aria-label': 'Activity' }, icon('heart'), h('span', { class: 'badge', 'data-unread': '', hidden: !state.unread }, state.unread)),
    h('a', { class: 'iconbtn', href: '/studio?tab=chats', 'aria-label': 'Director chats' }, icon('dm')));

  const stories = h('div', { class: 'stories', role: 'list', 'aria-label': 'Your cast & friends' },
    h('a', { class: 'story', href: '/create', role: 'listitem' },
      h('span', { class: 'wrap' }, ringed(avatar(state.me), 'seen'), h('span', { class: 'plus' }, '+')),
      h('span', { class: 'name' }, 'Pitch')),
    ...feed.people.map((p) => h('a', { class: 'story', href: `/p/${p.projectId}`, role: 'listitem' }, ringed(avatar(p, { photo: p.photo })), h('span', { class: 'name' }, p.name))));

  const posts = feed.episodes.map((ep) => post(ep));
  const empty = !posts.length ? h('div', { class: 'pad stack' },
    h('div', { class: 'card stack', style: { background: 'radial-gradient(120% 100% at 0% 0%, rgba(229,56,59,.25), transparent 60%), #0e0e0e' } },
      h('div', { style: { fontFamily: 'var(--display)', fontSize: '34px', lineHeight: 1 } }, 'Tonight\'s premiere is yours'),
      h('p', { class: 'muted', style: { margin: 0 } }, 'Pitch a movie idea by talking or typing. The Director interviews you, writes the episodes, and you cast your friends — each one approves their own face by text.'),
      h('ol', { class: 'muted', style: { margin: 0, paddingLeft: '18px', lineHeight: 1.7 } },
        h('li', null, h('b', { style: { color: 'var(--text)' } }, 'Dream'), ' — pitch your idea'),
        h('li', null, h('b', { style: { color: 'var(--text)' } }, 'Direct'), ' — answer 7 quick questions'),
        h('li', null, h('b', { style: { color: 'var(--text)' } }, 'Cast'), ' — friends approve by text'),
        h('li', null, h('b', { style: { color: 'var(--text)' } }, 'Premiere'), ' — 90-second episodes'),
        h('li', null, h('b', { style: { color: 'var(--text)' } }, 'Share'), ' — only when everyone in it says yes')),
      h('a', { class: 'btn primary block', href: '/create' }, icon('plus'), 'Pitch your movie'))) : null;

  const el = h('main', { class: 'screen' }, top, stories, empty, ...posts);
  return { el };
}

export function post(ep) {
  const media = h('div', { class: 'post-media', role: 'button', 'aria-label': `Play ${ep.seriesTitle} episode ${ep.number}` },
    ep.poster ? h('img', { src: withAuth(ep.poster), alt: '', loading: 'lazy' }) : h('div', { class: 'skeleton', style: { position: 'absolute', inset: 0 } }),
    icon('reels', 'play-badge'),
    h('span', { class: 'ep-chip' }, `Ep ${ep.number} · ${ep.title || ''}`));
  const likeBtn = h('button', { class: `iconbtn${ep.liked ? ' liked' : ''}`, 'aria-label': ep.liked ? 'Unlike' : 'Like', 'aria-pressed': String(ep.liked) }, icon(ep.liked ? 'heartFill' : 'heart'));
  const likes = h('div', { class: 'likes' }, `${fmt(ep.likes)} like${ep.likes === 1 ? '' : 's'}`);
  const commentsLink = h('button', { class: 'more' }, ep.comments ? `View all ${ep.comments} comment${ep.comments === 1 ? '' : 's'}` : 'Add a comment…');
  const reactLine = () => Object.entries(ep.reactions || {}).map(([e, n]) => `${e} ${n}`).join('  ');
  const reactions = h('div', { class: 'small muted', style: { marginTop: '2px' } }, reactLine());

  const sync = () => {
    likeBtn.classList.toggle('liked', ep.liked);
    likeBtn.replaceChildren(icon(ep.liked ? 'heartFill' : 'heart'));
    likeBtn.setAttribute('aria-pressed', String(ep.liked));
    likes.textContent = `${fmt(ep.likes)} like${ep.likes === 1 ? '' : 's'}`;
    commentsLink.textContent = ep.comments ? `View all ${ep.comments} comment${ep.comments === 1 ? '' : 's'}` : 'Add a comment…';
    reactions.textContent = reactLine();
  };
  const toggleLike = async (forceOn) => {
    if (forceOn && ep.liked) return;
    try { const r = await api(`/api/episodes/${ep.id}/like`, { method: 'POST' }); ep.liked = r.liked; ep.likes = r.likes; sync(); } catch (e) { toastErr(e); }
  };
  likeBtn.addEventListener('click', () => toggleLike());
  onDoubleTap(media, () => { heartBurst(media); toggleLike(true); }, () => navigate(`/watch/${ep.id}`));
  commentsLink.addEventListener('click', () => openComments(ep, sync));

  return h('article', { class: 'post' },
    h('div', { class: 'post-head' },
      ringed(avatar(ep.owner, { size: 32 })),
      h('a', { class: 'who', href: `/p/${ep.projectId}` }, h('b', null, ep.seriesTitle), h('small', null, `${ep.genre} · by ${ep.owner?.handle}`)),
      h('button', { class: 'iconbtn', 'aria-label': 'About this episode', onclick: () => openAbout(ep) }, icon('more'))),
    media,
    ep.flagged ? h('div', { class: 'notice red', style: { margin: '8px 12px 0' } }, 'Flagged: a cast member revoked consent. Their face no longer appears, and sharing is off.') : null,
    h('div', { class: 'post-actions' },
      likeBtn,
      h('button', { class: 'iconbtn', 'aria-label': 'Comments', onclick: () => openComments(ep, sync) }, icon('comment')),
      h('button', { class: 'iconbtn', 'aria-label': 'Share', onclick: () => openShare(ep, (u) => Object.assign(ep, u)) }, icon('send')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'iconbtn', 'aria-label': 'Continue the story', onclick: () => openContinue(ep) }, icon('stitch'))),
    h('div', { class: 'post-body' }, likes, reactions,
      h('div', { class: 'caption' }, h('b', null, ep.owner?.handle), ep.synopsis),
      ep.share && ep.share.total ? h('div', { class: 'small', style: { color: ep.share.unanimous ? 'var(--ok)' : 'var(--gold)', marginTop: '4px' } }, ep.share.unanimous ? '✓ Everyone approved sharing' : `🔒 ${ep.share.approved} of ${ep.share.total} approved sharing`) : null,
      commentsLink,
      h('time', null, timeAgo(ep.renderedAt || ep.publishedAt))));
}
