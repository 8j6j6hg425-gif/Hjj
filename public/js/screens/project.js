// Project page — laid out like a profile: header, stats, cast "highlights",
// and tabs for episodes, cast & consent, script, and the audit trail.
import { api, withAuth } from '../api.js';
import { h, setKids, icon, avatar, ringed, sheet, toast, toastErr, pickPhoto, timeAgo } from '../ui.js';
import { navigate, state } from '../app.js';
import { bibleCard } from './director.js';
import { openContinue } from './sheets.js';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STATUS = {
  invited: ['pending', 'Invite sent — waiting for approval', 'warn'],
  approved: ['', 'Approved ✓', 'ok'],
  declined: ['seen', 'Declined', 'bad'],
  revoked: ['revoked', 'Consent revoked', 'bad'],
};

export async function render({ params }) {
  const id = params[0];
  let p = await api(`/api/projects/${id}`);
  let tab = new URLSearchParams(location.search).get('tab') || 'episodes';
  const body = h('div');
  const head = h('div');
  const timers = new Set();

  async function reload() { p = await api(`/api/projects/${id}`); draw(); }

  function castFor(ch) {
    const all = p.cast.filter((c) => c.characterId === ch.id);
    return all.find((c) => c.status === 'approved') || all.find((c) => c.status === 'invited') || all[all.length - 1] || null;
  }

  function drawHead() {
    const s = p.series;
    const approved = p.cast.filter((c) => c.consentValid).length;
    const ready = p.episodes.filter((e) => e.status === 'ready');
    const cover = ready[0]?.poster;
    setKids(head, 
      h('div', { class: 'profile-head' },
        ringed(avatar({ name: s?.title || p.title }, { cls: 'big', photo: cover })),
        h('div', { class: 'profile-stats' },
          h('div', null, h('b', null, ready.length), h('span', null, 'premieres')),
          h('div', null, h('b', null, s?.characters.length || 0), h('span', null, 'roles')),
          h('div', null, h('b', null, approved), h('span', null, 'approved')))),
      h('div', { class: 'profile-bio' },
        h('b', null, s?.title || p.title),
        h('div', { class: 'genre' }, `${p.genre || 'In development'} · by @${p.owner.handle}`),
        s ? h('div', { style: { marginTop: '4px' } }, s.logline) : h('div', { class: 'muted' }, 'The Director is still interviewing.')),
      h('div', { class: 'btn-row', style: { padding: '0 16px 12px' } },
        p.isOwner ? h('a', { class: 'btn small', href: `/director/${id}` }, 'Director chat') : null,
        p.isOwner && s ? h('button', { class: 'btn small', onclick: () => setTab('cast') }, 'Cast & crew') : null,
        s && p.episodes.some((e) => e.status === 'ready') ? h('button', { class: 'btn small', onclick: () => openContinue({ projectId: id, seriesTitle: s.title, owner: p.owner }, () => reload()) }, 'Continue story') : null),
      s ? h('div', { class: 'highlights' },
        ...s.characters.map((ch) => {
          const c = castFor(ch);
          const ringState = c ? STATUS[c.status][0] : 'seen';
          return h('button', { class: 'highlight', onclick: () => setTab('cast') },
            ringed(avatar({ name: c?.friendName || ch.name }), ringState),
            h('span', { class: 'name' }, c?.friendName || ch.name), h('span', { class: 'name faint' }, c ? ch.name : 'uncast'));
        }),
        p.isOwner ? h('button', { class: 'highlight', onclick: () => setTab('cast') }, h('span', { class: 'add' }, icon('plus')), h('span', { class: 'name' }, 'Invite')) : null) : null,
      h('div', { class: 'seg', role: 'tablist' },
        ...[['episodes', 'grid', 'Episodes'], ['cast', 'user', 'Cast & consent'], ['script', 'doc', 'Script'], ['audit', 'shield', 'Audit trail']].map(([k, ic, label]) =>
          h('button', { class: tab === k ? 'on' : '', role: 'tab', 'aria-selected': String(tab === k), 'aria-label': label, onclick: () => setTab(k) }, icon(ic)))));
  }

  function setTab(k) { tab = k; history.replaceState({}, '', `/p/${id}?tab=${k}`); draw(); }

  function drawEpisodes() {
    if (!p.series) return h('div', { class: 'pad' }, h('a', { class: 'btn primary block', href: `/director/${id}` }, 'Finish the Director interview'));
    if (!p.episodes.length) {
      return h('div', { class: 'pad stack' }, h('div', { class: 'notice gold' }, 'Approve the scripts to unlock premieres.'),
        p.isOwner ? h('a', { class: 'btn primary block', href: `/director/${id}` }, 'Review & approve scripts') : null);
    }
    const pending = p.proposals.filter((x) => x.status === 'pending');
    return h('div', null,
      p.isOwner && pending.length ? h('div', { class: 'pad stack', style: { paddingBottom: 0 } },
        h('b', null, 'Sequel pitches'),
        ...pending.map((x) => h('div', { class: 'card' },
          h('div', { class: 'row' }, avatar(x.proposer, { size: 28 }), h('div', { class: 'grow' }, h('b', null, x.proposer?.name), h('div', { class: 'small muted' }, `“${x.idea}”`))),
          h('div', { class: 'small', style: { margin: '8px 0' } }, h('b', null, `Director's draft — Ep ${x.episode.number}: ${x.episode.title}. `), x.episode.synopsis),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn small gold', onclick: async () => { try { p = await api(`/api/proposals/${x.id}/approve`, { method: 'POST' }); toast('Added as the next episode'); draw(); } catch (e) { toastErr(e); } } }, 'Approve'),
            h('button', { class: 'btn small', onclick: async () => { try { p = await api(`/api/proposals/${x.id}/decline`, { method: 'POST' }); draw(); } catch (e) { toastErr(e); } } }, 'Decline'))))) : null,
      h('div', { class: 'grid', style: { marginTop: '2px' } }, ...p.episodes.map((e) => tile(e))));
  }

  function tile(e) {
    if (e.status === 'ready') {
      return h('a', { class: 'tile', href: `/watch/${e.id}` }, e.poster ? h('img', { src: withAuth(e.poster), alt: '' }) : null,
        h('span', { class: 'lbl' }, icon('reels'), `Ep ${e.number}`),
        e.flagged ? h('span', { class: 'pill bad', style: { position: 'absolute', top: '6px', left: '6px' } }, 'Flagged') : null);
    }
    const label = e.status === 'rendering' ? 'Rendering…' : e.status === 'failed' ? 'Render failed — retry' : p.isOwner ? 'Tap to premiere' : 'Coming soon';
    return h('button', { class: 'tile', onclick: () => p.isOwner && premiere(e) }, h('div', { class: 'state' }, h('div', null, h('b', null, `Ep ${e.number} · ${e.title}`), label)));
  }

  function premiere(e) {
    const prev = p.episodes.find((x) => x.number === e.number - 1);
    const s = p.series;
    const missing = s.characters.filter((ch) => !p.cast.some((c) => c.characterId === ch.id && c.consentValid));
    const steps = h('div', { class: 'job' });
    const bar = h('i', { style: { width: '0%' } });
    const go = h('button', { class: 'btn primary block' }, icon('play'), `Premiere Ep ${e.number}`);
    const content = h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, h('b', null, `Ep ${e.number}: ${e.title}. `), h('span', { class: 'muted' }, e.synopsis)),
      missing.length ? h('div', { class: 'notice gold' }, h('b', null, 'No approved face for: '), missing.map((m) => m.name).join(', '), '. They\'ll appear as silhouettes — only approved faces ever render. You can cast & wait, or premiere now.') : h('div', { class: 'notice' }, 'Every role has an approved face.'),
      prev && prev.status !== 'ready' ? h('div', { class: 'notice red' }, `Premiere Ep ${prev.number} first.`) : null,
      h('div', { class: 'bar' }, bar), steps, go);
    const sh = sheet(`Premiere · ${s.title}`, content);
    const drawJob = (job) => {
      bar.style.width = `${job.progress}%`;
      steps.replaceChildren(...job.steps.map((st) => h('div', { class: `job-step ${st.status}` }, h('span', { class: 'dot' }, st.status === 'done' ? '✓' : ''), st.label, st.detail ? h('small', null, st.detail) : null)));
    };
    const watch = async (jobId) => {
      const job = await api(`/api/jobs/${jobId}`);
      drawJob(job);
      if (job.status === 'running') { const t = setTimeout(() => watch(jobId), 400); timers.add(t); return; }
      if (job.status === 'failed') { go.disabled = false; go.textContent = 'Retry premiere'; toast(job.error || 'Render failed', true); return; }
      go.replaceWith(h('a', { class: 'btn gold block', href: `/watch/${e.id}`, onclick: () => sh.close() }, icon('play'), 'Watch the premiere'));
      reload();
    };
    go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = 'Rendering…';
      try { const job = await api(`/api/episodes/${e.id}/render`, { method: 'POST' }); drawJob(job); watch(job.id); }
      catch (err) { toastErr(err); go.disabled = false; go.textContent = `Premiere Ep ${e.number}`; }
    });
    if (e.status === 'rendering' && e.jobId) { go.disabled = true; go.textContent = 'Rendering…'; watch(e.jobId); }
  }

  function drawCast() {
    if (!p.series) return h('div', { class: 'pad muted' }, 'Cast opens once the Director has written your scripts.');
    return h('div', null,
      h('div', { class: 'pad', style: { paddingBottom: '4px' } }, h('div', { class: 'notice gold' }, h('b', null, 'Only approved faces render, ever. '), 'Each friend gets a text, sees the exact photo and project, and approves it themselves. They can revoke any time — future renders stop and published episodes get flagged.')),
      ...p.series.characters.map((ch) => {
        const c = castFor(ch);
        const st = c ? STATUS[c.status] : null;
        return h('div', { class: 'list-item', style: { alignItems: 'flex-start' } },
          ringed(avatar({ name: c?.friendName || ch.name }, { size: 48 }), st ? st[0] : 'seen'),
          h('div', { class: 'grow' },
            h('b', null, ch.name, ch.original ? h('span', { class: 'pill', style: { marginLeft: '6px' } }, 'original') : null),
            h('small', null, ch.role),
            c ? h('div', { style: { marginTop: '6px' } },
              h('span', { class: `pill ${st[2]}` }, st[1]), ' ',
              h('span', { class: 'small muted' }, `${c.friendName}${c.self ? ' (you)' : ''} · ${c.phoneMasked || ''}`)) : null,
            c?.receipt ? h('div', { class: 'small faint', style: { marginTop: '6px', fontFamily: 'ui-monospace, Menlo, monospace' } },
              `receipt ${c.receipt.id.slice(-8)} · ${new Date(c.receipt.approvedAt).toLocaleString()} · scope ${c.receipt.scope} · photo ${c.receipt.photoHash}… · device ${c.receipt.device}…${c.receipt.revokedAt ? ` · revoked ${new Date(c.receipt.revokedAt).toLocaleString()}` : ''}`) : null,
            c && !c.shareDefault && c.status === 'approved' ? h('div', { class: 'small', style: { color: 'var(--gold)', marginTop: '4px' } }, 'Marked not shareable outside the group') : null,
            p.isOwner ? h('div', { class: 'btn-row', style: { marginTop: '8px', flexWrap: 'wrap' } },
              !c || c.status === 'declined' || c.status === 'revoked' ? h('button', { class: 'btn small primary', onclick: () => inviteSheet(ch) }, c ? 'Recast' : 'Cast someone') : null,
              c?.status === 'invited' ? h('button', { class: 'btn small', onclick: () => resend(c) }, 'Resend text') : null,
              c?.status === 'invited' && c.self ? h('a', { class: 'btn small gold', href: c.invitePath }, 'Approve on this device') : null,
              c && (c.status === 'invited' || c.status === 'approved') ? h('button', { class: 'btn small ghost', onclick: () => removeCast(c) }, c.status === 'approved' ? 'Remove & block face' : 'Cancel invite') : null) : null));
      }));
  }

  function smsHref(phone, body) { return `sms:${phone}${isIOS ? '&' : '?'}body=${encodeURIComponent(body)}`; }

  function resend(c) {
    const link = `${location.origin}${c.invitePath}`;
    const body = `${state.me.name} wants to cast you as ${c.characterName} in "${p.series.title}" on Pocket Premiere 🎬 Tap to see the exact photo and approve (or decline): ${link}`;
    sheet('Resend invite', h('div', { class: 'stack' },
      h('p', { class: 'muted', style: { margin: 0 } }, `Texts go from your phone's Messages app to ${c.phoneMasked}.`),
      h('div', { class: 'notice small' }, 'For your privacy the full number is not shown here. Messages opens with the text filled in — pick the contact if the number is missing.'),
      h('a', { class: 'btn primary block', href: smsHref('', body) }, icon('comment'), 'Open Messages'),
      h('button', { class: 'btn block', onclick: async () => { await navigator.clipboard?.writeText(link).catch(() => {}); toast('Invite link copied'); } }, icon('link'), 'Copy invite link')));
  }

  async function removeCast(c) {
    if (!confirm(c.status === 'approved' ? `Remove ${c.friendName}? Their face is blocked from all renders and episodes they're in get flagged.` : `Cancel ${c.friendName}'s invite?`)) return;
    try { await api(`/api/cast/${c.id}`, { method: 'DELETE' }); await reload(); } catch (e) { toastErr(e); }
  }

  function inviteSheet(ch) {
    let photo = null;
    const self = h('input', { type: 'checkbox' });
    const name = h('input', { class: 'input', placeholder: 'Friend\'s name', maxlength: 40, value: ch.original ? '' : ch.name });
    const phone = h('input', { class: 'input', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '+1 555 123 4567' });
    const preview = h('div', { class: 'row' });
    const pickBtns = h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn small', onclick: async () => { photo = await pickPhoto({ capture: 'user' }); showPreview(); } }, icon('camera'), 'Take photo'),
      h('button', { type: 'button', class: 'btn small', onclick: async () => { photo = await pickPhoto(); showPreview(); } }, 'Choose photo'));
    const showPreview = () => preview.replaceChildren(photo ? h('img', { src: photo, alt: 'Selected photo', style: { width: '64px', height: '64px', borderRadius: '50%', objectFit: 'cover' } }) : '', photo ? h('span', { class: 'small muted' }, 'They\'ll see exactly this photo before approving. It stays private until they say yes.') : '');
    self.addEventListener('change', () => { name.value = self.checked ? state.me.name : ''; name.disabled = self.checked; });
    const submit = h('button', { class: 'btn primary block', type: 'submit' }, 'Create invite');
    const out = h('div');
    const form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const r = await api(`/api/projects/${id}/cast`, { method: 'POST', body: { characterId: ch.id, friendName: name.value, phone: phone.value, photo, self: self.checked } });
        form.replaceWith(h('div', { class: 'stack' },
          h('div', { class: 'notice gold' }, h('b', null, 'Invite ready. '), self.checked ? 'Approve it yourself below — same flow your friends get.' : `Send it by text to ${r.friendName || name.value}. Nothing renders until they approve.`),
          self.checked ? h('a', { class: 'btn gold block', href: r.cast.invitePath }, 'Open my approval page') : h('a', { class: 'btn primary block', href: smsHref(r.phone, r.smsBody) }, icon('comment'), 'Send text message'),
          navigator.share ? h('button', { class: 'btn block', onclick: () => navigator.share({ text: r.smsBody }).catch(() => {}) }, icon('send'), 'Share invite…') : null,
          h('button', { class: 'btn block ghost', onclick: async () => { await navigator.clipboard?.writeText(r.link).catch(() => {}); toast('Invite link copied'); } }, icon('link'), 'Copy link'),
          h('p', { class: 'small faint', style: { margin: 0 } }, 'The approval is bound to this phone number: your friend confirms its last 4 digits when they approve.')));
        reload();
      } catch (err) { toastErr(err); submit.disabled = false; }
    } },
    h('label', { class: 'check' }, self, h('span', null, 'Cast myself in this role')),
    h('label', { class: 'field' }, h('span', null, 'Who plays ', h('b', null, ch.name), '?'), name),
    h('label', { class: 'field' }, h('span', null, 'Their mobile number (the invite goes here by text)'), phone),
    h('div', { class: 'field' }, h('span', null, 'Their photo'), pickBtns), preview,
    h('div', { class: 'notice small' }, '18+ only. No celebrities, public figures, or anyone who hasn\'t approved themselves — the person in the photo must say yes from their own phone.'),
    submit, out);
    sheet(`Cast ${ch.name}`, form);
  }

  function drawScript() {
    if (!p.series) return h('div', { class: 'pad muted' }, 'No script yet.');
    return h('div', { class: 'pad stack' }, bibleCard(p.series, { compact: true }),
      p.isOwner ? h('a', { class: 'btn block', href: `/director/${id}` }, 'Revise with the Director') : null);
  }

  function drawAudit() {
    const label = (a) => ({
      project_created: 'Project created', scripts_approved: 'Scripts approved', invite_created: `Invite created for ${a.detail.friend} as ${a.detail.character} (${a.detail.phone})`,
      consent_granted: `Consent granted — receipt ${a.detail.receiptId?.slice(-8)}, scope ${a.detail.scope}, photo ${a.detail.photoHash}…`,
      consent_declined: 'Invite declined', consent_revoked: `Consent revoked by ${a.detail.friend} — ${a.detail.flaggedEpisodes?.length || 0} episode(s) flagged`,
      cast_removed: `Removed ${a.detail.friend}`, photo_replaced_by_invitee: 'Invitee replaced the photo', episode_rendered: `Episode rendered${a.detail.blocked?.length ? ` · silhouettes: ${a.detail.blocked.join(', ')}` : ''}`,
      share_approved: 'Approved sharing', share_declined: 'Declined sharing', marked_shareable: 'Marked shareable', marked_not_shareable: 'Marked not shareable',
      mp4_exported: 'MP4 exported', sequel_proposed: 'Sequel proposed', sequel_approved: 'Sequel approved', sequel_declined: 'Sequel declined',
    })[a.action] || a.action;
    return h('div', null,
      h('div', { class: 'pad small muted', style: { paddingBottom: 0 } }, 'Every consent, revocation, render and export for this project, newest first.'),
      ...(p.audit || []).map((a) => h('div', { class: 'list-item' }, h('div', { class: 'grow' }, h('b', { style: { whiteSpace: 'normal', fontWeight: 500 } }, label(a)), h('small', null, `${a.actor} · ${new Date(a.at).toLocaleString()}`)))));
  }

  function draw() {
    drawHead();
    body.replaceChildren(tab === 'cast' ? drawCast() : tab === 'script' ? drawScript() : tab === 'audit' ? drawAudit() : drawEpisodes());
  }

  draw();
  const el = h('main', { class: 'screen' },
    h('header', { class: 'topbar' },
      h('button', { class: 'iconbtn', 'aria-label': 'Back', onclick: () => (history.length > 1 ? history.back() : navigate('/studio')) }, icon('back')),
      h('div', { class: 'title' }, p.series?.title || p.title),
      p.isOwner ? h('a', { class: 'iconbtn', href: `/director/${id}`, 'aria-label': 'Director chat' }, icon('dm')) : h('span', { class: 'iconbtn' })),
    head, body);
  return { el, cleanup: () => timers.forEach(clearTimeout) };
}
