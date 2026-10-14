// The Director interview as a DM thread.
import { api } from '../api.js';
import { h, icon, avatar, toastErr } from '../ui.js';
import { navigate, state } from '../app.js';
import { voiceInput } from '../voice.js';

const DIRECTOR = { name: 'The Director' };
const SEG_LABEL = { coldOpen: 'Cold open', act1: 'Act I', act2: 'Act II', act3: 'Act III' };

export function bibleCard(series, { compact = false } = {}) {
  const shot = (s) => h('div', { class: 'shot' }, h('div', { class: 'v' }, s.visual), ...s.dialogue.map((d) => h('div', null, h('b', null, `${d.character}: `), d.line)));
  return h('div', { class: 'bible', style: compact ? { margin: 0 } : null },
    h('div', { class: 'bible-cover' },
      h('div', { class: 'k' }, `Series bible · ${series.genre}`),
      h('h3', null, series.title),
      h('p', null, series.logline)),
    h('div', { class: 'bible-sec' }, h('h4', null, 'Cast of characters'),
      ...series.characters.map((c) => h('div', { class: 'char' }, h('b', null, c.name), h('span', { class: 'muted' }, `${c.role}${c.original ? ' · original' : ''}`)))),
    h('div', { class: 'bible-sec' }, h('h4', null, 'Setting · tone · twist'),
      h('div', null, `${series.setting} · ${series.tone}`), h('div', { class: 'muted small', style: { marginTop: '4px' } }, `Twist: ${series.twist}`)),
    h('div', { class: 'bible-sec' }, h('h4', null, `Arc · ${series.episodes.length} × 90 s`),
      ...series.arc.map((a, i) => h('div', { class: 'small', style: { padding: '2px 0' } }, h('b', null, `Ep ${i + 1} `), a))),
    ...series.episodes.map((ep) => h('details', { class: 'ep-script' },
      h('summary', null, h('span', { class: 'n' }, ep.number), h('div', { class: 'grow' }, h('b', null, ep.title), h('div', { class: 'small muted' }, 'Tap for the script & shot list'))),
      h('div', { class: 'body' },
        h('div', { class: 'seg-label' }, ep.number === 1 ? 'Cold open → Title → Opening credits' : 'Previously on → Cold open → Title'),
        ...ep.coldOpen.map(shot),
        ...ep.acts.flatMap((act, i) => [h('div', { class: 'seg-label' }, SEG_LABEL[`act${i + 1}`]), ...act.map(shot)]),
        h('div', { class: 'seg-label' }, ep.cliffhanger.kind === 'button' ? 'Button' : 'Cliffhanger'),
        h('div', null, ep.cliffhanger.line),
        h('div', { class: 'seg-label' }, 'End card')))));
}

