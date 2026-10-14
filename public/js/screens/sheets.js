// Bottom sheets shared by the feed, premieres and project screens:
// comments + emoji reactions, share (with the all-parties approval checklist),
// continue the story, about this episode, MP4 export.
import { api } from '../api.js';
import { h, setKids, icon, avatar, sheet, toast, toastErr, timeAgo } from '../ui.js';
import { t } from '../i18n.js';
import { voiceInput } from '../voice.js';
import { ABOUT_EPISODE } from '../renderer/index.js';
import { exportSupport, recordEpisode, uploadExport, downloadUrl } from '../renderer/export.js';
import { state } from '../app.js';

const EMOJIS = ['😱', '😂', '🔥', '😭', '👏', '🍿'];

export async function openComments(ep, onChange) {
  const list = h('div');
  const bar = h('div', { class: 'emoji-bar' });
  const drawBar = () => bar.replaceChildren(...EMOJIS.map((e) => h('button', {
    class: ep.myReaction === e ? 'on' : '', 'aria-label': `${t('React')} ${e}`,
    onclick: async () => { try { Object.assign(ep, await api(`/api/episodes/${ep.id}/react`, { method: 'POST', body: { emoji: e } })); drawBar(); onChange?.(ep); } catch (err) { toastErr(err); } },
  }, e, ep.reactions?.[e] ? h('small', null, ep.reactions[e]) : null)));
  drawBar();
  const input = h('textarea', { rows: 1, placeholder: t('Add a comment…'), 'aria-label': t('Comment') });
  const post = h('button', { class: 'send', type: 'submit' }, t('Post'));
  const row = (c) => h('div', { class: 'comment' }, avatar(c.user, { size: 32 }), h('div', { class: 'grow' }, h('b', null, c.user?.handle), c.text, h('time', null, timeAgo(c.at))));
  const form = h('form', { class: 'composer', style: { margin: 0 }, onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    post.disabled = true;
    try {
      const c = await api(`/api/episodes/${ep.id}/comments`, { method: 'POST', body: { text: input.value } });
      input.value = ''; ep.comments++; list.querySelector('.empty')?.remove(); list.append(row(c)); onChange?.(ep);
      list.lastChild.scrollIntoView({ block: 'end' });
    } catch (err) { toastErr(err); }
    post.disabled = false;
  } }, avatar(state.me, { size: 32 }), input, post);
  sheet(t('Comments'), h('div', null, bar, list), { foot: form });
  try {
    const cs = await api(`/api/episodes/${ep.id}/comments`);
    list.replaceChildren(...(cs.length ? cs.map(row) : [h('p', { class: 'center muted empty', style: { padding: '24px 0' } }, t('No comments yet. Start the conversation.'))]));
  } catch (err) { toastErr(err); }
}

function personRow(p) {
  const label = { approved: t('Approved sharing'), pending: p.userLinked ? t('Hasn’t decided yet') : t('Waiting for them to open their invite'), declined: t('Keep it in the group'), not_shareable: t('Marked not shareable'), revoked: t('Consent revoked') }[p.state];
  const mark = { approved: '✓', pending: '…', declined: '✕', not_shareable: '✕', revoked: '!' }[p.state];
  return h('div', { class: 'share-person' }, h('span', { class: `st ${p.state}` }, mark), h('div', { class: 'grow' }, h('b', null, `${p.name} `), p.character ? h('span', { class: 'muted' }, t('as {character}', { character: p.character })) : null, h('div', { class: 'small muted' }, label)));
}

function target(ic, label, locked, fn) {
  return h('button', { class: `share-target${locked ? ' locked' : ''}`, 'aria-disabled': String(locked), onclick: async () => {
    if (locked) { toast(t('Locked until everyone in the episode approves sharing'), true); return; }
    try { await fn(); } catch (err) { toastErr(err); }
  } }, h('div', { class: 'ic' }, icon(locked ? 'lock' : ic)), label);
}

