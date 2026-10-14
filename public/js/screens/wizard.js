// Steps 1–3 of the flow: Cast → Style → Idea. (4 Generate is the Director DM.)
import { api, withAuth } from '../api.js';
import { h, setKids, icon, avatar, ringed, toast, toastErr, pickPhoto } from '../ui.js';
import { t, getLang } from '../i18n.js';
import { navigate, state, drawStories } from '../app.js';
import { voiceInput, inAppBrowser, isIOS } from '../voice.js';
import { stepper } from './stepper.js';

const GENRES = ['Horror', 'Sci-Fi', 'Space Adventure', 'Comedy', 'Mystery', 'Drama'];
const EMOJI = { 'Horror': '🩸', 'Sci-Fi': '🧬', 'Space Adventure': '🚀', 'Comedy': '😂', 'Mystery': '🔎', 'Drama': '🎭' };
const FONTS = { 'Horror': 'Creepster', 'Sci-Fi': 'Orbitron', 'Space Adventure': 'Audiowide', 'Comedy': 'Luckiest Guy', 'Mystery': 'Cinzel', 'Drama': 'Playfair Display' };
export const styleLabel = (g) => state.config?.styleNames?.[getLang()]?.[g] || g;

const STATUS = {
  invited: ['pending', 'Invite sent — waiting', 'warn'],
  approved: ['', 'Approved ✓', 'ok'],
  declined: ['seen', 'Declined — recast', 'bad'],
  revoked: ['revoked', 'Revoked — recast', 'bad'],
};

const smsHref = (phone, body) => `sms:${phone}${isIOS ? '&' : '?'}body=${encodeURIComponent(body)}`;

