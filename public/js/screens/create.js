// "Pitch your movie" — the one big thumb-friendly composer, like starting a Reel.
import { api } from '../api.js';
import { h, icon, toastErr } from '../ui.js';
import { navigate, state } from '../app.js';
import { voiceInput } from '../voice.js';

const SPARKS = [
  'A horror movie where my friends are trapped in a lighthouse and the light keeps turning on by itself',
  'A space adventure where our group chat is actually a starship crew',
  'A comedy where we accidentally become the world\'s worst bank robbers',
  'A mystery where someone at our reunion isn\'t who they say they are',
];

export async function render() {
  const field = h('textarea', { class: 'pitch', placeholder: 'Talk or type your movie idea…\n\n“A horror movie where my friends are trapped in a lighthouse…”', 'aria-label': 'Your movie idea', maxlength: 2000 });
  const v = voiceInput(field, { big: true });
  const go = h('button', { class: 'btn primary block', style: { minHeight: '52px', fontSize: '16px' } }, 'Pitch it to the Director', icon('send'));
  const sync = () => { go.disabled = field.value.trim().length < 3; };
  field.addEventListener('input', sync); sync();
  go.addEventListener('click', async () => {
    v.stop();
    go.disabled = true; go.textContent = 'Opening your DMs with the Director…';
    try {
      const p = await api('/api/projects', { method: 'POST', body: { pitch: field.value } });
      navigate(`/director/${p.id}`, { replace: true });
    } catch (e) { toastErr(e); go.disabled = false; go.textContent = 'Pitch it to the Director'; }
  });
  const director = state.config?.director;
  const el = h('main', { class: 'screen no-tabs' }, h('div', { class: 'create' },
    h('div', { class: 'topbar', style: { background: 'transparent', margin: '0 -12px' } },
      h('a', { class: 'iconbtn', href: '/', 'aria-label': 'Close' }, icon('close')),
      h('div', { class: 'title center' }, 'New movie'), h('span', { class: 'iconbtn' })),
    h('h2', null, 'Pitch your movie'),
    h('div', { class: 'muted' }, 'Original ideas only — no existing movies, shows or celebrities. Your friends can star in it.'),
    field,
    h('div', { class: 'chips', style: { marginBottom: '14px' } }, ...SPARKS.map((s) => h('button', { class: 'chip-btn', onclick: () => { field.value = s; sync(); } }, s.split(' ').slice(0, 5).join(' ') + '…'))),
    h('div', { class: 'voice-row', style: { marginBottom: '14px' } }, v.button, h('div', { class: 'grow' }, h('b', { style: { color: 'var(--text)', display: 'block' } }, 'Tap to talk'), v.status)),
    go,
    director ? h('p', { class: 'small faint center', style: { marginBottom: 0 } }, `${director.label}${director.engine === 'offline' ? ' · template-based scripts' : ''}`) : null));
  return { el, tabs: false };
}
