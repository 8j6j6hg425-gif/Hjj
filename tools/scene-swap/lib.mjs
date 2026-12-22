// Pure helpers for scene-swap: plan validation, prompt, price and ffmpeg layout.
export const MAX_SECONDS = 45;
export const MIN_SECONDS = 2;
const MAX_PROMPT = 5000;
// List price per billed second (WaveSpeed, December 2026). Input and output are both billed.
const RATE = { '480p': 0.05, '720p': 0.1, '1080p': 0.2 };

export function validatePlan(plan, duration) {
  const errors = [];
  if (!Array.isArray(plan.edits) || !plan.edits.length) errors.push('"edits" needs at least one entry');
  if (!RATE[plan.resolution ?? '720p']) errors.push('"resolution" must be 480p, 720p or 1080p');
  let last = -1;
  for (const [i, e] of (plan.edits ?? []).entries()) {
    if (typeof e.prompt !== 'string' || !e.prompt.trim()) errors.push(`edits[${i}] needs a "prompt"`);
    if (!Number.isFinite(e.at) || e.at < 0) errors.push(`edits[${i}].at must be a number of seconds`);
    else if (e.at <= last) errors.push(`edits[${i}].at must be later than the edit before it`);
    last = e.at;
  }
  for (const [i, c] of (plan.captions ?? []).entries()) {
    if (typeof c.text !== 'string' || !Number.isFinite(c.from) || !Number.isFinite(c.to) || c.from < 0 || c.to <= c.from) {
      errors.push(`captions[${i}] needs "text" and from < to`);
    }
  }
  if (duration < MIN_SECONDS) errors.push(`the clip must be at least ${MIN_SECONDS} seconds`);
  if (errors.length) throw new Error(`Plan problem:\n- ${errors.join('\n- ')}`);
}

const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** One prompt with a timeline. Edits after the end of the clip are dropped. */
export function buildPrompt(plan, duration) {
  const edits = plan.edits.filter((e) => e.at < duration);
  if (!edits.length) throw new Error('Every edit starts after the clip ends.');
  const lines = edits.map((e, i) => `[${stamp(e.at)}-${stamp(edits[i + 1]?.at ?? duration)}] ${e.prompt.trim()}`);
  const prompt = [
    'Edit this video following the timeline. Each change happens at its start time and stays in place until a later line replaces it.',
    ...lines,
    plan.keep?.trim(),
  ].filter(Boolean).join('\n');
  if (prompt.length > MAX_PROMPT) throw new Error(`The prompt is ${prompt.length} characters; the limit is ${MAX_PROMPT}.`);
  return prompt;
}

export function estimateCost(duration, resolution = '720p') {
  const billed = Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.ceil(duration)));
  return Math.round(billed * 2 * RATE[resolution] * 100) / 100;
}

const quote = (p) => p.replace(/([\\':,;[\]])/g, '\\$1');

/**
 * Split screen, 1080x1920: title, edited clip, caption, original clip.
 * `files` holds paths of text files, so user text never needs escaping.
 */
export function buildFilter({ files, captions = [], fonts }) {
  const fit = (w, h) => `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b10,setsar=1,fps=30`;
  const text = (file, font, size, x, y, extra = '') =>
    `drawtext=fontfile=${quote(font)}:textfile=${quote(file)}:expansion=none:fontcolor=white:fontsize=${size}:x=${x}:y=${y}${extra}`;
  const tag = ':box=1:boxcolor=black@0.45:boxborderw=8';
  const draws = [
    text(files.title, fonts.bold, 66, '(w-text_w)/2', 330),
    text(files.edited, fonts.bold, 28, 44, 456, tag),
    text(files.original, fonts.bold, 28, 164, 1146, tag),
    ...captions.map((c, i) =>
      text(files.captions[i], fonts.mono, 38, '(w-text_w)/2', 1046, `:enable=gte(t\\,${c.from})*lt(t\\,${c.to})`)),
  ];
  return [
    `[0:v]${fit(1040, 584)}[top]`,
    `[1:v]${fit(800, 450)}[bottom]`,
    'color=c=0x0b0b10:s=1080x1920:r=30[bg]',
    '[bg][top]overlay=20:430:shortest=1[a]',
    '[a][bottom]overlay=140:1120:eof_action=repeat[b]',
    `[b]${draws.join(',')}[v]`,
  ].join(';');
}
