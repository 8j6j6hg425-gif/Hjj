// The invitee's consent page (opened from the text message), inside the shell.
// After approving, the friend adds 3–5 photos of themselves; all are stored
// against the consent receipt and rotated across scenes and exports.
import { api, auth, withAuth, deviceFingerprint } from '../api.js';
import { h, setKids, icon, avatar, toast, toastErr, pickPhoto, downscale } from '../ui.js';
import { t, getLang } from '../i18n.js';
import { refreshMe, state } from '../app.js';
import { styleLabel } from './wizard.js';

function pickMany() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const files = [...(input.files || [])].slice(0, 5);
      input.remove();
      resolve(await Promise.all(files.map((f) => downscale(f))));
    });
    document.body.append(input);
    input.click();
  });
}

export async function render({ params }) {
  const token = params[0];
  const root = h('div', { class: 'invite', style: { minHeight: 'auto', paddingTop: '14px' } });
  const el = h('div', { class: 'screen' }, root);
  let d;
  const view = { el, stories: undefined };

  async function load() {
    try { d = await api(`/api/invite/${token}`); draw(); }
    catch (e) { setKids(root, h('div', { class: 'stack center', style: { paddingTop: '12vh' } }, h('div', { style: { fontSize: '44px' } }, '🎬'), h('h1', null, t('Invite not found')), h('p', { class: 'muted' }, e.message))); }
  }

  const header = () => h('div', { class: 'row', style: { justifyContent: 'center' } }, avatar(d.creator, { size: 28 }), h('span', { class: 'muted' }, t('{name} is making a {style} movie', { name: d.creator.name, style: d.project.genre ? styleLabel(d.project.genre) : '' })));

  function receipt() {
    const r = d.receipt;
    return h('div', { class: 'card receipt', style: { textAlign: 'left' } },
      h('b', { style: { fontFamily: 'var(--sans)', color: 'var(--text)', fontSize: '14px' } }, t('Consent receipt')),
      h('div', null, `id: ${r.id}`),
      h('div', null, `${t('approved')}: ${new Date(r.approvedAt).toLocaleString()}`),
      r.revokedAt ? h('div', { style: { color: '#ff8a8c' } }, `${t('revoked')}: ${new Date(r.revokedAt).toLocaleString()}`) : null,
      h('div', null, `${t('scope')}: ${r.scope === 'blanket' ? t('all of {name}’s projects', { name: d.creator.name }) : t('this project only')}`),
      h('div', null, `${t('photos')}: ${(r.photoHashes || []).length}`),
      ...(r.photoHashes || []).map((hash, i) => h('div', null, `sha-256 #${i + 1}: ${hash}`)),
      h('div', null, `${t('device')}: ${r.deviceFingerprint.slice(0, 24)}…`));
  }

  function draw() {
    // The shell's stories row shows this movie's cast (approved = gradient ring).
    view.stories = { title: d.project.title || '', people: d.cast.map((c) => ({ name: c.isYou ? t('You') : c.name, state: c.approved ? 'approved' : 'pending' })) };
    import('../app.js').then(({ drawStories }) => drawStories(view.stories));
    if (d.status === 'approved') return drawApproved();
    if (d.status === 'declined' || d.status === 'revoked') {
      setKids(root, header(), h('div', { class: 'stack center', style: { marginTop: '24px' } },
        h('h1', null, d.status === 'declined' ? t('You declined this role') : t('Consent revoked')),
        h('p', { class: 'muted' }, d.status === 'declined' ? t('Your face will not appear. The Director recast the role. Nothing else is needed.') : t('Your face is blocked from every future render, and episodes you were in are flagged. Nothing else is needed.')),
        d.receipt ? receipt() : null));
      return;
    }
    const isMe = h('input', { type: 'checkbox' });
    const adult = h('input', { type: 'checkbox' });
    const last4 = h('input', { class: 'input', inputmode: 'numeric', maxlength: 4, pattern: '[0-9]*', placeholder: `••${d.phoneLast4Hint}`, autocomplete: 'off', style: { textAlign: 'center', letterSpacing: '6px', fontSize: '22px' } });
    const scope = h('select', { class: 'input' }, h('option', { value: 'project' }, t('Only this movie')), h('option', { value: 'blanket' }, t('Any of {name}’s movies', { name: d.creator.name })));
    const share = h('input', { type: 'checkbox', checked: true });
    const approve = h('button', { class: 'btn gold block', style: { minHeight: '52px', fontSize: '16px' } }, icon('check'), t('Approve — this is me'));
    approve.addEventListener('click', async () => {
      if (!isMe.checked) return toast(t('Confirm that the photo is you'), true);
      if (!adult.checked) return toast(t('Likeness features are 18+ only'), true);
      approve.disabled = true;
      try {
        const r = await api(`/api/invite/${token}/approve`, { method: 'POST', body: { isMe: true, adult: true, last4: last4.value, scope: scope.value, shareDefault: share.checked, fingerprint: await deviceFingerprint(), lang: getLang() } });
        if (r.token) auth.token = r.token;
        await refreshMe();
        toast(t('Approved. Consent receipt saved.'));
        await load();
        root.querySelector('[data-photos]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) { toastErr(e); approve.disabled = false; }
    });
    setKids(root, header(),
      h('h1', { style: { marginTop: '16px' } }, t('{name} wants to cast you in their movie', { name: d.creator.name })),
      d.project.title ? h('p', { class: 'center muted', style: { margin: '0 0 6px' } }, `“${d.project.title}”${d.characterName ? ` · ${t('as {character}', { character: d.characterName })}` : ''}`) : null,
      d.project.logline ? h('p', { class: 'center small faint', style: { margin: 0 } }, d.project.logline) : null,
      d.photo ? h('img', { class: 'photo', src: withAuth(d.photo), alt: t('The photo that would appear') }) : null,
      h('p', { class: 'center small muted' }, t('This exact photo would appear on character cards and credits in this movie’s episodes — animated-art animatics, not real video.')),
      h('button', { class: 'btn small ghost', style: { display: 'flex', margin: '0 auto 16px' }, onclick: async () => {
        const ph = await pickPhoto({ capture: 'user' });
        if (!ph) return;
        try { await api(`/api/invite/${token}/photo`, { method: 'POST', body: { photo: ph } }); toast(t('Photo replaced')); load(); } catch (e) { toastErr(e); }
      } }, icon('camera'), t('Not a good photo? Use my own')),
      h('div', { class: 'card stack' },
        h('label', { class: 'check' }, isMe, h('span', null, h('b', null, t('This is me. ')), h('span', { class: 'muted' }, t('I’m the person in this photo and I’m approving it myself.')))),
        h('label', { class: 'check' }, adult, h('span', null, h('b', null, t('I’m 18 or older.')))),
        h('label', { class: 'field' }, h('span', null, t('Last 4 digits of the phone number this text was sent to')), last4),
        h('label', { class: 'field' }, h('span', null, t('Where can my face be used?')), scope),
        h('label', { class: 'check' }, share, h('span', null, h('b', null, t('Allow sharing outside the group. ')), h('span', { class: 'muted' }, t('I’ll still be asked per episode — and anyone in an episode can keep it in the group.'))))),
      h('div', { style: { height: '14px' } }),
      approve,
      h('button', { class: 'btn block ghost', style: { marginTop: '10px' }, onclick: async () => {
        if (!confirm(t('Decline this role? Your face will not be used.'))) return;
        try { await api(`/api/invite/${token}/decline`, { method: 'POST' }); load(); } catch (e) { toastErr(e); }
      } }, t('Decline')),
      h('p', { class: 'small faint center', style: { marginTop: '14px' } }, t('You can revoke any time from this link: future renders stop immediately and published episodes get flagged. '), h('a', { href: '/privacy', style: { textDecoration: 'underline' } }, t('Data use'))));
  }

  function photosCard() {
    const extras = Math.max(0, d.photos.length - 1);
    const left = 5 - extras;
    const strip = h('div', { class: 'photo-strip' }, ...d.photos.map((u) => h('img', { src: withAuth(u), alt: '' })), ...Array.from({ length: Math.max(0, 3 - extras) }, () => h('span', { class: 'slot' }, '+')));
    const add = h('button', { class: 'btn primary block', disabled: !d.linkedToMe || left <= 0 }, icon('camera'), extras ? t('Add more photos') : t('Add 3–5 photos'));
    add.addEventListener('click', async () => {
      const photos = (await pickMany()).slice(0, left);
      if (!photos.length) return;
      add.disabled = true;
      try { const r = await api(`/api/invite/${token}/photos`, { method: 'POST', body: { photos } }); toast(t('{n} photos saved to your receipt', { n: r.extras })); await load(); }
      catch (e) { toastErr(e); add.disabled = false; }
    });
    return h('div', { class: 'card stack', 'data-photos': '1', style: { marginTop: '12px', borderColor: extras < 3 ? 'rgba(245,197,66,.5)' : 'var(--line)' } },
      h('b', null, extras >= 3 ? `✓ ${t('Your photos ({n})', { n: d.photos.length })}` : t('Send 3–5 photos of yourself')),
      h('div', { class: 'small muted' }, t('Different angles and expressions. They’re stored against your consent receipt and rotated across scenes and exports. Revoking removes all of them.')),
      strip,
      d.linkedToMe ? add : h('p', { class: 'small faint', style: { margin: 0 } }, t('Open this link on the phone you approved with to add photos.')));
  }

  function drawApproved() {
    const share = h('input', { type: 'checkbox', checked: d.shareDefault });
    share.addEventListener('change', async () => {
      try { await api(`/api/invite/${token}/share-default`, { method: 'POST', body: { allow: share.checked } }); toast(share.checked ? t('You can approve sharing per episode') : t('Marked not shareable — your episodes stay in the group')); load(); } catch (e) { toastErr(e); }
    });
    const canAct = Boolean(state.me) && d.linkedToMe;
    setKids(root, header(),
      h('div', { class: 'center', style: { marginTop: '12px' } }, d.photo ? h('img', { class: 'photo', src: withAuth(d.photo), alt: '' }) : null,
        h('h1', null, `${t('You’re in the cast')} ✅`), d.characterName ? h('p', { class: 'muted' }, t('as {character}', { character: d.characterName })) : null),
      photosCard(),
      h('div', { style: { height: '12px' } }),
      receipt(),
      h('div', { class: 'card', style: { marginTop: '12px' } }, h('label', { class: 'check' }, share, h('span', null, h('b', null, t('Allow sharing outside the group')), h('div', { class: 'small muted' }, t('Off = every episode you’re in stays inside the group, no matter what.'))))),
      d.episodes.length ? h('div', { class: 'card stack', style: { marginTop: '12px' } }, h('b', null, t('Episodes you’re in')),
        ...d.episodes.map((e) => h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('b', null, `Ep ${e.number}: ${e.title}`), h('div', { class: 'small muted' }, `${t('{a} of {b} approved sharing', { a: e.share.approved, b: e.share.total })} · ${t('you')}: ${t(e.decision)}`)),
          canAct ? h('a', { class: 'btn small', href: `/watch/${e.id}` }, t('Watch')) : null))) : h('p', { class: 'small muted center' }, t('No episodes with you yet. You’ll get a notification when one premieres.')),
      h('div', { style: { height: '14px' } }),
      canAct ? h('a', { class: 'btn primary block', href: `/p/${d.project.id}` }, t('Open the movie')) : h('p', { class: 'small muted center' }, t('Open this link on the phone you approved with to watch episodes.')),
      h('button', { class: 'btn block ghost', style: { marginTop: '10px', color: '#ff8a8c' }, onclick: async () => {
        if (!confirm(t('Revoke consent? Your face is blocked from every future render immediately, and published episodes with you get flagged.'))) return;
        try { const r = await api(`/api/invite/${token}/revoke`, { method: 'POST' }); toast(t('Revoked. {n} episode(s) flagged.', { n: r.flagged })); load(); } catch (e) { toastErr(e); }
      } }, t('Revoke consent')));
  }

  await load();
  return view;
}
