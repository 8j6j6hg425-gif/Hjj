// Home feed (inside the persistent shell: header, stories row and nav come from app.js).
import { api, withAuth } from '../api.js';
import { h, icon, avatar, ringed, timeAgo, onDoubleTap, heartBurst, fmt, toastErr } from '../ui.js';
import { t } from '../i18n.js';
import { navigate } from '../app.js';
import { openComments, openShare, openContinue, openAbout } from './sheets.js';
import { styleLabel } from './wizard.js';

export async function render() {
  const feed = await api('/api/feed');
  const posts = feed.episodes.filter((e) => e.renderedAt).map((ep) => post(ep));
  const step = (n, title, sub) => h('li', null, h('b', { style: { color: 'var(--text)' } }, `${n}. ${t(title)}`), ` — ${t(sub)}`);
  const empty = !posts.length ? h('div', { class: 'pad stack' },
    h('div', { class: 'card stack', style: { background: 'radial-gradient(120% 100% at 0% 0%, rgba(229,56,59,.25), transparent 60%), #0e0e0e' } },
      h('div', { style: { fontFamily: 'var(--display)', fontSize: '34px', lineHeight: 1 } }, t('Tonight’s premiere is yours')),
      h('ol', { class: 'muted', style: { margin: 0, paddingLeft: 0, listStyle: 'none', lineHeight: 1.8 } },
        step(1, 'Cast', 'invite friends; they approve by text'),
        step(2, 'Style', 'horror, sci-fi, space, comedy, mystery or drama'),
        step(3, 'Idea', 'talk or type it'),
        step(4, 'Generate', 'the Director writes the whole movie'),
        step(5, 'Premiere', '90-second episodes render automatically'),
        step(6, 'Share', 'only when everyone in it says yes')),
      h('a', { class: 'btn primary block', href: '/new' }, icon('plus'), t('Start your movie')))) : null;
  return { el: h('div', { class: 'screen' }, empty, ...posts) };
}

export function post(ep) {
  const media = h('div', { class: 'post-media', role: 'button', 'aria-label': t('Play {title} episode {n}', { title: ep.seriesTitle, n: ep.number }) },
    ep.poster ? h('img', { src: withAuth(ep.poster), alt: '', loading: 'lazy' }) : h('div', { class: 'skeleton', style: { position: 'absolute', inset: 0 } }),
    icon('reels', 'play-badge'),
    h('span', { class: 'ep-chip' }, `Ep ${ep.number} · ${ep.title || ''}`));
  const likeBtn = h('button', { class: `iconbtn${ep.liked ? ' liked' : ''}`, 'aria-label': t('Like'), 'aria-pressed': String(ep.liked) }, icon(ep.liked ? 'heartFill' : 'heart'));
  const likes = h('div', { class: 'likes' });
  const commentsLink = h('button', { class: 'more' });
  const reactions = h('div', { class: 'small muted', style: { marginTop: '2px' } });
  const sync = () => {
    likeBtn.classList.toggle('liked', ep.liked);
    likeBtn.replaceChildren(icon(ep.liked ? 'heartFill' : 'heart'));
    likeBtn.setAttribute('aria-pressed', String(ep.liked));
    likes.textContent = t('{n} likes', { n: fmt(ep.likes) });
    commentsLink.textContent = ep.comments ? t('View all {n} comments', { n: ep.comments }) : t('Add a comment…');
    reactions.textContent = Object.entries(ep.reactions || {}).map(([e, n]) => `${e} ${n}`).join('  ');
  };
  sync();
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
      h('a', { class: 'who', href: `/p/${ep.projectId}` }, h('b', null, ep.seriesTitle), h('small', null, `${styleLabel(ep.genre)} · @${ep.owner?.handle}`)),
      h('button', { class: 'iconbtn', 'aria-label': t('About this episode'), onclick: () => openAbout(ep) }, icon('more'))),
    media,
    ep.flagged ? h('div', { class: 'notice red', style: { margin: '8px 12px 0' } }, t('Flagged: a cast member revoked consent. Their face no longer appears, and sharing is off.')) : null,
    ep.status === 'rendering' || ep.status === 'queued' ? h('div', { class: 'small', style: { margin: '6px 12px 0', color: 'var(--gold)' } }, t('Re-rendering with the latest script…')) : null,
    h('div', { class: 'post-actions' },
      likeBtn,
      h('button', { class: 'iconbtn', 'aria-label': t('Comments'), onclick: () => openComments(ep, sync) }, icon('comment')),
      h('button', { class: 'iconbtn', 'aria-label': t('Share'), onclick: () => openShare(ep, (u) => Object.assign(ep, u)) }, icon('send')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'iconbtn', 'aria-label': t('Continue the story'), onclick: () => openContinue(ep) }, icon('stitch'))),
    h('div', { class: 'post-body' }, likes, reactions,
      h('div', { class: 'caption' }, h('b', null, ep.owner?.handle), ep.synopsis),
      ep.share && ep.share.total ? h('div', { class: 'small', style: { color: ep.share.unanimous ? 'var(--ok)' : 'var(--gold)', marginTop: '4px' } }, ep.share.unanimous ? `✓ ${t('Everyone approved sharing')}` : `🔒 ${t('{a} of {b} approved sharing', { a: ep.share.approved, b: ep.share.total })}`) : null,
      commentsLink,
      h('time', null, timeAgo(ep.renderedAt || ep.publishedAt))));
}
