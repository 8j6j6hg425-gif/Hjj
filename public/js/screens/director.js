// Step 4 — Generate. The Director DM thread ("vibe directing"): it checks the
// idea, asks up to 3 quick optional questions, writes the whole series, and then
// takes plain-language notes that edit the script in place. The Director speaks
// the project's language.
import { api } from '../api.js';
import { h, setKids, icon, avatar, toastErr } from '../ui.js';
import { t } from '../i18n.js';
import { navigate, state, kickRenders } from '../app.js';
import { voiceInput } from '../voice.js';
import { stepper } from './stepper.js';

const DIRECTOR = { name: 'The Director' };

export function bibleCard(series, { compact = false } = {}) {
  const shot = (s) => h('div', { class: 'shot' }, h('div', { class: 'v' }, s.visual), ...s.dialogue.map((d) => h('div', null, h('b', null, `${d.character}: `), d.line)));
  const acts = [t('Act I'), t('Act II'), t('Act III')];
  return h('div', { class: 'bible', style: compact ? { margin: 0 } : null },
    h('div', { class: 'bible-cover' },
      h('div', { class: 'k' }, `${t('Series bible')} · ${series.genre}`),
      h('h3', null, series.title),
      h('p', null, series.logline)),
    h('div', { class: 'bible-sec' }, h('h4', null, t('Cast of characters')),
      ...series.characters.map((c) => h('div', { class: 'char' }, h('b', null, c.name), h('span', { class: 'muted' }, `${c.role}${c.castId ? ` · ${t('your cast')}` : ` · ${t('original')}`}`)))),
    h('div', { class: 'bible-sec' }, h('h4', null, t('Setting · tone · twist')),
      h('div', null, `${series.setting} · ${series.tone}`), h('div', { class: 'muted small', style: { marginTop: '4px' } }, `${t('Twist')}: ${series.twist}`)),
    h('div', { class: 'bible-sec' }, h('h4', null, t('Arc · {n} × 90 s', { n: series.episodes.length })),
      ...series.arc.map((a, i) => h('div', { class: 'small', style: { padding: '2px 0' } }, h('b', null, `Ep ${i + 1} `), a))),
    ...series.episodes.map((ep) => h('details', { class: 'ep-script' },
      h('summary', null, h('span', { class: 'n' }, ep.number), h('div', { class: 'grow' }, h('b', null, ep.title), h('div', { class: 'small muted' }, t('Tap for the script & shot list')))),
      h('div', { class: 'body' },
        h('div', { class: 'seg-label' }, ep.number === 1 ? t('Cold open → Title → Opening credits') : t('Previously on → Cold open → Title')),
        ...ep.coldOpen.map(shot),
        ...ep.acts.flatMap((act, i) => [h('div', { class: 'seg-label' }, acts[i]), ...act.map(shot)]),
        h('div', { class: 'seg-label' }, ep.cliffhanger.kind === 'button' ? t('Button') : t('Cliffhanger')),
        h('div', null, ep.cliffhanger.line),
        h('div', { class: 'seg-label' }, t('End card'))))));
}

