// Public viewer for a shared premiere link (/e/:token). Works only while every
// person in the episode still approves sharing.
import { api } from '../api.js';
import { h, icon } from '../ui.js';
import { createRenderer } from '../renderer/index.js';

export async function render({ params }) {
  const token = params[0];
  let data;
  try { data = await api(`/api/share/${token}`); }
  catch (e) {
    return { tabs: false, el: h('main', { class: 'screen no-tabs' }, h('div', { class: 'onboard center stack' }, h('div', { class: 'wordmark' }, 'Pocket Premiere'), h('h2', null, 'This premiere isn\'t shared anymore'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn primary', href: '/' }, 'Make your own movie'))) };
  }
  const cv = h('canvas');
  const center = h('div', { class: 'center-icon' }, icon('play'));
  const prog = h('i');
  const tap = h('div', { class: 'tap-layer' });
  const r = createRenderer(cv, data.manifest, {
    onTime: (t) => { prog.style.width = `${(t / data.manifest.duration) * 100}%`; },
    onState: (s) => { center.style.opacity = s === 'playing' ? '0' : '1'; center.replaceChildren(icon(s === 'ended' ? 'refresh' : 'play')); },
  });
  requestAnimationFrame(() => { const b = cv.getBoundingClientRect(); r.fitTo(b.width, b.height, 0); });
  r.load();
  tap.addEventListener('click', () => r.toggle());
  const el = h('main', { class: 'screen full', style: { position: 'relative' } }, h('div', { class: 'reels' }, h('section', { class: 'reel no-tabs' }, cv, h('div', { class: 'shade' }), tap, center,
    h('div', { class: 'reel-top' }, h('h1', { style: { fontFamily: 'var(--wordmark)', fontWeight: 400, fontSize: '28px' } }, 'Pocket Premiere')),
    h('div', { class: 'reel-meta' }, h('p', null, h('b', null, `${data.seriesTitle} · Ep ${data.number} “${data.title}” `), data.synopsis),
      h('a', { class: 'btn primary small', href: '/' }, 'Make your own')),
    h('div', { class: 'progress' }, prog))));
  return { el, tabs: false, cleanup: () => r.destroy() };
}