export async function render({ params }) {
  const id = params[0];
  let p = await api(`/api/projects/${id}`);
  let poll = null;
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  const chips = h('div', { class: 'chat-chips' });
  const status = h('small', { class: 'muted' });
  const field = h('textarea', { rows: 1, placeholder: 'Message the Director…', 'aria-label': 'Message the Director' });
  const v = voiceInput(field);
  const send = h('button', { class: 'send', type: 'submit' }, 'Send');
  const form = h('form', { class: 'composer' }, h('span', { class: 'cam' }, icon('camera')), field, v.button, send);
  const grow = () => { field.style.height = 'auto'; field.style.height = `${Math.min(120, field.scrollHeight)}px`; };
  field.addEventListener('input', grow);

  async function say(text) {
    const t = String(text || '').trim();
    if (!t) return;
    field.value = ''; grow(); v.stop();
    send.disabled = true;
    try { p = await api(`/api/projects/${id}/director`, { method: 'POST', body: { message: t } }); draw(); }
    catch (e) { toastErr(e); }
    send.disabled = false;
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); say(field.value); });

  async function approve() {
    try { p = await api(`/api/projects/${id}/approve`, { method: 'POST' }); draw(); } catch (e) { toastErr(e); }
  }

  function draw() {
    const msgs = p.interview.messages;
    const lastDirectorIdx = msgs.map((m) => m.from).lastIndexOf('director');
    const latestBible = msgs.map((m) => m.card).lastIndexOf('bible');
    const rows = [h('div', { class: 'chat-head' },
      avatar(DIRECTOR),
      h('b', { style: { fontSize: '17px' } }, 'The Director'),
      h('div', { class: 'small muted' }, `${state.config?.director?.label || 'Director'} · writes your series`),
      state.config?.director?.engine === 'offline' ? h('div', { class: 'small faint', style: { maxWidth: '300px', marginTop: '6px' } }, state.config.director.note) : null,
      h('a', { class: 'btn small', href: `/p/${id}`, style: { marginTop: '12px' } }, 'View project'))];
    msgs.forEach((m, i) => {
      const mine = m.from === 'user';
      const nextSame = msgs[i + 1]?.from === m.from;
      rows.push(h('div', { class: `bubble-row${mine ? ' me' : ''}` },
        !mine ? (nextSame ? h('span', { class: 'spacer' }) : avatar(DIRECTOR)) : null,
        h('div', { class: `bubble${m.refusal ? ' refusal' : ''}${m.error ? ' error' : ''}` }, m.text)));
      if (m.card === 'bible' && p.series && i === latestBible) rows.push(bibleCard(p.series));
      if (m.card === 'cast') rows.push(h('div', { class: 'bubble-row' }, h('span', { class: 'spacer' }), h('a', { class: 'btn gold small', href: `/p/${id}?tab=cast` }, 'Cast your friends →')));
      if (i === lastDirectorIdx && !nextSame && i !== msgs.length - 1) { /* user replied */ }
    });
    if (p.status === 'writing') rows.push(h('div', { class: 'bubble-row' }, avatar(DIRECTOR), h('div', { class: 'bubble typing', 'aria-label': 'The Director is writing' }, h('i'), h('i'), h('i'))));
    log.replaceChildren(...rows);
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });

    status.textContent = p.status === 'writing' ? 'Writing your scripts…' : 'Active now';
    const last = msgs[msgs.length - 1];
    let chipList = [];
    if (p.status === 'interview' && last?.from === 'director' && last.chips) chipList = last.chips.map((c) => [c, () => say(c)]);
    else if (p.status === 'scripted') chipList = [['✅ Approve scripts', approve], ['Make it scarier', () => say('Make it scarier')], ['Funnier', () => say('Make it funnier')], ['More action', () => say('More action')], ['New take', () => say('Give me a new take')]];
    else if (p.status === 'approved') chipList = [['🎬 Cast friends', () => navigate(`/p/${id}?tab=cast`)], ['🍿 Premiere Ep 1', () => navigate(`/p/${id}`)]];
    chips.replaceChildren(...chipList.map(([label, fn]) => h('button', { class: 'chip-btn', type: 'button', onclick: fn }, label)));
    chips.hidden = !chipList.length;
    field.disabled = p.status === 'writing';
    field.placeholder = p.status === 'interview' ? 'Answer the Director…' : p.status === 'writing' ? 'The Director is writing…' : 'Ask for changes — "make it scarier"';
    clearTimeout(poll);
    if (p.status === 'writing') poll = setTimeout(async () => { try { p = await api(`/api/projects/${id}`); draw(); } catch { /* retry */ draw(); } }, 1200);
  }

  const el = h('main', { class: 'screen no-tabs', style: { overflow: 'hidden' } }, h('div', { class: 'chat' },
    h('header', { class: 'topbar bordered' },
      h('a', { class: 'iconbtn', href: '/studio?tab=chats', 'aria-label': 'Back' }, icon('back')),
      avatar(DIRECTOR, { size: 32 }),
      h('div', { class: 'grow', style: { flex: 1, minWidth: 0 } }, h('b', { style: { display: 'block' } }, 'The Director'), status),
      h('a', { class: 'iconbtn', href: `/p/${id}`, 'aria-label': 'Project' }, icon('info'))),
    log, chips, v.status, form));
  draw();
  return { el, tabs: false, cleanup: () => { clearTimeout(poll); v.stop(); } };
}
