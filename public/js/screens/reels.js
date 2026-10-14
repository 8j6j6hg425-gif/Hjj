// Premieres: vertical full-screen swipe feed, one episode per screen.
// Tap = play/pause, double-tap = like, right rail = like / comment / share / continue.
import { api, withAuth } from '../api.js';
import { h, icon, avatar, onDoubleTap, heartBurst, fmt, toastErr } from '../ui.js';
import { createRenderer } from '../renderer/index.js';
import { openComments, openShare, openContinue, openAbout } from './sheets.js';
import { state } from '../app.js';

let audioUnlocked = false;

export async function render({ params }) {
  const focusId = params[0] || null;
  const feed = await api('/api/feed');
  let eps = feed.episodes;
  if (focusId && !eps.find((e) => e.id === focusId)) {
    const one = await api(`/api/episodes/${focusId}`);
    eps = [one, ...eps];
  }
  const container = h('div', { class: 'reels' });
  const top = h('div', { class: 'reel-top' }, h('h1', null, 'Premieres'), h('a', { class: 'iconbtn', href: '/create', 'aria-label': 'Pitch a movie' }, icon('camera')));
  const el = h('main', { class: 'screen full', style: { position: 'relative' } }, container, top);

  if (!eps.length) {
    container.append(h('div', { class: 'empty-reels' }, h('div', { class: 'stack' },
      h('div', { style: { fontFamily: 'var(--display)', fontSize: '38px' } }, 'No premieres yet'),
      h('p', { class: 'muted' }, 'Episodes from your groups show up here once they\'re rendered.'),
      h('a', { class: 'btn primary', href: '/create' }, 'Pitch your movie'))));
    return { el, onVideo: true };
  }

  const reels = eps.map((ep) => reel(ep));
  container.append(...reels.map((r) => r.el));
  let active = null;
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const r = reels.find((x) => x.el === en.target);
      if (en.isIntersecting && en.intersectionRatio > 0.6) { if (active && active !== r) active.deactivate(); active = r; r.activate(); }
      else if (!en.isIntersecting || en.intersectionRatio < 0.2) r.deactivate();
    }
  }, { root: container, threshold: [0, 0.2, 0.6, 0.9] });

  return {
    el, onVideo: true,
    mounted() {
      reels.forEach((r) => io.observe(r.el));
      const idx = focusId ? eps.findIndex((e) => e.id === focusId) : 0;
      if (idx > 0) container.scrollTop = idx * container.clientHeight;
    },
    cleanup() { io.disconnect(); reels.forEach((r) => r.deactivate()); },
  };
}

