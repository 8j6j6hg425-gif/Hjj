// Bottom sheets shared by the feed, premieres and project screens:
// comments + emoji reactions, share (with the all-parties approval checklist),
// continue the story, about this episode, MP4 export.
import { api, withAuth } from '../api.js';
import { h, setKids, icon, avatar, sheet, toast, toastErr, timeAgo } from '../ui.js';
import { voiceInput } from '../voice.js';
import { ABOUT_EPISODE } from '../renderer/index.js';
import { exportSupport, recordEpisode, uploadExport, downloadUrl } from '../renderer/export.js';
import { state } from '../app.js';

const EMOJIS = ['😱', '😂', '🔥', '😭', '👏', '🍿'];

export async function openComments(ep, onChange) {
  const list = h('div');
  const bar = h('div', { class: 'emoji-bar' });
  const drawBar = () => bar.replaceChildren(...EMOJIS.map((e) => h('button', {
    class: ep.myReaction === e ? 'on' : '', 'aria-label': `React ${e}`,
    onclick: async () => { try { Object.assign(ep, await api(`/api/episodes/${ep.id}/react`, { method: 'POST', body: { emoji: e } })); drawBar(); onChange?.(ep); } catch (err) { toastErr(err); } },
  }, e, ep.reactions?.[e] ? h('small', null, ep.reactions[e]) : null)));
  drawBar();
  const input = h('textarea', { rows: 1, placeholder: `Add a comment for ${ep.owner?.name || 'the crew'}…`, 'aria-label': 'Comment' });
  const post = h('button', { class: 'send', type: 'submit' }, 'Post');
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
  const row = (c) => h('div', { class: 'comment' }, avatar(c.user, { size: 32 }), h('div', { class: 'grow' }, h('b', null, c.user?.handle), c.text, h('time', null, timeAgo(c.at))));
  sheet('Comments', h('div', null, bar, list), { foot: form });
  try {
    const cs = await api(`/api/episodes/${ep.id}/comments`);
    list.replaceChildren(...(cs.length ? cs.map(row) : [h('p', { class: 'center muted empty', style: { padding: '24px 0' } }, 'No comments yet. Start the conversation.')]));
  } catch (err) { toastErr(err); }
}

function personRow(p) {
  const label = { approved: 'Approved sharing', pending: p.userLinked ? 'Hasn\'t decided yet' : 'Waiting for them to open their invite', declined: 'Keep it in the group', not_shareable: 'Marked not shareable', revoked: 'Consent revoked' }[p.state];
  const mark = { approved: '✓', pending: '…', declined: '✕', not_shareable: '✕', revoked: '!' }[p.state];
  return h('div', { class: 'share-person' }, h('span', { class: `st ${p.state}` }, mark), h('div', { class: 'grow' }, h('b', null, `${p.name} `), h('span', { class: 'muted' }, `as ${p.character}`), h('div', { class: 'small muted' }, label)));
}

