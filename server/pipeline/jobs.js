// Async render jobs with real, step-by-step progress, a per-project queue and a
// watchdog timeout. Rendering starts automatically the moment a script exists
// (and again after every revision); failures surface with a reason and a retry.
//
// script → consent check → 90 s shot list → scene art (3 parallax layers) →
// voices → score → titles → assembly.
//
// ─── RENDERER SEAM (v1 → v2) ────────────────────────────────────────────────
// The job emits an engine-agnostic "episode manifest" (timeline + assets).
// v1: the client-side AnimaticRenderer (public/js/renderer/animatic.js) plays
//     and exports it. v2: a video-generation model consumes the same manifest
//     server-side and attaches `manifest.video` — the app UI does not change.
// ────────────────────────────────────────────────────────────────────────────
import * as db from '../db.js';
import { consentValid, castForProject } from '../consent.js';
import { sceneArtProvider } from './sceneArt.js';
import { styleFor } from './styles.js';
import { buildTimeline, normalizeScript } from './timeline.js';
import { pack, fmt, LANGS } from '../director/lang/index.js';

const STEPS = [
  ['script', 'Locking the script'],
  ['consent', 'Checking consent receipts'],
  ['shots', 'Building the 90-second shot list'],
  ['art', 'Painting animation-style scene art'],
  ['voices', 'Casting character voices'],
  ['score', 'Scoring music & stingers'],
  ['titles', 'Titles & credits'],
  ['assemble', 'Assembling the premiere'],
];
export const RENDER_TIMEOUT_MS = Number(process.env.PP_RENDER_TIMEOUT_MS || 120000);
const STALL_MS = Number(process.env.PP_RENDER_STALL_MS || 45000);
const STEP_DELAY_MS = Number(process.env.PP_RENDER_STEP_DELAY_MS || 120);