export async function openShare(epIn, onChange) {
  let ep = epIn;
  const s = sheet(t('Share'), h('div', { class: 'muted' }, t('Loading…')));
  const draw = () => {
    const sh = ep.share || { total: 0, approved: 0, unanimous: true, people: [] };
    const meCast = sh.people.find((p) => ep._myCastIds?.includes(p.castId));
    const pct = sh.total ? (sh.approved / sh.total) * 100 : 100;
    const locked = !sh.unanimous;
    setKids(s.body,
      h('div', { class: 'share-check' },
        h('div', { class: 'row' }, h('div', { class: 'grow' },
          h('div', { class: 'small', style: { fontWeight: 700, letterSpacing: '1px', color: 'var(--gold)' } }, t('EVERYONE APPROVES OR IT STAYS IN THE GROUP')),
          h('div', { class: 'count' }, sh.total ? t('{a} of {b} approved', { a: sh.approved, b: sh.total }) : t('No faces in this episode'))),
        icon(locked ? 'lock' : 'check')),
        h('div', { class: 'meter' }, h('i', { style: { width: `${pct}%` } })),
        h('div', { class: 'small', style: { color: '#e9dcc0' } }, locked
          ? t('Sharing outside the group unlocks only when every person whose face is in this episode says yes. Anyone can say no.')
          : t('Everyone in this episode approved. You can share it outside the group.')),
        ...sh.people.map(personRow)),
      ep.flagged ? h('div', { class: 'notice red', style: { marginBottom: '12px' } }, t('A cast member revoked consent. This episode is flagged and can’t be shared until it’s re-rendered without them.')) : null,
      meCast ? h('div', { class: 'card', style: { marginBottom: '14px' } },
        h('b', null, t('You’re in this episode')),
        h('p', { class: 'small muted', style: { margin: '4px 0 10px' } }, t('Your call: can this episode leave the group?')),
        h('div', { class: 'btn-row' },
          h('button', { class: `btn small ${meCast.state === 'approved' ? 'gold' : ''}`, onclick: () => decide('approved') }, t('Approve sharing')),
          h('button', { class: `btn small ${meCast.state === 'declined' ? 'primary' : ''}`, onclick: () => decide('declined') }, t('Keep in group')))) : null,
      h('div', { class: 'small muted', style: { margin: '2px 0 8px' } }, locked ? t('Locked until everyone approves:') : t('Share outside the group')),
      h('div', { class: 'share-targets' },
        target('link', t('Copy link'), locked, async () => { const { url } = await api(`/api/episodes/${ep.id}/share-link`, { method: 'POST' }); await navigator.clipboard?.writeText(url).catch(() => {}); toast(t('Private link copied')); }),
        target('send', t('Share…'), locked, async () => {
          const { url } = await api(`/api/episodes/${ep.id}/share-link`, { method: 'POST' });
          if (navigator.share) await navigator.share({ title: `${ep.seriesTitle} · Ep ${ep.number}`, text: t('Watch our premiere 🎬'), url }).catch(() => {});
          else { await navigator.clipboard?.writeText(url).catch(() => {}); toast(t('Link copied — paste it anywhere')); }
        }),
        target('download', t('Save MP4'), locked, () => { s.close(); openExport(ep); })),
      h('div', { class: 'notice', style: { marginTop: '8px' } }, h('b', null, t('Inside the group: ')), t('everyone in the cast & crew already sees it in their feed.')));
  };
  const decide = async (decision) => {
    try { ep = { ...ep, ...(await api(`/api/episodes/${ep.id}/share-approval`, { method: 'POST', body: { decision } })), _myCastIds: ep._myCastIds }; draw(); onChange?.(ep); } catch (err) { toastErr(err); }
  };
  try {
    const [full, project] = await Promise.all([api(`/api/episodes/${ep.id}`), api(`/api/projects/${ep.projectId}`)]);
    ep = { ...ep, ...full, _myCastIds: project.cast.filter((c) => c.isMe).map((c) => c.id) };
    epIn._myCastIds = ep._myCastIds;
    draw();
  } catch (err) { toastErr(err); s.close(); }
}