export async function render({ params }) {
  if (!params[0]) {
    const p = await api('/api/projects', { method: 'POST', body: { lang: getLang() } });
    history.replaceState({}, '', `/new/${p.id}/cast`);
    return render({ params: [p.id, 'cast'] });
  }
  const [id, step] = params;
  let p = await api(`/api/projects/${id}`);
  const root = h('div');
  const el = h('div', { class: 'screen' }, root);
  const draw = () => setKids(root, stepper(p, step), step === 'cast' ? castStep() : step === 'style' ? styleStep() : ideaStep());
  const reload = async () => { p = await api(`/api/projects/${id}`); draw(); drawStories({ projectId: id }); };

  // ── 1. Cast ──
  function castStep() {
    const list = p.cast.filter((c) => c.status !== 'removed');
    const webview = inAppBrowser();
    const form = inviteForm();
    return h('div', { class: 'wizard' },
      h('h2', null, t('Add your cast')),
      h('p', { class: 'lead' }, t('Invite friends first. Each one gets a text, sees the exact photo, and approves their own face. Only approved faces ever appear.')),
      webview ? h('div', { class: 'webview-note' }, h('b', null, t('In-app browser detected. ')), t('Text links may not open from {app}, so invites use your phone’s share sheet instead.', { app: webview })) : null,
      list.length ? h('div', null, ...list.map(castRow)) : null,
      form,
      h('div', { class: 'wizard-foot' },
        !list.length ? h('button', { class: 'btn ghost', onclick: async () => { await api(`/api/projects/${id}`, { method: 'PATCH', body: { castSkipped: true } }); navigate(`/new/${id}/style`); } }, t('Skip for now')) : null,
        h('a', { class: 'btn primary', href: `/new/${id}/style` }, `${t('Next: Style')} →`)));
  }

  function castRow(c) {
    const st = STATUS[c.status] || STATUS.invited;
    return h('div', { class: 'cast-row' },
      ringed(avatar({ name: c.friendName }, { size: 48, photo: c.avatar }), st[0]),
      h('div', { class: 'grow' },
        h('b', null, `${c.friendName}${c.self ? ` (${t('you')})` : ''}`),
        h('span', { class: `pill ${st[2]}` }, t(st[1])), ' ',
        c.characterName ? h('span', { class: 'small muted' }, t('as {character}', { character: c.characterName })) : null,
        c.status === 'approved' ? h('div', { class: 'small faint' }, t('{n} approved photo(s)', { n: c.photoCount })) : null),
      c.status === 'invited' ? (c.self ? h('a', { class: 'btn small gold', href: c.invitePath }, t('Approve')) : h('button', { class: 'btn small', onclick: () => share(c) }, t('Resend'))) : null,
      h('button', { class: 'iconbtn', 'aria-label': t('Remove'), onclick: async () => {
        if (!confirm(t('Remove {name}? Their face is blocked and the Director recasts the role.', { name: c.friendName }))) return;
        try { await api(`/api/cast/${c.id}`, { method: 'DELETE' }); reload(); } catch (e) { toastErr(e); }
      } }, icon('close')));
  }

  async function share(c, body, phone) {
    const link = `${location.origin}${c.invitePath}`;
    const text = body || t('{name} wants to cast you in a movie on Pocket Premiere 🎬 See the exact photo and approve (or decline): {link}', { name: state.me.name, link });
    if (inAppBrowser() || !phone) {
      if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } }
      await navigator.clipboard?.writeText(text).catch(() => {});
      toast(t('Invite copied — paste it into a text'));
    } else location.href = smsHref(phone, text);
  }

  function inviteForm() {
    let photo = null;
    const self = h('input', { type: 'checkbox' });
    const name = h('input', { class: 'input', placeholder: t('Friend’s name'), maxlength: 40, autocomplete: 'off' });
    const phone = h('input', { class: 'input', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '+1 555 123 4567' });
    const preview = h('div', { class: 'row' });
    const showPreview = () => setKids(preview, photo ? h('img', { src: photo, alt: t('Selected photo'), style: { width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover' } }) : null, photo ? h('span', { class: 'small muted' }, t('They’ll see exactly this photo before approving. It stays private until they say yes.')) : null);
    self.addEventListener('change', () => { name.value = self.checked ? state.me.name : ''; name.disabled = self.checked; });
    const submit = h('button', { class: 'btn primary block', type: 'submit' }, icon('send'), t('Create invite'));
    const out = h('div');
    const form = h('form', { class: 'card stack', style: { marginTop: '12px' }, onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const r = await api(`/api/projects/${id}/cast`, { method: 'POST', body: { friendName: name.value, phone: phone.value, photo, self: self.checked } });
        p = r.project;
        const webview = inAppBrowser();
        setKids(out, h('div', { class: 'notice gold stack' },
          h('div', null, h('b', null, t('Invite ready. ')), self.checked ? t('Approve it yourself — same flow your friends get.') : t('Send it by text. Nothing renders until they approve.')),
          self.checked ? h('a', { class: 'btn gold block', href: r.cast.invitePath }, t('Open my approval page'))
            : webview ? h('button', { type: 'button', class: 'btn primary block', onclick: () => share(r.cast, r.smsBody) }, icon('send'), t('Share invite…'))
              : h('a', { class: 'btn primary block', href: smsHref(r.phone, r.smsBody), 'data-sms': '1' }, icon('comment'), t('Send text message')),
          !self.checked && !webview && navigator.share ? h('button', { type: 'button', class: 'btn block', onclick: () => navigator.share({ text: r.smsBody }).catch(() => {}) }, icon('send'), t('Share invite…')) : null,
          h('button', { type: 'button', class: 'btn block ghost', onclick: async () => { await navigator.clipboard?.writeText(r.link).catch(() => {}); toast(t('Invite link copied')); } }, icon('link'), t('Copy link'))));
        name.value = ''; phone.value = ''; photo = null; showPreview(); self.checked = false; name.disabled = false;
        const keep = out;
        draw();
        root.querySelector('form.card')?.after(keep);
        drawStories({ projectId: id });
      } catch (err) { toastErr(err); }
      submit.disabled = false;
    } },
    h('b', null, t('Invite a friend')),
    h('label', { class: 'check' }, self, h('span', null, t('Cast myself'))),
    h('label', { class: 'field' }, h('span', null, t('Name')), name),
    h('label', { class: 'field' }, h('span', null, t('Their mobile number (the invite goes here by text)')), phone),
    h('div', { class: 'field' }, h('span', null, t('Their photo')), h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn small', onclick: async () => { photo = await pickPhoto({ capture: 'user' }); showPreview(); } }, icon('camera'), t('Take photo')),
      h('button', { type: 'button', class: 'btn small', onclick: async () => { photo = await pickPhoto(); showPreview(); } }, t('Choose photo')))),
    preview,
    h('div', { class: 'notice small' }, t('18+ only. No celebrities, public figures, or anyone who hasn’t approved themselves — the person in the photo must say yes from their own phone.')),
    submit);
    return h('div', null, form, out);
  }

  // ── 2. Style ──
  function styleStep() {
    const locked = Boolean(p.series);
    const pickEps = (n) => async () => { try { p = await api(`/api/projects/${id}`, { method: 'PATCH', body: { episodes: n } }); draw(); } catch (e) { toastErr(e); } };
    return h('div', { class: 'wizard' },
      h('h2', null, t('Choose the style')),
      h('p', { class: 'lead' }, locked ? t('The style is locked once the script exists — ask the Director for a new take instead.') : t('Each style has its own look, music and title cards.')),
      h('div', { class: 'style-grid', role: 'radiogroup', 'aria-label': t('Style') }, ...GENRES.map((g) => h('button', {
        class: `style-card${p.genre === g ? ' on' : ''}`, role: 'radio', 'aria-checked': String(p.genre === g), disabled: locked && p.genre !== g,
        onclick: async () => { if (locked) return; try { p = await api(`/api/projects/${id}`, { method: 'PATCH', body: { genre: g } }); draw(); } catch (e) { toastErr(e); } },
      }, h('img', { src: `/api/style-preview/${encodeURIComponent(g)}`, alt: '', loading: 'lazy' }), h('span', { class: 'emoji' }, EMOJI[g]),
      h('span', { class: 'lbl', style: { fontFamily: `"${FONTS[g]}", var(--display)` } }, styleLabel(g))))),
      h('div', { class: 'section-title', style: { margin: '18px 0 8px' } }, t('How many 90-second episodes?')),
      h('div', { class: 'chips' }, ...[1, 2, 3, 4, 5, 6].map((n) => h('button', { class: `chip-btn${(p.episodesWanted || 3) === n ? ' on' : ''}`, disabled: locked, onclick: pickEps(n) }, String(n)))),
      h('div', { class: 'wizard-foot' },
        h('a', { class: 'btn ghost', href: `/new/${id}/cast` }, `← ${t('Cast')}`),
        h('a', { class: `btn primary${p.genre ? '' : ' locked'}`, href: `/new/${id}/idea`, 'aria-disabled': String(!p.genre) }, `${t('Next: Idea')} →`)));
  }

  // ── 3. Idea ──
  function ideaStep() {
    if (!p.genre) return h('div', { class: 'wizard' }, h('div', { class: 'notice gold' }, t('Pick a style first.')), h('a', { class: 'btn primary block', href: `/new/${id}/style`, style: { marginTop: '12px' } }, t('Choose the style')));
    if (p.series || p.interview) {
      return h('div', { class: 'wizard' }, h('h2', null, t('Your idea')), h('p', { class: 'card' }, p.idea),
        h('a', { class: 'btn primary block', href: `/director/${id}` }, t('Open the Director')));
    }
    const field = h('textarea', { class: 'pitch', style: { minHeight: '150px', width: '100%' }, placeholder: t('Talk or type your idea… “My friends get trapped in a lighthouse and the light keeps turning on by itself”'), 'aria-label': t('Your movie idea'), maxlength: 2000 });
    const v = voiceInput(field, { big: true });
    const go = h('button', { class: 'btn primary block', style: { minHeight: '52px', fontSize: '16px' } }, icon('sparkle'), t('Generate with the Director'));
    const sync = () => { go.disabled = field.value.trim().length < 3; };
    field.addEventListener('input', sync); sync();
    go.addEventListener('click', async () => {
      v.stop();
      go.disabled = true;
      try { await api(`/api/projects/${id}/idea`, { method: 'POST', body: { idea: field.value } }); navigate(`/director/${id}`, { replace: true }); }
      catch (e) { toastErr(e); go.disabled = false; }
    });
    const castNames = p.cast.filter((c) => c.status !== 'declined' && c.status !== 'revoked' && c.status !== 'removed').map((c) => c.friendName);
    return h('div', { class: 'wizard' },
      h('h2', null, t('Add the main idea')),
      h('p', { class: 'lead' }, t('Talk or type it — rough is fine. The Director fills every gap with scenes, dialogue and story beats.')),
      h('div', { class: 'row small muted', style: { marginBottom: '8px', flexWrap: 'wrap' } }, h('span', { class: 'pill warn' }, styleLabel(p.genre)), castNames.length ? h('span', null, t('Starring {names}', { names: castNames.join(', ') })) : h('span', null, t('No cast yet — the Director will invent characters'))),
      field,
      h('div', { class: 'voice-row', style: { margin: '12px 0' } }, v.button, h('div', { class: 'grow' }, h('b', { style: { color: 'var(--text)', display: 'block' } }, t('Tap to talk')), v.status, v.extra)),
      go,
      h('div', { class: 'wizard-foot' }, h('a', { class: 'btn ghost', href: `/new/${id}/style` }, `← ${t('Style')}`)),
      state.config?.director ? h('p', { class: 'small faint center' }, `${t(state.config.director.label)}${state.config.director.engine === 'offline' ? ` · ${t('template-based scripts')}` : ''}`) : null);
  }

  draw();
  return { el, stories: { projectId: id }, cleanup: () => {} };
}
