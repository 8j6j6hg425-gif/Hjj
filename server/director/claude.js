// Claude-powered Director. Active only when ANTHROPIC_API_KEY (or another
// credential the SDK resolves) is configured; otherwise the offline Director runs.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

const MODEL = process.env.PP_DIRECTOR_MODEL || 'claude-opus-5-5';

const Shot = z.object({
  visual: z.string().describe('One vivid sentence describing the frame for the scene-art generator. No real-person likeness descriptions.'),
  camera: z.enum(['push-in', 'pan-left', 'pan-right', 'pull-out', 'tilt-up', 'drift']),
  dialogue: z.array(z.object({ character: z.string(), line: z.string().describe('Max 14 words.') })).describe('0-2 lines.'),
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
  refusal: z.string().describe('Empty string, unless the idea uses copyrighted IP or real public figures — then a friendly redirect to an original take.'),
  title: z.string(),
  logline: z.string(),
  tone: z.string(),
  setting: z.string(),
  twist: z.string(),
  characters: z.array(z.object({ name: z.string(), role: z.string(), description: z.string(), original: z.boolean() })),
  episodes: z.array(Episode),
});

const SYSTEM = `You are the Director inside Pocket Premiere, an app where friends make original 90-second serialized episodes.
Write tight, cinematic, vertical-video scripts for 18-20 year olds. Every episode: a cold open (2 shots), three mini-acts (3, 3, 2 shots), then a cliffhanger (or a "button" ending on the finale).
Dialogue lines are short (max 14 words) because they are spoken by text-to-speech in 90 seconds.
Rules you never break:
- Original ideas only. If the pitch relies on existing copyrighted movies, shows, characters or franchises, set "refusal" to a friendly redirect toward an original take, and still return placeholder fields.
- Never write real celebrities or public figures. Cast names given to you are the user's friends; keep them as characters.
- Keep content PG-13: suspense and scares are fine, no graphic gore, sexual content or real-world hate.
- Visual descriptions describe places, light, mood and silhouettes. Never describe a real person's face.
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
  if (msg.stop_reason === 'refusal') {
    return { refusal: "I can't write that one. Let's try a different original idea." };
  }
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return Series.parse(JSON.parse(text));
}

function normalize(out, answers, fallbackChars) {
  const characters = (out.characters?.length ? out.characters : fallbackChars).slice(0, 6).map((c, i) => ({
    id: `ch${i + 1}`, name: c.name, role: c.role, description: c.description || `${c.name} — ${c.role}`, original: Boolean(c.original),
  }));
  const episodes = out.episodes.map((e, i) => ({ ...e, number: i + 1 }));
  return {
    engine: 'claude', title: out.title, logline: out.logline, genre: answers.genre, tone: out.tone,
    setting: out.setting, twist: out.twist, characters, episodes, arc: episodes.map((e) => e.synopsis), knobs: {},
  };
}

export async function claudeWriteSeries(answers) {
  const cast = (answers.characters || []).map((c) => `${c.name} (${c.role || 'role open'})`).join(', ');
  const out = await ask(`Write a ${answers.episodes}-episode ${answers.genre} series.
Pitch: ${answers.pitch}
Logline the user approved: ${answers.logline}
Cast (friends who will play themselves): ${cast || 'none yet — invent original characters'}
Setting: ${answers.setting || 'your choice'}
Twist: ${answers.twist || 'your choice'}
Tone: ${answers.tone || 'your choice'}`);
  if (out.refusal) return { refusal: out.refusal };
  return normalize(out, answers, answers.characters || []);
}

export async function claudeReviseSeries(series, answers, instruction) {
  const out = await ask(`Here is the current series as JSON:\n${JSON.stringify({ ...series, engine: undefined })}\n\nRevise it per this note from the creator: "${instruction}". Keep the same cast names unless told otherwise. Return the full revised series.`);
  if (out.refusal) return { refusal: out.refusal };
  return normalize(out, answers, series.characters);
}

export async function claudeDraftNext(series, idea, proposerName) {
  const out = await ask(`Here is an existing series as JSON:\n${JSON.stringify({ ...series, engine: undefined })}\n\n${proposerName} proposes the next episode: "${idea}". Return the full series with exactly one new episode appended (episode ${series.episodes.length + 1}), all earlier episodes unchanged.`);
  if (out.refusal) return { refusal: out.refusal };
  const ep = out.episodes[out.episodes.length - 1];
  if (!ep) return { refusal: 'The Director could not draft that episode. Try rephrasing the idea.' };
  return { ...ep, number: series.episodes.length + 1 };
}