export function openExport(ep) {
  const sup = exportSupport();
  const cv = h('canvas', { style: { width: '100%', maxWidth: '220px', aspectRatio: '9/16', borderRadius: '12px', background: '#000', display: 'block', margin: '0 auto 12px' } });
  const bar = h('i', { style: { width: '0%' } });
  const msg = h('p', { class: 'small muted center' });
  const ctrl = new AbortController();
  const startBtn = h('button', { class: 'btn primary block' }, t('Record 90-second MP4'));
  const body = h('div', null,
    h('div', { class: 'notice', style: { marginBottom: '12px' } }, t('Exports record the animatic in real time (90 s): picture, score, stingers and burned-in captions, with your cast’s approved photos rotated across scenes. Character voices use your device’s speech engine, which browsers can’t record — they play in the app but aren’t in the file.')),
    cv, h('div', { class: 'bar', style: { margin: '6px 0 10px' } }, bar), msg,
    sup.ok ? startBtn : h('div', { class: 'notice red' }, t(sup.reason)));
  sheet(t('Save MP4'), body, { onClose: () => ctrl.abort() });
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    msg.textContent = sup.native ? t('Recording MP4… keep this screen open.') : t('Recording… keep this screen open. The server will convert it to MP4.');
    try {
      const full = await api(`/api/episodes/${ep.id}`);
      const blob = await recordEpisode(full.manifest, cv, { signal: ctrl.signal, onProgress: (p) => { bar.style.width = `${(p * 100).toFixed(1)}%`; msg.textContent = t('Recording… {s} / 90 s', { s: Math.round(p * 90) }); } });
      msg.textContent = t('Converting to MP4…');
      const out = await uploadExport(ep.id, blob);
      msg.replaceChildren(t('Done — {mb} MB MP4.', { mb: (out.bytes / 1e6).toFixed(1) }));
      startBtn.replaceWith(h('a', { class: 'btn gold block', href: downloadUrl(out.url), download: '', 'data-export-ready': '1' }, icon('download'), t('Download MP4')));
    } catch (err) {
      if (err.name !== 'AbortError') { toastErr(err); msg.textContent = err.message; startBtn.disabled = false; }
    }
  });
}

export function openContinue(ep, onDone) {
  const field = h('textarea', { class: 'input', rows: 4, placeholder: t('What happens next? e.g. “Maya finds a second lighthouse on the other side of the island”'), 'aria-label': t('Next episode idea') });
  const v = voiceInput(field);
  const go = h('button', { class: 'btn primary block' }, icon('sparkle'), t('Send to the Director'));
  const out = h('div');
  sheet(t('Continue the story'), h('div', { class: 'stack' },
    h('p', { class: 'muted', style: { margin: 0 } }, t('Pitch the next episode. The Director drafts it, and the creator approves it.')),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, field), v.button), v.status, go, out));
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = t('The Director is drafting…');
    try {
      const prop = await api(`/api/projects/${ep.projectId}/proposals`, { method: 'POST', body: { idea: field.value } });
      out.replaceChildren(h('div', { class: 'notice gold' }, h('b', null, `${t('Drafted')}: Ep ${prop.episode.number} “${prop.episode.title}”. `), prop.episode.synopsis, h('div', { class: 'small', style: { marginTop: '6px' } }, t('Sent to the creator for approval.'))));
      go.remove();
      onDone?.(prop);
    } catch (err) { toastErr(err); go.disabled = false; go.textContent = t('Send to the Director'); }
  });
}

export function openAbout(ep, manifest) {
  const m = manifest || {};
  sheet(t('About this episode'), h('div', { class: 'stack' },
    h('p', { style: { margin: 0 } }, t(ABOUT_EPISODE)),
    h('div', { class: 'card small' },
      h('div', null, h('b', null, `${t('Renderer')}: `), m.renderer || 'animatic-v1', ' · ', h('code', null, 'RendererSeam')),
      h('div', null, h('b', null, `${t('Scene art')}: `), t(m.sceneArtProvider || state.config?.sceneArt || '—')),
      h('div', null, h('b', null, `${t('Script')}: `), m.director === 'claude' ? t('Claude Director') : t('Offline Director (built-in templates)')),
      h('div', null, h('b', null, `${t('Voices')}: `), t('Your device’s text-to-speech, in the episode’s language')),
      h('div', null, h('b', null, `${t('Faces')}: `), t('Only cast members with a valid consent receipt, rotating their approved photos. Others appear as silhouettes.')),
      m.renderedAt ? h('div', null, h('b', null, `${t('Rendered')}: `), new Date(m.renderedAt).toLocaleString()) : null),
    h('a', { class: 'btn ghost block', href: '/privacy' }, icon('shield'), t('Data use & consent'))));
}
