import { api, auth } from '../api.js';
import { h, toastErr, pickPhoto } from '../ui.js';

export async function render({ done }) {
  let avatarData = null;
  const name = h('input', { class: 'input', placeholder: 'Your name', autocomplete: 'given-name', maxlength: 40 });
  const handle = h('input', { class: 'input', placeholder: 'username', autocapitalize: 'off', autocomplete: 'username', maxlength: 24 });
  const adult = h('input', { type: 'checkbox' });
  const pic = h('button', { type: 'button', class: 'btn ghost block' }, 'Add a profile photo (optional)');
  pic.addEventListener('click', async () => { avatarData = await pickPhoto(); if (avatarData) pic.textContent = 'Profile photo added ✓'; });
  name.addEventListener('input', () => { if (!handle.dataset.touched) handle.value = name.value.toLowerCase().replace(/[^a-z0-9._]/g, ''); });
  handle.addEventListener('input', () => { handle.dataset.touched = '1'; });
  const go = h('button', { class: 'btn primary block', type: 'submit' }, 'Enter the studio');
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    try {
      const r = await api('/api/users', { method: 'POST', body: { name: name.value, handle: handle.value, adult: adult.checked, avatar: avatarData } });
      auth.token = r.token;
      done();
    } catch (err) { toastErr(err); go.disabled = false; }
  } },
  h('label', { class: 'field' }, h('span', null, 'Display name'), name),
  h('label', { class: 'field' }, h('span', null, 'Username'), handle),
  pic,
  h('label', { class: 'check' }, adult, h('span', null, h('b', null, 'I\'m 18 or older. '), h('span', { class: 'muted' }, 'Pocket Premiere v1 is 18+ because it works with real people\'s photos.'))),
  go,
  h('p', { class: 'small faint center' }, 'Your profile photo is just your avatar — it is never used in an episode. Faces only appear in episodes after that person approves themselves by text. ', h('a', { href: '/privacy', style: { textDecoration: 'underline' } }, 'How we use data')));

  const el = h('div', { class: 'screen no-tabs' }, h('div', { class: 'onboard' },
    h('img', { class: 'logo', src: '/icons/icon-192.png', alt: '' }),
    h('div', { class: 'wordmark' }, 'Pocket Premiere'),
    h('div', { class: 'tag' }, 'Dream it. Cast your friends. Premiere it tonight.'),
    form));
  return { el, tabs: false };
}