export async function render({ params }) {
  const id = params[0];
  let p = await api(`/api/projects/${id}`);
  if (!p.interview) { navigate(p.genre ? `/new/${id}/idea` : `/new/${id}/cast`, { replace: true }); return { el: h('div') }; }
  let poll = null;
  const top = h('div');
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  const chips = h('div', { class: 'chat-chips' });
  const field = h('textarea', { rows: 1, placeholder: t('Message the Director…'), 'aria-label': t('Message the Director') });
  const v = voiceInput(field);
  const send = h('button', { class: 'send', type: 'submit' }, t('Send'));
  const form = h('form', { class: 'composer' }, h('span', { class: 'cam' }, icon('sparkle')), field, v.button, send);
  const grow = () => { field.style.height = 'auto'; field.style.height = `${Math.min(120, field.scrollHeight)}px`; };
  field.addEventListener('input', grow);

  async function say(text, intent) {
    const msg = String(text || '').trim();
    if (!msg) return;
    field.value = ''; grow(); v.stop();
    send.disabled = true;
    try { p = await api(`/api/projects/${id}/director`, { method: 'POST', body: { message: msg, intent } }); draw(); }
    catch (e) { toastErr(e); }
    send.disabled = false;
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); say(field.value); });

  function draw() {
    setKids(top, stepper(p, 'generate'));
    const msgs = p.interview.messages;
    const latestBible = msgs.map((m) => m.card).lastIndexOf('bible');
    const rows = [h('div', { class: 'chat-head', style: { padding: '12px 0 16px' } },
      avatar(DIRECTOR),
      h('b', { style: { fontSize: '17px' } }, t('The Director')),
      h('div', { class: 'small muted' }, `${t(state.config?.director?.label || 'Director')} · ${t('vibe directing')}`),
      state.config?.director?.engine === 'offline' ? h('div', { class: 'small faint', style: { maxWidth: '300px', marginTop: '6px' } }, t('No AI key is configured on this server, so the Director writes from built-in templates. Add ANTHROPIC_API_KEY to switch to Claude.')) : null)];
    msgs.forEach((m, i) => {
      const mine = m.from === 'user';
      const nextSame = msgs[i + 1]?.from === m.from;
      rows.push(h('div', { class: `bubble-row${mine ? ' me' : ''}` },
        !mine ? (nextSame ? h('span', { class: 'spacer' }) : avatar(DIRECTOR)) : null,
        h('div', { class: `bubble${m.refusal ? ' refusal' : ''}${m.error ? ' error' : ''}` }, m.text)));
      if (m.card === 'bible' && p.series && i === latestBible) rows.push(bibleCard(p.series));
    });
    if (p.status === 'writing') rows.push(h('div', { class: 'bubble-row' }, avatar(DIRECTOR), h('div', { class: 'bubble typing', 'aria-label': t('The Director is writing') }, h('i'), h('i'), h('i'))));
    log.replaceChildren(...rows);
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });

    const last = msgs[msgs.length - 1];
    let list = [];
    if (!p.series && p.status !== 'writing' && last?.from === 'director' && last.chips) list = last.chips.map((c) => [c, () => say(c)]);
    else if (p.series && p.status !== 'writing') {
      const ready = p.episodes.find((e) => e.renderedAt);
      if (ready) list.push([`🍿 ${t('Watch Ep {n}', { n: ready.number })}`, () => navigate(`/watch/${ready.id}`)]);
      list.push([t('Scarier'), () => say(t('Make it scarier'), { op: 'tone', tone: 'scarier' })]);
      list.push([t('Funnier'), () => say(t('Make it funnier'), { op: 'tone', tone: 'funnier' })]);
      list.push([t('More action'), () => say(t('More action'), { op: 'tone', tone: 'action' })]);
      for (const c of p.series.characters.filter((x) => x.castId).slice(0, 3)) list.push([t('Give {name} more lines', { name: c.name }), () => say(t('Give {name} more lines', { name: c.name }), { op: 'moreLines', name: c.name })]);
      list.push([t('New take'), () => say(t('Give me a new take'), { op: 'newTake' })]);
    }
    chips.replaceChildren(...list.map(([label, fn]) => h('button', { class: 'chip-btn', type: 'button', onclick: fn }, label)));
    chips.hidden = !list.length;
    field.disabled = p.status === 'writing';
    field.placeholder = !p.series ? t('Answer the Director…') : p.status === 'writing' ? t('The Director is writing…') : t('Tell the Director what to change — “make the lighthouse scene scarier”');
    clearTimeout(poll);
    if (p.status === 'writing') poll = setTimeout(async () => { try { p = await api(`/api/projects/${id}`); draw(); if (p.status !== 'writing') kickRenders(); } catch { draw(); } }, 1000);
  }

  const onIdle = async () => { try { p = await api(`/api/projects/${id}`); draw(); } catch { /* ignore */ } };
  document.addEventListener('pp:renders-idle', onIdle);
  const el = h('div', { class: 'chat', style: { height: '100%', position: 'relative' } },
    h('div', { class: 'screen', style: { paddingBottom: 0 } }, top, log),
    h('div', { class: 'composer-wrap' }, chips, v.status, form));
  // The log scrolls inside .screen; keep it at the bottom.
  const scroller = el.querySelector('.screen');
  log.style.paddingBottom = 'calc(var(--nav) + var(--safe-bottom) + 130px)';
  new MutationObserver(() => { scroller.scrollTop = scroller.scrollHeight; }).observe(log, { childList: true });
  draw();
  return { el, stories: { projectId: id, isOwner: p.isOwner }, mounted: () => { scroller.scrollTop = scroller.scrollHeight; }, cleanup: () => { clearTimeout(poll); v.stop(); document.removeEventListener('pp:renders-idle', onIdle); } };
}