export async function openShare(epIn, onChange) {
  let ep = epIn;
  const s = sheet('Share', h('div', { class: 'muted' }, 'Loading…'));
  const draw = () => {
    const sh = ep.share || { total: 0, approved: 0, unanimous: true, people: [] };
    const meCast = sh.people.find((p) => ep._myCastIds?.includes(p.castId));
    const pct = sh.total ? (sh.approved / sh.total) * 100 : 100;
    const locked = !sh.unanimous;
    const targets = h('div', { class: 'share-targets' },
      target('link', 'Copy link', locked, async () => { const { url } = await api(`/api/episodes/${ep.id}/share-link`, { method: 'POST' }); await navigator.clipboard?.writeText(url).catch(() => {}); toast('Private link copied'); }),
      target('send', 'Share…', locked, async () => {
        const { url } = await api(`/api/episodes/${ep.id}/share-link`, { method: 'POST' });
        if (navigator.share) await navigator.share({ title: `${ep.seriesTitle} · Ep ${ep.number}`, text: 'Watch our premiere 🎬', url }).catch(() => {});
        else { await navigator.clipboard?.writeText(url).catch(() => {}); toast('Link copied — paste it anywhere'); }
      }),
      target('download', 'Save MP4', locked, () => { s.close(); openExport(ep); }));
    setKids(s.body, 
      h('div', { class: 'share-check' },
        h('div', { class: 'row' }, h('div', { class: 'grow' },
          h('div', { class: 'small', style: { fontWeight: 700, letterSpacing: '1px', color: 'var(--gold)' } }, 'EVERYONE APPROVES OR IT STAYS IN THE GROUP'),
          h('div', { class: 'count' }, sh.total ? `${sh.approved} of ${sh.total} approved` : 'No faces in this episode')),
          icon(locked ? 'lock' : 'check')),
        h('div', { class: 'meter' }, h('i', { style: { width: `${pct}%` } })),
        h('div', { class: 'small', style: { color: '#e9dcc0' } }, locked
          ? 'Sharing outside the group unlocks only when every person whose face is in this episode says yes. Anyone can say no.'
          : 'Everyone in this episode approved. You can share it outside the group.'),
        ...sh.people.map(personRow)),
      ep.flagged ? h('div', { class: 'notice red', style: { marginBottom: '12px' } }, 'A cast member revoked consent. This episode is flagged and can\'t be shared until it\'s re-rendered without them.') : null,
      meCast ? h('div', { class: 'card', style: { marginBottom: '14px' } },
        h('b', null, 'You\'re in this episode'),
        h('p', { class: 'small muted', style: { margin: '4px 0 10px' } }, 'Your call: can this episode leave the group?'),
        h('div', { class: 'btn-row' },
          h('button', { class: `btn small ${meCast.state === 'approved' ? 'gold' : ''}`, onclick: () => decide('approved') }, 'Approve sharing'),
          h('button', { class: `btn small ${meCast.state === 'declined' ? 'primary' : ''}`, onclick: () => decide('declined') }, 'Keep in group'))) : null,
      h('div', { class: 'small muted', style: { margin: '2px 0 8px' } }, locked ? 'Locked until everyone approves:' : 'Share outside the group'),
      targets,
      h('div', { class: 'notice', style: { marginTop: '8px' } }, h('b', null, 'Inside the group: '), 'everyone in the cast & crew already sees it in their feed.'));
  };
  const decide = async (decision) => {
    try { ep = { ...ep, ...(await api(`/api/episodes/${ep.id}/share-approval`, { method: 'POST', body: { decision } })) }; ep._myCastIds = epIn._myCastIds; draw(); onChange?.(ep); } catch (err) { toastErr(err); }
  };
  try {
    const full = await api(`/api/episodes/${ep.id}`);
    const project = await api(`/api/projects/${ep.projectId}`);
    ep = { ...ep, ...full, _myCastIds: project.cast.filter((c) => c.isMe).map((c) => c.id) };
    epIn._myCastIds = ep._myCastIds;
    draw();
  } catch (err) { toastErr(err); s.close(); }
}

function target(ic, label, locked, fn) {
  return h('button', { class: `share-target${locked ? ' locked' : ''}`, 'aria-disabled': String(locked), onclick: async () => {
    if (locked) { toast('Locked until everyone in the episode approves sharing', true); return; }
    try { await fn(); } catch (err) { toastErr(err); }
  } }, h('div', { class: 'ic' }, icon(locked ? 'lock' : ic)), label);
}

