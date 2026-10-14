// Public viewer for a shared premiere link (/e/:token), inside the shell. Works
// only while every person in the episode still approves sharing.
import { api } from '../api.js';
import { h, icon } from '../ui.js';
import { t } from '../i18n.js';
import { createRenderer } from '../renderer/index.js';

export async function render({ params }) {
  const token = params[0];
  let data;
  try { data = await api(`/api/share/${token}`); }
  catch (e) {
    return { el: h('div', { class: 'screen' }, h('div', { class: 'pad stack center', style: { paddingTop: '12vh' } }, h('h2', null, t('This premiere isn’t shared anymore')), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn primary', href: '/' }, t('Make your own movie')))) };
  }
  const cv = h('canvas');
  const center = h('div', { class: 'center-icon' }, icon('play'));
  const prog = h('i');
  const tap = h('div', { class: 'tap-layer' });
  const r = createRenderer(cv, data.manifest, {
    onTime: (x) => { prog.style.width = `${(x / data.manifest.duration) * 100}%`; },
    onState: (s) => { center.style.opacity = s === 'playing' ? '0' : '1'; center.replaceChildren(icon(s === 'ended' ? 'refresh' : 'play')); },
  });
  tap.addEventListener('click', () => r.toggle());
  const el = h('div', { style: { position: 'absolute', inset: 0 } }, h('div', { class: 'reels' }, h('section', { class: 'reel active' }, cv, h('div', { class: 'shade' }), tap, center,
    h('div', { class: 'reel-meta' }, h('p', null, h('b', null, `${data.seriesTitle} · Ep ${data.number} “${data.title}” `), data.synopsis),
      h('a', { class: 'btn primary small', href: '/' }, t('Make your own'))),
    h('div', { class: 'progress' }, prog))));
  const cast = Object.values(data.manifest.characters).filter((c) => c.actor).map((c) => ({ name: c.actor, avatar: c.photos?.[0], state: 'approved', character: c.name }));
  return { el, stories: { title: data.seriesTitle, people: cast }, mounted: () => { const b = cv.getBoundingClientRect(); r.fitTo(b.width, b.height, 0); r.load(); }, cleanup: () => r.destroy() };
}
