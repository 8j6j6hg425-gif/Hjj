// The invitee's consent page (opened from the text message).
import { api, auth, withAuth, deviceFingerprint } from '../api.js';
import { h, setKids, icon, avatar, pickPhoto, toast, toastErr } from '../ui.js';
import { refreshMe, state } from '../app.js';

export async function render({ params }) {
  const token = params[0];
  const root = h('div', { class: 'invite' });
  const el = h('main', { class: 'screen no-tabs' }, root);
  let d;

  async function load() {
    try { d = await api(`/api/invite/${token}`); draw(); }
    catch (e) { setKids(root, h('div', { class: 'stack center', style: { paddingTop: '20vh' } }, h('div', { style: { fontSize: '44px' } }, '🎬'), h('h1', null, 'Invite not found'), h('p', { class: 'muted' }, e.message))); }
  }

  const header = () => h('div', { class: 'center' },
    h('div', { class: 'wordmark', style: { fontSize: '30px' } }, 'Pocket Premiere'),
    h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '14px' } }, avatar(d.creator, { size: 28 }), h('span', { class: 'muted' }, `${d.creator.name} is making a ${d.project.genre} series`)));

  function draw() {
    if (d.status === 'approved') return drawApproved();
    if (d.status === 'declined' || d.status === 'revoked') {
      setKids(root, header(), h('div', { class: 'stack center', style: { marginTop: '28px' } },
        h('h1', null, d.status === 'declined' ? 'You declined this role' : 'Consent revoked'),
        h('p', { class: 'muted' }, d.status === 'declined' ? 'Your face will not appear. Nothing else is needed.' : 'Your face is blocked from every future render, and episodes you were in are flagged. Nothing else is needed.'),
        d.receipt ? receipt() : null,
        h('a', { class: 'btn ghost', href: '/' }, 'Open Pocket Premiere')));
      return;
    }
    const isMe = h('input', { type: 'checkbox' });
    const adult = h('input', { type: 'checkbox' });
    const last4 = h('input', { class: 'input', inputmode: 'numeric', maxlength: 4, pattern: '[0-9]*', placeholder: `••${d.phoneLast4Hint}`, autocomplete: 'off', style: { textAlign: 'center', letterSpacing: '6px', fontSize: '22px' } });
    const scope = h('select', { class: 'input' }, h('option', { value: 'project' }, `Only “${d.project.title}”`), h('option', { value: 'blanket' }, `Any of ${d.creator.name}'s projects`));
    const share = h('input', { type: 'checkbox', checked: true });
    const approve = h('button', { class: 'btn gold block', style: { minHeight: '52px', fontSize: '16px' } }, icon('check'), 'Approve — this is me');
    approve.addEventListener('click', async () => {
      if (!isMe.checked) return toast('Confirm that the photo is you', true);
      if (!adult.checked) return toast('Likeness features are 18+ only', true);
      approve.disabled = true;
      try {
        const r = await api(`/api/invite/${token}/approve`, { method: 'POST', body: { isMe: true, adult: true, last4: last4.value, scope: scope.value, shareDefault: share.checked, fingerprint: await deviceFingerprint() } });
        if (r.token) { auth.token = r.token; }
        await refreshMe();
        toast('Approved. Consent receipt saved.');
        load();
      } catch (e) { toastErr(e); approve.disabled = false; }
    });
    setKids(root, header(),
      h('h1', { style: { marginTop: '22px' } }, `${d.creator.name} wants to cast you as ${d.characterName}`),
      h('p', { class: 'center muted', style: { margin: '0 0 6px' } }, `in “${d.project.title}” — ${d.project.logline}`),
      d.characterRole ? h('p', { class: 'center small faint', style: { margin: 0 } }, `${d.characterName}: ${d.characterRole}`) : null,
      d.photo ? h('img', { class: 'photo', src: withAuth(d.photo), alt: 'The photo that would appear' }) : null,
      h('p', { class: 'center small muted' }, 'This exact photo would appear on character cards and credits in this project\'s episodes — illustrated animatics, not real video.'),
      h('button', { class: 'btn small ghost', style: { display: 'flex', margin: '0 auto 16px' }, onclick: async () => {
        const ph = await pickPhoto({ capture: 'user' });
        if (!ph) return;
        try { await api(`/api/invite/${token}/photo`, { method: 'POST', body: { photo: ph } }); toast('Photo replaced'); load(); } catch (e) { toastErr(e); }
      } }, icon('camera'), 'Not a good photo? Use my own'),
      h('div', { class: 'card stack' },
        h('label', { class: 'check' }, isMe, h('span', null, h('b', null, 'This is me. '), h('span', { class: 'muted' }, 'I\'m the person in this photo and I\'m approving it myself.'))),
        h('label', { class: 'check' }, adult, h('span', null, h('b', null, 'I\'m 18 or older.'))),
        h('label', { class: 'field' }, h('span', null, 'Last 4 digits of the phone number this text was sent to'), last4),
        h('label', { class: 'field' }, h('span', null, 'Where can my face be used?'), scope),
        h('label', { class: 'check' }, share, h('span', null, h('b', null, 'Allow sharing outside the group. '), h('span', { class: 'muted' }, 'I\'ll still be asked per episode — and anyone in an episode can keep it in the group.')))),
      h('div', { style: { height: '14px' } }),
      approve,
      h('button', { class: 'btn block ghost', style: { marginTop: '10px' }, onclick: async () => {
        if (!confirm('Decline this role? Your face will not be used.')) return;
        try { await api(`/api/invite/${token}/decline`, { method: 'POST' }); load(); } catch (e) { toastErr(e); }
      } }, 'Decline'),
      h('p', { class: 'small faint center', style: { marginTop: '14px' } }, 'You can revoke any time from this link: future renders stop immediately and published episodes get flagged. ', h('a', { href: '/privacy', style: { textDecoration: 'underline' } }, 'Data use')));
  }

  function receipt() {
    const r = d.receipt;
    return h('div', { class: 'card receipt', style: { textAlign: 'left' } },
      h('b', { style: { fontFamily: 'var(--sans)', color: 'var(--text)', fontSize: '14px' } }, 'Consent receipt'),
      h('div', null, `id: ${r.id}`),
      h('div', null, `approved: ${new Date(r.approvedAt).toLocaleString()}`),
      r.revokedAt ? h('div', { style: { color: '#ff8a8c' } }, `revoked: ${new Date(r.revokedAt).toLocaleString()}`) : null,
      h('div', null, `scope: ${r.scope === 'blanket' ? `all of ${d.creator.name}'s projects` : 'this project only'}`),
      h('div', null, `photo sha-256: ${r.photoHash}`),
      h('div', null, `device: ${r.deviceFingerprint.slice(0, 24)}…`));
  }

  function drawApproved() {
    const share = h('input', { type: 'checkbox', checked: d.shareDefault });
    share.addEventListener('change', async () => {
      try { await api(`/api/invite/${token}/share-default`, { method: 'POST', body: { allow: share.checked } }); toast(share.checked ? 'You can approve sharing per episode' : 'Marked not shareable — your episodes stay in the group'); load(); } catch (e) { toastErr(e); }
    });
    const canAct = Boolean(state.me) && d.linkedToMe;
    setKids(root, header(),
      h('div', { class: 'center', style: { marginTop: '18px' } }, d.photo ? h('img', { class: 'photo', src: withAuth(d.photo), alt: '' }) : null,
        h('h1', null, `You're cast as ${d.characterName} ✅`), h('p', { class: 'muted' }, `in “${d.project.title}”`)),
      receipt(),
      h('div', { class: 'card', style: { marginTop: '12px' } }, h('label', { class: 'check' }, share, h('span', null, h('b', null, 'Allow sharing outside the group'), h('div', { class: 'small muted' }, 'Off = every episode you\'re in stays inside the group, no matter what.')))),
      d.episodes.length ? h('div', { class: 'card stack', style: { marginTop: '12px' } }, h('b', null, 'Episodes you\'re in'),
        ...d.episodes.map((e) => h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('b', null, `Ep ${e.number}: ${e.title}`), h('div', { class: 'small muted' }, `${e.share.approved} of ${e.share.total} approved sharing · you: ${e.decision}`)),
          canAct ? h('a', { class: 'btn small', href: `/watch/${e.id}` }, 'Watch') : null))) : h('p', { class: 'small muted center' }, 'No episodes with you yet. You\'ll get a notification when one premieres.'),
      h('div', { style: { height: '14px' } }),
      canAct ? h('a', { class: 'btn primary block', href: `/p/${d.project.id}` }, 'Open the project') : h('p', { class: 'small muted center' }, 'Open this link on the phone you approved with to watch episodes.'),
      h('button', { class: 'btn block ghost', style: { marginTop: '10px', color: '#ff8a8c' }, onclick: async () => {
        if (!confirm('Revoke consent? Your face is blocked from every future render immediately, and published episodes with you get flagged.')) return;
        try { const r = await api(`/api/invite/${token}/revoke`, { method: 'POST' }); toast(`Revoked. ${r.flagged} episode(s) flagged.`); load(); } catch (e) { toastErr(e); }
      } }, 'Revoke consent'));
  }

  await load();
  return { el, tabs: false };
}
