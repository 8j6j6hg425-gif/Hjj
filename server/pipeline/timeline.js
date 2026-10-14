// Turns an episode script into an exact 90-second timeline.
// Episode 1: cold open → title card → opening credits → 3 acts → cliffhanger/button → end card
// Episode 2+: "previously on" recap → cold open → title card → 3 acts → cliffhanger → end card
export const EPISODE_SECONDS = 90;

const BUDGET_EP1 = { coldOpen: 12, title: 5, credits: 8, act0: 18, act1: 19, act2: 16, cliff: 5, end: 7 };
const BUDGET_EPN = { recap: 8, coldOpen: 11, title: 5, act0: 19, act1: 20, act2: 15, cliff: 5, end: 7 };

function layoutShots(shots, start, dur) {
  const n = Math.max(1, shots.length);
  const each = dur / n;
  return shots.map((s, i) => {
    const shotStart = start + i * each;
    const lines = (s.dialogue || []).slice(0, 2);
    // Dialogue sits inside the shot, leaving air at both ends.
    const lineDur = lines.length ? Math.min(4.2, (each - 0.6) / lines.length) : 0;
    return {
      ...s,
      start: +shotStart.toFixed(3),
      dur: +each.toFixed(3),
      dialogue: lines.map((d, j) => ({ ...d, start: +(shotStart + 0.4 + j * lineDur).toFixed(3), dur: +lineDur.toFixed(3) })),
    };
  });
}

export function buildTimeline(script, { episodeNumber, previous }) {
  const segs = [];
  let t = 0;
  const push = (type, dur, extra = {}) => { segs.push({ type, start: +t.toFixed(3), dur, ...extra }); t += dur; };
  const B = episodeNumber === 1 ? BUDGET_EP1 : BUDGET_EPN;

  if (episodeNumber > 1) {
    const recapShots = (previous?.shots || []).slice(-3).map((s) => ({ visual: s.visual, artKey: s.artKey, camera: 'push-in', dialogue: [] }));
    push('recap', B.recap, { text: previous?.synopsis || '', shots: layoutShots(recapShots.length ? recapShots : [{ visual: 'Previously…', camera: 'drift', dialogue: [] }], t, B.recap) });
  }
  push('coldOpen', B.coldOpen, { shots: layoutShots(script.coldOpen, t, B.coldOpen) });
  push('title', B.title);
  if (episodeNumber === 1) push('credits', B.credits);
  script.acts.slice(0, 3).forEach((act, i) => {
    const dur = B[`act${i}`];
    push('act', dur, { act: i + 1, shots: layoutShots(act, t, dur) });
  });
  push('cliffhanger', B.cliff, { text: script.cliffhanger.line, kind: script.cliffhanger.kind });
  push('endCard', B.end);

  const total = +t.toFixed(3);
  if (Math.abs(total - EPISODE_SECONDS) > 0.001) throw new Error(`timeline is ${total}s, expected ${EPISODE_SECONDS}s`);
  return { duration: EPISODE_SECONDS, segments: segs };
}

// Normalize any script into the 2 / 3-3-2 shape the budgets assume.
export function normalizeScript(ep) {
  const fallback = { visual: 'A quiet, empty frame. Something is about to happen.', camera: 'drift', dialogue: [] };
  const fit = (arr, n) => {
    const a = (arr || []).slice(0, n);
    while (a.length < n) a.push(a[a.length - 1] || fallback);
    return a;
  };
  const acts = ep.acts || [];
  return {
    ...ep,
    coldOpen: fit(ep.coldOpen, 2),
    acts: [fit(acts[0], 3), fit(acts[1], 3), fit(acts[2], 2)],
    cliffhanger: ep.cliffhanger || { line: 'To be continued…', kind: 'cliffhanger' },
  };
}