const COLORS = ['#f5c542', '#ff5e5b', '#4cc9f0', '#b5179e', '#80ed99', '#ff9f1c'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function hashNum(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

class Aborted extends Error {}

// ── queue ───────────────────────────────────────────────────────────────────
const running = new Set(); // projectIds with an active runner

export function queueProjectRenders(projectId, actorId, fromNumber = 1) {
  const eps = db.filter('episodes', (e) => e.projectId === projectId && e.number >= fromNumber).sort((a, b) => a.number - b.number);
  for (const e of eps) {
    const job = db.put('jobs', {
      id: db.id('job'), episodeId: e.id, projectId, actorId, status: 'queued', progress: 0, error: null,
      steps: STEPS.map(([key, label]) => ({ key, label, status: 'pending', detail: '' })), queuedAt: db.now(),
    });
    // Supersede any older queued/running job for this episode.
    for (const j of db.filter('jobs', (x) => x.episodeId === e.id && x.id !== job.id && (x.status === 'queued' || x.status === 'running'))) {
      db.patch('jobs', j.id, { status: 'superseded' });
    }
    db.patch('episodes', e.id, { status: 'queued', jobId: job.id });
  }
  pump(projectId);
}

export function retryEpisode(episodeId, actorId) {
  const e = db.get('episodes', episodeId);
  queueProjectRenders(e.projectId, actorId, e.number);
  return db.get('jobs', db.get('episodes', episodeId).jobId);
}

async function pump(projectId) {
  if (running.has(projectId)) return;
  running.add(projectId);
  try {
    for (;;) {
      const next = db.filter('jobs', (j) => j.projectId === projectId && j.status === 'queued').sort((a, b) => {
        const ea = db.get('episodes', a.episodeId), eb = db.get('episodes', b.episodeId);
        return (ea?.number || 0) - (eb?.number || 0);
      })[0];
      if (!next) break;
      await runJob(next.id);
    }
  } finally {
    running.delete(projectId);
  }
}

// Watchdog: a real timeout — a stalled or overlong job fails with a reason.
setInterval(() => {
  const t = Date.now();
  for (const j of db.filter('jobs', (x) => x.status === 'running')) {
    const started = Date.parse(j.startedAt), last = Date.parse(j.lastProgressAt || j.startedAt);
    if (t - started > RENDER_TIMEOUT_MS || t - last > STALL_MS) {
      failJob(j.id, `Timed out after ${Math.round((t - started) / 1000)} s — tap retry.`);
    }
  }
}, 2000).unref();

// Jobs that were mid-flight when the server stopped get an honest failure.
for (const j of db.filter('jobs', (x) => x.status === 'running' || x.status === 'queued')) {
  db.patch('jobs', j.id, { status: 'failed', error: 'The server restarted during this render — tap retry.' });
  const e = db.get('episodes', j.episodeId);
  if (e && e.jobId === j.id) db.patch('episodes', e.id, { status: e.manifest ? 'ready' : 'failed' });
}

function failJob(jobId, error) {
  const j = db.get('jobs', jobId);
  if (!j || j.status !== 'running') return;
  db.patch('jobs', jobId, { status: 'failed', error, finishedAt: db.now() });
  const e = db.get('episodes', j.episodeId);
  if (e && e.jobId === jobId) db.patch('episodes', e.id, { status: e.manifest ? 'ready' : 'failed' });
  const p = e && db.get('projects', e.projectId);
  if (p) db.notify(p.ownerId, 'render', `Render of Ep ${e.number} failed: ${error}`, `/p/${p.id}`);
}

// ── one job ─────────────────────────────────────────────────────────────────
async function runJob(jobId) {
  const job = db.get('jobs', jobId);
  db.patch('jobs', jobId, { status: 'running', startedAt: db.now(), lastProgressAt: db.now() });
  db.patch('episodes', job.episodeId, { status: 'rendering' });
  try {
    await render(job);
  } catch (err) {
    if (!(err instanceof Aborted)) {
      console.error('render failed', err);
      failJob(jobId, String(err.message || err));
    }
  }
}

async function render(job) {
  const ep = db.get('episodes', job.episodeId);
  const project = db.get('projects', ep.projectId);
  const series = project.series;
  const lang = series.lang || project.lang || 'en';
  const P = pack(lang);
  const owner = db.get('users', project.ownerId);
  const style = styleFor(series.genre);
  const provider = sceneArtProvider();
  const step = async (key, detail = '') => {
    const cur = db.get('jobs', job.id);
    if (!cur || cur.status !== 'running') throw new Aborted();
    const idx = job.steps.findIndex((x) => x.key === key);
    job.steps.forEach((x, i) => { if (i < idx) x.status = 'done'; });
    job.steps[idx].status = 'running';
    job.steps[idx].detail = detail;
    const progress = Math.round(((idx + (key === 'art' && detail ? Number(detail.split('/')[0]) / Number(detail.split('/')[1]) : 0)) / job.steps.length) * 100);
    db.patch('jobs', job.id, { steps: job.steps, progress, lastProgressAt: db.now() });
    if (STEP_DELAY_MS) await sleep(STEP_DELAY_MS);
  };

  await step('script');
  const script = normalizeScript(ep.script);

  await step('consent');
  const cast = castForProject(project.id);
  const approved = cast.filter((c) => consentValid(c));
  job.steps[1].detail = `${approved.length} approved · ${cast.length - approved.length} pending (silhouettes until approved)`;

  await step('shots');
  const prevEp = ep.number > 1 ? db.find('episodes', (e) => e.projectId === project.id && e.number === ep.number - 1) : null;
  const prevShots = prevEp?.manifest ? prevEp.manifest.timeline.segments.flatMap((s) => s.shots || []).filter((s) => s.artKey) : [];
  const timeline = buildTimeline(script, { episodeNumber: ep.number, previous: prevEp ? { synopsis: prevEp.script.synopsis, shots: prevShots } : null });

  const shots = timeline.segments.flatMap((s) => (s.type === 'recap' ? [] : s.shots || []));
  const art = { ...(prevEp?.manifest?.art || {}) };
  const settingBits = `${series.setting} ${series.settingTags || ''}`;
  const stamp = Date.now().toString(36);
  for (let n = 0; n < shots.length; n++) {
    const s = shots[n];
    await step('art', `${n + 1}/${shots.length}`);
    const prompt = `${s.visual} | ${s.tags || ''} | ${settingBits}`;
    const out = await provider.generate({ prompt, genre: series.genre, seed: `${ep.id}-${n}-${s.visual}` });
    const key = `e${ep.number}s${n}`;
    const urls = {};
    for (const layer of ['bg', 'mid', 'fg']) {
      const file = db.writeFile(`art_${ep.id}_${stamp}_${n}_${layer}.${out.ext}`, out.layers[layer]);
      urls[layer] = `/api/art/${file}`;
    }
    s.artKey = key;
    art[key] = urls;
  }
  const keyArt = shots[0]?.artKey;

  await step('voices');
  const characters = {};
  series.characters.forEach((ch, idx) => {
    const h = hashNum(ch.name);
    characters[ch.name] = {
      id: ch.id, name: ch.name, role: ch.role, color: COLORS[idx % COLORS.length], castId: ch.castId || null, original: Boolean(ch.original),
      voice: { pitch: +(0.75 + (h % 60) / 100).toFixed(2), rate: +(0.98 + (h % 12) / 100).toFixed(2), index: h % 7, lang: LANGS[lang].tts },
    };
  });

  await step('score');
  const music = { ...style.music, seed: hashNum(ep.id), cues: timeline.segments.map((s) => ({ at: s.start, type: s.type })) };

  await step('titles');
  const speaking = new Set(timeline.segments.flatMap((s) => (s.shots || []).flatMap((sh) => sh.dialogue.map((d) => d.character))));
  const castChars = series.characters.filter((ch) => ch.castId);
  // Appearances: cast whose character speaks in this episode (+ everyone in Ep 1's credits).
  const appearances = castChars.filter((ch) => ep.number === 1 || speaking.has(ch.name)).map((ch) => ch.castId);
  const credits = {
    production: fmt(P.render.presents, { name: owner?.name || '' }),
    cast: castChars.map((ch) => ({ castId: ch.castId, character: ch.name })),
    originals: series.characters.filter((ch) => !ch.castId).map((ch) => ch.name),
    writtenBy: `${series.engine === 'claude' ? P.render.directorClaude : P.render.director}${P.render.and}${owner?.name || ''}`,
    directedBy: owner?.name || '',
  };

  await step('assemble');
  const manifest = {
    renderer: 'animatic-v1',
    seam: 'RendererSeam: manifest → AnimaticRenderer (v1, client) | VideoModelRenderer (v2, server)',
    episodeId: ep.id, projectId: project.id, seriesTitle: series.title, number: ep.number, title: script.title,
    synopsis: script.synopsis, genre: series.genre, genreLabel: P.styles[series.genre], lang, style: { ...style, endTag: P.endTags[series.genre] },
    duration: timeline.duration, timeline, characters, credits, music, art, keyArt, appearances,
    strings: P.render, sceneArtProvider: provider.label, director: series.engine, renderedAt: db.now(),
  };
  const cur = db.get('jobs', job.id);
  if (!cur || cur.status !== 'running') throw new Aborted();
  job.steps.forEach((x) => { x.status = 'done'; });
  db.patch('jobs', job.id, { status: 'done', progress: 100, steps: job.steps, finishedAt: db.now() });
  const wasPublished = Boolean(ep.publishedAt);
  db.patch('episodes', ep.id, {
    status: 'ready', manifest, flagged: null, shareToken: null, shareApprovals: {},
    publishedAt: ep.publishedAt || db.now(), renderCount: (ep.renderCount || 0) + 1, poster: null,
  });
  db.audit(project.id, job.actorId, 'episode_rendered', { episodeId: ep.id, number: ep.number, appearances });
  if (!wasPublished) {
    const recipients = new Set(castForProject(project.id).filter((c) => c.userId && c.status === 'approved').map((c) => c.userId));
    for (const uid of recipients) {
      if (uid !== project.ownerId) db.notify(uid, 'episode', `New episode of ${series.title}: Ep ${ep.number} “${script.title}”`, `/watch/${ep.id}`);
    }
  }
}
