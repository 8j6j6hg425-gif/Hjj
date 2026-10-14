import { api, auth } from '../api.js';
import { h, toastErr, pickPhoto } from '../ui.js';
import { t, LANGS, getLang, setLang } from '../i18n.js';

export async function render({ done }) {
  let avatarData = null;
  const name = h('input', { class: 'input', placeholder: t('Your name'), autocomplete: 'given-name', maxlength: 40 });
  const handle = h('input', { class: 'input', placeholder: t('username'), autocapitalize: 'off', autocomplete: 'username', maxlength: 24 });
  const adult = h('input', { type: 'checkbox' });
  const lang = h('select', { class: 'input', 'aria-label': t('Language') }, ...Object.entries(LANGS).map(([code, l]) => h('option', { value: code, selected: code === getLang() }, l.native)));
  lang.addEventListener('change', async () => { await setLang(lang.value); location.reload(); });
  const pic = h('button', { type: 'button', class: 'btn ghost block' }, t('Add a profile photo (optional)'));
  pic.addEventListener('click', async () => { avatarData = await pickPhoto(); if (avatarData) pic.textContent = `${t('Profile photo added')} ✓`; });
  name.addEventListener('input', () => { if (!handle.dataset.touched) handle.value = name.value.toLowerCase().replace(/[^a-z0-9._]/g, ''); });
  handle.addEventListener('input', () => { handle.dataset.touched = '1'; });
  const go = h('button', { class: 'btn primary block', type: 'submit' }, t('Enter the studio'));
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    try {
      const r = await api('/api/users', { method: 'POST', body: { name: name.value, handle: handle.value, adult: adult.checked, avatar: avatarData, lang: getLang() } });
      auth.token = r.token;
      done();
    } catch (err) { toastErr(err); go.disabled = false; }
  } },
  h('label', { class: 'field' }, h('span', null, t('Language')), lang),
  h('label', { class: 'field' }, h('span', null, t('Display name')), name),
  h('label', { class: 'field' }, h('span', null, t('Username')), handle),
  pic,
  h('label', { class: 'check' }, adult, h('span', null, h('b', null, `${t('I’m 18 or older.')} `), h('span', { class: 'muted' }, t('Pocket Premiere v1 is 18+ because it works with real people’s photos.')))),
  go,
  h('p', { class: 'small faint center' }, t('Your profile photo is just your avatar — it is never used in an episode. Faces only appear in episodes after that person approves themselves by text.'), ' ', h('a', { href: '/privacy', style: { textDecoration: 'underline' } }, t('How we use data'))));
  return { el: h('div', { class: 'screen' }, h('div', { class: 'onboard', style: { minHeight: 'auto', justifyContent: 'flex-start', paddingTop: '18px' } },
    h('div', { class: 'tag', style: { margin: '0 0 18px', fontSize: '15px' } }, t('Dream it. Cast your friends. Premiere it tonight.')),
    form)) };
}
