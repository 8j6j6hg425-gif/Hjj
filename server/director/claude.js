// Claude-powered Director. Active only when ANTHROPIC_API_KEY (or another
// credential the SDK resolves) is configured; otherwise the offline Director runs.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { LANGS, pack } from './lang/index.js';

const MODEL = process.env.PP_DIRECTOR_MODEL || 'claude-opus-5-5';

const Shot = z.object({
  visual: z.string().describe('One vivid sentence describing the frame, in the series language. Places, light, mood, silhouettes — never a real person\'s face.'),
  tags: z.string().describe('3-8 lowercase ENGLISH keywords for the scene painter, e.g. "lighthouse night fog interior close". Use: interior/exterior/close, night/day/sunset, and nouns like house, mansion, cabin, lighthouse, ship, station, lab, planet, city, forest, sea, car, door, mirror, screen.'),
  camera: z.enum(['push-in', 'pan-left', 'pan-right', 'pull-out', 'tilt-up', 'drift']),
  dialogue: z.array(z.object({ character: z.string(), line: z.string().describe('Max 14 words, in the series language.') })).describe('0-2 lines.'),
});
const Episode = z.object({
  number: z.number().int(),
  title: z.string(),
  synopsis: z.string(),
  coldOpen: z.array(Shot).describe('Exactly 2 shots.'),
  acts: z.array(z.array(Shot)).describe('Exactly 3 acts with 3, 3 and 2 shots.'),
  cliffhanger: z.object({ line: z.string(), kind: z.enum(['cliffhanger', 'button']) }),
});
const Series = z.object({
  refusal: z.string().describe('Empty string, unless the idea uses copyrighted IP or real public figures — then a friendly redirect to an original take, in the series language.'),
  title: z.string(),
  logline: z.string(),
  tone: z.string(),
  setting: z.string(),
  twist: z.string(),
  characters: z.array(z.object({ name: z.string(), role: z.string(), original: z.boolean() })),
  episodes: z.array(Episode),
});

const SYSTEM = `You are the Director inside Pocket Premiere, an app where friends make original 90-second serialized episodes ("vibe directing": the user describes story, characters, setting and pacing in plain language, and you build the whole synchronized piece).
Expand the user's general idea into a full version: fill every gap with scenes, story beats and dialogue, using familiar movie elements of the chosen style.
Every episode: a cold open (2 shots), three mini-acts (3, 3, 2 shots), then a cliffhanger (or a "button" ending on the finale).
Dialogue lines are short (max 14 words) because they are spoken by text-to-speech within 90 seconds.
The cast names you are given are the user's real friends who approved being in it: each one must be a main character with lines, using exactly that name. Keep character names, roles and look consistent from first scene to final frame.
Rules you never break:
- Original ideas only. If the idea relies on existing copyrighted movies, shows, characters or franchises, set "refusal" to a friendly redirect toward an original take, and still return placeholder fields.
- Never write real celebrities or public figures.
- Keep content PG-13: suspense and scares are fine, no graphic gore, sexual content or real-world hate.
- Visual descriptions describe places, light, mood and silhouettes in a stylized animated-film look. Never describe a real person's face.
Write ALL text (titles, synopses, visuals, dialogue, refusal) in the series language. Only "tags" are English.
Return "refusal" as an empty string when the idea is fine.`;

let client = null;
export function claudeAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) && process.env.PP_OFFLINE_DIRECTOR !== '1';
}
function getClient() {
  client ||= new Anthropic();
  return client;
}

async function ask(prompt) {
  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: zodOutputFormat(Series) },
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') return { refusal: "I can't write that one. Let's try a different original idea." };
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return Series.parse(JSON.parse(text));
}

function normalize(out, answers, prev) {
  const castByName = new Map((answers.cast || []).map((c) => [c.name.toLowerCase(), c.castId]));
  const prevById = new Map((prev?.characters || []).map((c) => [c.name.toLowerCase(), c]));
  const characters = out.characters.slice(0, 6).map((c, i) => ({
    id: prevById.get(c.name.toLowerCase())?.id || `ch${i + 1}`, name: c.name, role: c.role,
    castId: castByName.get(c.name.toLowerCase()) || prevById.get(c.name.toLowerCase())?.castId || null,
    original: !castByName.has(c.name.toLowerCase()) && Boolean(c.original),
  }));
  const episodes = out.episodes.map((e, i) => ({ ...e, number: i + 1 }));
  return {
    engine: 'claude', lang: answers.lang, title: out.title, logline: out.logline, genre: answers.genre, tone: out.tone,
    setting: out.setting, settingTags: answers.settingTags || '', twist: out.twist, characters, episodes, arc: episodes.map((e) => e.synopsis), seed: 0,
  };
}

const langLine = (answers) => `Series language: ${LANGS[answers.lang]?.name || 'English'}.`;

export async function claudeWriteSeries(answers) {
  const cast = (answers.cast || []).map((c) => c.name).join(', ');
  const out = await ask(`${langLine(answers)}
Write a ${answers.episodes}-episode ${answers.genre} series.
Idea: ${answers.idea}
Cast (real friends, each a main character, keep these exact names): ${cast || 'none — invent original characters'}
Setting: ${answers.setting || 'your choice'}
Twist: ${answers.twist || 'your choice'}
Vibe / pacing: ${answers.pacing || 'your choice'}`);
  if (out.refusal) return { refusal: out.refusal };
  return normalize(out, answers, null);
}

export async function claudeReviseSeries(series, answers, instruction) {
  const out = await ask(`${langLine(answers)}
Here is the current series as JSON:
${JSON.stringify({ ...series, engine: undefined })}

The creator's note: "${instruction}"
Apply ONLY what the note asks — targeted edits, not a rewrite. Keep every other scene, line, character name, role and visual style exactly as it is, so the series stays consistent from first scene to final frame. Return the full series.`);
  if (out.refusal) return { refusal: out.refusal };
  return normalize(out, answers, series);
}

export async function claudeDraftNext(series, idea, proposerName) {
  const lang = series.lang || 'en';
  const out = await ask(`Series language: ${LANGS[lang]?.name || 'English'}.
Here is an existing series as JSON:
${JSON.stringify({ ...series, engine: undefined })}

${proposerName} proposes the next episode: "${idea}". Return the full series with exactly one new episode appended (episode ${series.episodes.length + 1}), all earlier episodes unchanged.`);
  if (out.refusal) return { refusal: out.refusal };
  const ep = out.episodes[out.episodes.length - 1];
  if (!ep) return { refusal: pack(lang).director.proposalThin };
  return { ...ep, number: series.episodes.length + 1 };
}
