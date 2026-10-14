// Project page — laid out like a profile, inside the shell. Tabs: Premiere
// (episodes, auto-rendered), Share (all-parties approval per episode), Cast &
// consent (receipts), Script, Audit trail.
import { api, withAuth } from '../api.js';
import { h, setKids, icon, avatar, ringed, toast, toastErr } from '../ui.js';
import { t } from '../i18n.js';
import { navigate, kickRenders } from '../app.js';
import { bibleCard } from './director.js';
import { openContinue, openShare } from './sheets.js';
import { stepper } from './stepper.js';
import { styleLabel } from './wizard.js';

const STATUS = {
  invited: ['pending', 'Invite sent — waiting', 'warn'],
  approved: ['', 'Approved ✓', 'ok'],
  declined: ['seen', 'Declined — recast', 'bad'],
  revoked: ['revoked', 'Revoked — recast', 'bad'],
  removed: ['seen', 'Removed', 'bad'],
};

export async function render({ params }) {
  const id = params[0];
  let p = await api(`/api/projects/${id}`);
  let tab = new URLSearchParams(location.search).get('tab') || 'episodes';
  const body = h('div');
  const head = h('div');
  const steps = h('div');
  let jobs = [];

  async function reload() { p = await api(`/api/projects/${id}`); draw(); }

  function drawHead() {
    const s = p.series;
    const approved = p.cast.filter((c) => c.consentValid).length;
    const ready = p.episodes.filter((e) => e.renderedAt);
    setKids(head,
      h('div', { class: 'profile-head' },
        ringed(avatar({ name: s?.title || p.title || '★' }, { cls: 'big', photo: ready[0]?.poster })),
        h('div', { class: 'profile-stats' },
          h('div', null, h('b', null, ready.length), h('span', null, t('premieres'))),
          h('div', null, h('b', null, p.cast.filter((c) => c.status !== 'removed').length), h('span', null, t('cast'))),
          h('div', null, h('b', null, approved), h('span', null, t('approved'))))),
      h('div', { class: 'profile-bio' },
        h('b', null, s?.title || p.title || t('Untitled movie')),
        h('div', { class: 'genre' }, `${p.genre ? styleLabel(p.genre) : t('In development')} · @${p.owner.handle}`),
        s ? h('div', { style: { marginTop: '4px' } }, s.logline) : p.idea ? h('div', { class: 'muted' }, p.idea) : null),
      h('div', { class: 'btn-row', style: { padding: '0 16px 12px' } },
        p.isOwner ? h('a', { class: 'btn small', href: p.interview ? `/director/${id}` : `/new/${id}/${p.current === 'generate' ? 'idea' : p.current}` }, t('Director chat')) : null,
        p.isOwner ? h('a', { class: 'btn small', href: `/new/${id}/cast` }, t('Add cast')) : null,
        s && ready.length ? h('button', { class: 'btn small', onclick: () => openContinue({ projectId: id, seriesTitle: s.title, owner: p.owner }, () => reload()) }, t('Continue story')) : null),
      h('div', { class: 'seg', role: 'tablist' },
        ...[['episodes', 'reels', 'Premiere'], ['share', 'send', 'Share'], ['cast', 'user', 'Cast & consent'], ['script', 'doc', 'Script'], ['audit', 'shield', 'Audit trail']].map(([k, ic, label]) =>
          h('button', { class: tab === k ? 'on' : '', role: 'tab', 'aria-selected': String(tab === k), 'aria-label': t(label), title: t(label), onclick: () => setTab(k) }, icon(ic)))));
  }

  function setTab(k) { tab = k; history.replaceState({}, '', `/p/${id}?tab=${k}`); draw(); }

  // ── Premiere (step 5): episodes render automatically ──
  function drawEpisodes() {
    if (!p.series) {
      return h('div', { class: 'pad stack' }, h('div', { class: 'notice gold' }, t('Episodes render automatically the moment the Director writes the script.')),
        p.isOwner ? h('a', { class: 'btn primary block', href: p.interview ? `/director/${id}` : `/new/${id}/${p.current}` }, t('Continue the steps')) : null);
    }
    const pending = p.proposals.filter((x) => x.status === 'pending');
    return h('div', null,
      p.isOwner && pending.length ? h('div', { class: 'pad stack', style: { paddingBottom: 0 } },
        h('b', null, t('Sequel pitches')),
        ...pending.map((x) => h('div', { class: 'card' },
          h('div', { class: 'row' }, avatar(x.proposer, { size: 28 }), h('div', { class: 'grow' }, h('b', null, x.proposer?.name), h('div', { class: 'small muted' }, `“${x.idea}”`))),
          h('div', { class: 'small', style: { margin: '8px 0' } }, h('b', null, `${t('Director’s draft')} — Ep ${x.episode.number}: ${x.episode.title}. `), x.episode.synopsis),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn small gold', onclick: async () => { try { p = await api(`/api/proposals/${x.id}/approve`, { method: 'POST' }); toast(t('Added as the next episode — rendering now')); draw(); kickRenders(); } catch (e) { toastErr(e); } } }, t('Approve')),
            h('button', { class: 'btn small', onclick: async () => { try { p = await api(`/api/proposals/${x.id}/decline`, { method: 'POST' }); draw(); } catch (e) { toastErr(e); } } }, t('Decline')))))) : null,
      h('div', { class: 'grid', style: { marginTop: '2px' } }, ...p.episodes.map(tile)));
  }

  function tile(e) {
    const live = jobs.find((j) => j.episodeId === e.id);
    const job = live || e.job;
    if (e.renderedAt && !(job && (job.status === 'running' || job.status === 'queued'))) {
      return h('a', { class: 'tile', href: `/watch/${e.id}` }, e.poster ? h('img', { src: withAuth(e.poster), alt: '' }) : null,
        h('span', { class: 'lbl' }, icon('reels'), `Ep ${e.number}`),
        e.flagged ? h('span', { class: 'pill bad', style: { position: 'absolute', top: '6px', left: '6px' } }, t('Flagged')) : null);
    }
    const failed = job?.status === 'failed' || e.status === 'failed';
    const label = failed ? (job?.error || t('Render failed')) : job?.status === 'running' ? `${t('Rendering…')} ${job.progress}%` : t('Queued');
    return h('div', { class: 'tile' }, h('div', { class: 'state' }, h('div', null,
      h('b', null, `Ep ${e.number} · ${e.title}`), label,
      job?.status === 'running' ? h('div', { class: 'bar', style: { marginTop: '8px' } }, h('i', { style: { width: `${job.progress}%` } })) : null,
      failed && p.isOwner ? h('button', { class: 'btn small primary', style: { marginTop: '8px' }, onclick: async () => { try { await api(`/api/episodes/${e.id}/render`, { method: 'POST' }); kickRenders(); setTimeout(reload, 300); } catch (err) { toastErr(err); } } }, t('Retry')) : null)));
  }

  // ── Share (step 6): every episode, with its live approval checklist ──
  function drawShare() {
    const ready = p.episodes.filter((e) => e.renderedAt);
    if (!ready.length) return h('div', { class: 'pad' }, h('div', { class: 'notice' }, t('Share unlocks once an episode has rendered.')));
    return h('div', { class: 'pad stack' },
      h('div', { class: 'notice gold' }, h('b', null, t('Everyone approves or it stays in the group. ')), t('An episode can leave the group only when every person whose face is in it says yes. Anyone can say no.')),
      ...ready.map((e) => {
        const sh = e.share || { total: 0, approved: 0, unanimous: true, people: [] };
        return h('div', { class: 'card stack' },
          h('div', { class: 'row' },
            e.poster ? h('img', { src: withAuth(e.poster), alt: '', style: { width: '48px', height: '85px', objectFit: 'cover', borderRadius: '8px' } }) : null,
            h('div', { class: 'grow' }, h('b', null, `Ep ${e.number} · ${e.title}`),
              h('div', { class: 'small', style: { color: sh.unanimous ? 'var(--ok)' : 'var(--gold)' } }, sh.total ? (sh.unanimous ? `✓ ${t('Everyone approved sharing')}` : `🔒 ${t('{a} of {b} approved sharing', { a: sh.approved, b: sh.total })}`) : t('No faces in this episode')),
              e.flagged ? h('div', { class: 'small', style: { color: '#ff8a8c' } }, t('Flagged — a cast member revoked consent')) : null),
            h('button', { class: `btn small ${sh.unanimous && !e.flagged ? 'gold' : ''}`, onclick: () => openShare(e, (u) => { Object.assign(e, u); draw(); }) }, icon(sh.unanimous && !e.flagged ? 'send' : 'lock'), t('Share'))),
          sh.total ? h('div', { class: 'bar' }, h('i', { style: { width: `${(sh.approved / sh.total) * 100}%` } })) : null);
      }));
  }

  // ── Cast & consent ──
  function drawCast() {
    const list = p.cast.filter((c) => c.status !== 'removed');
    return h('div', null,
      h('div', { class: 'pad', style: { paddingBottom: '4px' } }, h('div', { class: 'notice gold' }, h('b', null, t('Only approved faces render, ever. ')), t('Each friend approves their own face by text and can revoke any time — future renders stop and published episodes get flagged.'))),
      !list.length ? h('div', { class: 'pad muted' }, t('No cast yet.')) : null,
      ...list.map((c) => {
        const st = STATUS[c.status] || STATUS.invited;
        return h('div', { class: 'list-item', style: { alignItems: 'flex-start' } },
          ringed(avatar({ name: c.friendName }, { size: 48, photo: c.avatar }), st[0]),
          h('div', { class: 'grow' },
            h('b', null, c.friendName, c.characterName ? h('span', { class: 'muted', style: { fontWeight: 400 } }, ` · ${t('as {character}', { character: c.characterName })}`) : null),
            h('div', { style: { marginTop: '4px' } }, h('span', { class: `pill ${st[2]}` }, t(st[1])), ' ', h('span', { class: 'small muted' }, c.phoneMasked || '')),
            c.receipt ? h('div', { class: 'small faint', style: { marginTop: '6px', fontFamily: 'ui-monospace, Menlo, monospace', whiteSpace: 'normal' } },
              `${t('receipt')} ${c.receipt.id.slice(-8)} · ${new Date(c.receipt.approvedAt).toLocaleString()} · ${t('scope')} ${c.receipt.scope} · ${t('photos')} ${c.receipt.photos} · ${t('photo')} ${c.receipt.photoHash}… · ${t('device')} ${c.receipt.device}…${c.receipt.revokedAt ? ` · ${t('revoked')} ${new Date(c.receipt.revokedAt).toLocaleString()}` : ''}`) : null,
            c.status === 'approved' && !c.shareDefault ? h('div', { class: 'small', style: { color: 'var(--gold)', marginTop: '4px' } }, t('Marked not shareable outside the group')) : null,
            c.isMe && c.invitePath ? h('a', { class: 'btn small', href: c.invitePath, style: { marginTop: '6px' } }, t('Manage my consent')) : null));
      }),
      p.isOwner ? h('div', { class: 'pad' }, h('a', { class: 'btn block', href: `/new/${id}/cast` }, icon('plus'), t('Invite more cast'))) : null);
  }

  function drawScript() {
    if (!p.series) return h('div', { class: 'pad muted' }, t('No script yet.'));
    return h('div', { class: 'pad stack' }, bibleCard(p.series, { compact: true }),
      p.isOwner ? h('a', { class: 'btn block', href: `/director/${id}` }, t('Refine with the Director')) : null);
  }

  function drawAudit() {
    const L = {
      project_created: () => t('Project created'), invite_created: (d) => t('Invite created for {friend} ({phone})', d),
      consent_granted: (d) => t('Consent granted — receipt {r}, scope {scope}, photo {hash}…', { r: d.receiptId?.slice(-8), scope: d.scope, hash: d.photoHash }),
      photos_added: (d) => t('{n} extra photo(s) added to the consent receipt', { n: d.count }),
      consent_declined: () => t('Invite declined'), consent_revoked: (d) => t('Consent revoked by {friend} — {n} episode(s) flagged', { friend: d.friend, n: d.flaggedEpisodes?.length || 0 }),
      role_recast: (d) => t('Role recast: {from} → {to}', d), cast_removed: (d) => t('Removed {friend}', d), photo_replaced_by_invitee: () => t('Invitee replaced the photo'),
      episode_rendered: (d) => t('Ep {n} rendered', { n: d.number || '' }), share_approved: () => t('Approved sharing'), share_declined: () => t('Declined sharing'),
      share_link_created: () => t('Private share link created'), marked_shareable: () => t('Marked shareable'), marked_not_shareable: () => t('Marked not shareable'),
      mp4_exported: () => t('MP4 exported'), sequel_proposed: () => t('Sequel proposed'), sequel_approved: () => t('Sequel approved'), sequel_declined: () => t('Sequel declined'),
    };
    return h('div', null,
      h('div', { class: 'pad small muted', style: { paddingBottom: 0 } }, t('Every consent, revocation, render, share and export for this project, newest first.')),
      ...(p.audit || []).map((a) => h('div', { class: 'list-item' }, h('div', { class: 'grow' }, h('b', { style: { whiteSpace: 'normal', fontWeight: 500 } }, (L[a.action] || (() => a.action))(a.detail || {})), h('small', null, `${a.actor} · ${new Date(a.at).toLocaleString()}`)))));
  }

  function draw() {
    setKids(steps, stepper(p, tab === 'share' ? 'share' : tab === 'episodes' ? 'premiere' : null));
    drawHead();
    body.replaceChildren(tab === 'cast' ? drawCast() : tab === 'script' ? drawScript() : tab === 'audit' ? drawAudit() : tab === 'share' ? drawShare() : drawEpisodes());
  }

  const onJobs = (e) => {
    const mine = e.detail.filter((j) => j.projectId === id);
    const changed = JSON.stringify(mine.map((j) => [j.id, j.status, j.progress])) !== JSON.stringify(jobs.map((j) => [j.id, j.status, j.progress]));
    const finished = jobs.some((j) => !mine.find((m) => m.id === j.id));
    jobs = mine;
    if (finished) reload(); else if (changed && tab === 'episodes') body.replaceChildren(drawEpisodes());
  };
  document.addEventListener('pp:renders', onJobs);
  draw();
  const el = h('div', { class: 'screen' },
    h('div', { class: 'subbar' },
      h('button', { class: 'iconbtn', 'aria-label': t('Back'), onclick: () => (history.length > 1 ? history.back() : navigate('/studio')) }, icon('back')),
      h('div', { class: 'title' }, p.series?.title || p.title || t('Untitled movie'))),
    steps, head, body);
  return { el, stories: { projectId: id, isOwner: p.isOwner }, cleanup: () => document.removeEventListener('pp:renders', onJobs) };
}