export function openExport(ep) {
  const sup = exportSupport();
  const cv = h('canvas', { style: { width: '100%', maxWidth: '220px', aspectRatio: '9/16', borderRadius: '12px', background: '#000', display: 'block', margin: '0 auto 12px' } });
  const bar = h('i', { style: { width: '0%' } });
  const msg = h('p', { class: 'small muted center' });
  const ctrl = new AbortController();
  const startBtn = h('button', { class: 'btn primary block' }, 'Record 90-second MP4');
  const body = h('div', null,
    h('div', { class: 'notice', style: { marginBottom: '12px' } }, 'Exports record the animatic in real time (90 s): picture, score, stingers and burned-in captions. Character voices use your device\'s speech engine, which browsers can\'t record — they play in the app but aren\'t in the file.'),
    cv, h('div', { class: 'bar', style: { margin: '6px 0 10px' } }, bar), msg,
    sup.ok ? startBtn : h('div', { class: 'notice red' }, sup.reason));
  const s = sheet('Save MP4', body, { onClose: () => ctrl.abort() });
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    msg.textContent = sup.native ? 'Recording MP4… keep this screen open.' : 'Recording… keep this screen open. The server will convert it to MP4.';
    try {
      const full = await api(`/api/episodes/${ep.id}`);
      const blob = await recordEpisode(full.manifest, cv, { signal: ctrl.signal, onProgress: (p) => { bar.style.width = `${(p * 100).toFixed(1)}%`; msg.textContent = `Recording… ${Math.round(p * 90)} / 90 s`; } });
      msg.textContent = sup.native ? 'Uploading…' : 'Converting to MP4…';
      const out = await uploadExport(ep.id, blob);
      const href = downloadUrl(out.url);
      msg.replaceChildren(`Done — ${(out.bytes / 1e6).toFixed(1)} MB MP4${out.converted ? ' (converted on the server)' : ''}.`);
      startBtn.replaceWith(h('a', { class: 'btn gold block', href, download: '', 'data-export-ready': '1' }, icon('download'), 'Download MP4'));
    } catch (err) {
      if (err.name !== 'AbortError') { toastErr(err); msg.textContent = err.message; startBtn.disabled = false; }
    }
  });
  return s;
}

export function openContinue(ep, onDone) {
  const field = h('textarea', { class: 'input', rows: 4, placeholder: 'What happens next? e.g. "Maya finds a second lighthouse on the other side of the island"', 'aria-label': 'Next episode idea' });
  const v = voiceInput(field);
  const go = h('button', { class: 'btn primary block' }, icon('sparkle'), 'Send to the Director');
  const out = h('div');
  const s = sheet('Continue the story', h('div', { class: 'stack' },
    h('p', { class: 'muted', style: { margin: 0 } }, `Pitch the next episode of ${ep.seriesTitle}. The Director drafts it, and ${ep.owner?.name || 'the creator'} approves it.`),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, field), v.button), v.status, go, out));
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = 'The Director is drafting…';
    try {
      const prop = await api(`/api/projects/${ep.projectId}/proposals`, { method: 'POST', body: { idea: field.value } });
      out.replaceChildren(h('div', { class: 'notice gold' }, h('b', null, `Drafted: Ep ${prop.episode.number} “${prop.episode.title}”. `), prop.episode.synopsis, h('div', { class: 'small', style: { marginTop: '6px' } }, 'Sent to the creator for approval.')));
      go.remove();
      onDone?.(prop);
    } catch (err) { toastErr(err); go.disabled = false; go.textContent = 'Send to the Director'; }
  });
  return s;
}

export function openAbout(ep, manifest) {
  const m = manifest || {};
  sheet('About this episode', h('div', { class: 'stack' },
    h('p', { style: { margin: 0 } }, ABOUT_EPISODE),
    h('div', { class: 'card small' },
      h('div', null, h('b', null, 'Renderer: '), m.renderer || 'animatic-v1'),
      h('div', null, h('b', null, 'Scene art: '), m.sceneArtProvider || state.config?.sceneArt || '—'),
      h('div', null, h('b', null, 'Script: '), m.director === 'claude' ? 'Claude Director' : 'Offline Director (built-in templates)'),
      h('div', null, h('b', null, 'Voices: '), 'Your device\'s text-to-speech'),
      h('div', null, h('b', null, 'Faces: '), 'Only cast members with a valid consent receipt. Others appear as silhouettes.'),
      m.renderedAt ? h('div', null, h('b', null, 'Rendered: '), new Date(m.renderedAt).toLocaleString()) : null),
    h('a', { class: 'btn ghost block', href: '/privacy' }, icon('shield'), 'Data use & consent')));
}

export { withAuth };