function reel(ep) {
  const cv = h('canvas', { 'aria-label': `${ep.seriesTitle} episode ${ep.number}` });
  const poster = h('img', { class: 'poster', alt: '', src: ep.poster ? withAuth(ep.poster) : '' });
  const prog = h('i');
  const center = h('div', { class: 'center-icon' }, icon('play'));
  const hint = h('div', { class: 'tap-hint' }, 'Tap to play with sound');
  const tap = h('div', { class: 'tap-layer' });
  const likeBtn = h('button', { 'aria-label': 'Like' }, icon(ep.liked ? 'heartFill' : 'heart'), h('span', null, fmt(ep.likes)));
  const commentBtn = h('button', { 'aria-label': 'Comments' }, icon('comment'), h('span', null, fmt(ep.comments)));
  let renderer = null, loading = null, manifest = null, wantPlay = false;

  const syncLike = () => { likeBtn.classList.toggle('liked', ep.liked); likeBtn.replaceChildren(icon(ep.liked ? 'heartFill' : 'heart'), h('span', null, fmt(ep.likes))); };
  const syncComments = () => commentBtn.replaceChildren(icon('comment'), h('span', null, fmt(ep.comments)));
  const like = async (forceOn) => {
    if (forceOn && ep.liked) return;
    try { const r = await api(`/api/episodes/${ep.id}/like`, { method: 'POST' }); ep.liked = r.liked; ep.likes = r.likes; syncLike(); } catch (e) { toastErr(e); }
  };
  syncLike();
  likeBtn.addEventListener('click', () => like());
  commentBtn.addEventListener('click', () => openComments(ep, syncComments));

  const setState = (s) => {
    center.style.opacity = s === 'playing' ? '0' : '1';
    center.replaceChildren(icon(s === 'ended' ? 'refresh' : 'play'));
    hint.textContent = s === 'loading' ? 'Loading premiere…' : s === 'paused' || s === 'ended' || s === 'ready' ? (audioUnlocked ? '' : 'Tap to play with sound') : '';
  };

  async function ensure() {
    if (renderer) return renderer;
    if (!loading) {
      loading = (async () => {
        setState('loading');
        const full = await api(`/api/episodes/${ep.id}`);
        manifest = full.manifest;
        if (!manifest) throw new Error('This episode has not been rendered yet.');
        const r = createRenderer(cv, manifest, {
          onTime: (t) => { prog.style.width = `${(t / manifest.duration) * 100}%`; },
          onState: setState,
        });
        const fit = () => { const b = cv.getBoundingClientRect(); r.fitTo(b.width, b.height, 66); };
        fit();
        window.addEventListener('resize', fit);
        r._unfit = () => window.removeEventListener('resize', fit);
        await r.load();
        poster.style.display = 'none';
        renderer = r;
        setState('ready');
        // First viewer with a real frame uploads the poster used for link previews.
        if (state.me && ep.owner?.id === state.me.id && !String(ep.poster || '').startsWith('/api/poster/')) {
          const blob = await r.posterBlob();
          if (blob) api(`/api/episodes/${ep.id}/poster`, { method: 'POST', body: blob, raw: true, headers: { 'Content-Type': 'image/png' } }).catch(() => {});
          r.drawFrame(r.offset);
        }
        return r;
      })().catch((e) => { loading = null; toastErr(e); setState('paused'); throw e; });
    }
    return loading;
  }

  onDoubleTap(tap, () => { heartBurst(el); like(true); }, async () => {
    try {
      const r = await ensure();
      audioUnlocked = true;
      r.toggle();
    } catch { /* toasted */ }
  });

  const el = h('section', { class: 'reel' },
    poster, cv, h('div', { class: 'shade' }), tap, center, hint,
    ep.flagged ? h('div', { class: 'flag' }, 'Flagged: a cast member revoked consent. Their face is blocked and this episode can\'t leave the group.') : null,
    h('div', { class: 'reel-rail' },
      likeBtn, commentBtn,
      h('button', { 'aria-label': 'Share', onclick: () => openShare(ep, (u) => Object.assign(ep, u)) }, icon('send'), h('span', null, ep.share?.total ? `${ep.share.approved}/${ep.share.total}` : 'Share')),
      h('button', { 'aria-label': 'Continue the story', onclick: () => openContinue(ep) }, icon('stitch'), h('span', null, 'Continue')),
      h('button', { 'aria-label': 'About this episode', onclick: () => openAbout(ep, manifest) }, icon('more')),
      h('span', { class: 'disc' }, ep.poster ? h('img', { src: withAuth(ep.poster), alt: '' }) : null)),
    h('div', { class: 'reel-meta' },
      h('a', { class: 'who', href: `/p/${ep.projectId}` }, avatar(ep.owner, { size: 32 }), h('span', null, ep.owner?.handle), h('span', { class: 'chip' }, ep.genre)),
      h('p', null, h('b', null, `${ep.seriesTitle} · Ep ${ep.number} “${ep.title}” `), ep.synopsis),
      h('div', { class: 'music' }, '♫', h('span', null, `Original score · ${ep.genre} · Pocket Premiere animatic`))),
    h('div', { class: 'progress' }, prog));

  return {
    el,
    async activate() {
      wantPlay = true;
      try {
        const r = await ensure();
        if (wantPlay && audioUnlocked && !r.playing && !r.ended) r.play();
      } catch { /* toasted */ }
    },
    deactivate() {
      wantPlay = false;
      if (renderer) { renderer._unfit?.(); renderer.destroy(); renderer = null; loading = null; cv.width = cv.width; poster.style.display = ''; prog.style.width = '0%'; setState('paused'); }
    },
  };
}
