// Async generation jobs with real, step-by-step progress.
// script → consent check → 90s shot list → scene art → voices → score → titles → assembly.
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

const STEPS = [
  ['script', 'Locking the script'],
  ['consent', 'Checking consent receipts'],
  ['shots', 'Building the 90-second shot list'],
  ['art', 'Painting scene art'],
  ['voices', 'Casting character voices'],
  ['score', 'Scoring music & stingers'],
  ['titles', 'Titles & credits'],
  ['assemble', 'Assembling the premiere'],
];

const COLORS = ['#f5c542', '#ff5e5b', '#4cc9f0', '#b5179e', '#80ed99', '#ff9f1c'];
const tick = () => new Promise((r) => setTimeout(r, 120));

function hashNum(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

export function startRender(episodeId, actorId) {
  const job = db.put('jobs', {
    id: db.id('job'), episodeId, actorId, status: 'running', progress: 0, error: null,
    steps: STEPS.map(([key, label]) => ({ key, label, status: 'pending', detail: '' })), startedAt: db.now(),
  });
  db.patch('episodes', episodeId, { status: 'rendering', jobId: job.id });
  run(job.id).catch((err) => {
    console.error('render failed', err);
    db.patch('jobs', job.id, { status: 'failed', error: String(err.message || err) });
    db.patch('episodes', episodeId, { status: 'failed' });
  });
  return job;
}

async function run(jobId) {
  const job = db.get('jobs', jobId);
  const ep = db.get('episodes', job.episodeId);
  const project = db.get('projects', ep.projectId);
  const series = project.series;
  const owner = db.get('users', project.ownerId);
  const style = styleFor(series.genre);
  const provider = sceneArtProvider();
  let i = 0;
  const step = async (key, detail = '') => {
    const s = job.steps.find((x) => x.key === key);
    job.steps.forEach((x, idx) => { if (idx < job.steps.indexOf(s)) x.status = 'done'; });
    s.status = 'running'; s.detail = detail;
    job.progress = Math.round((job.steps.indexOf(s) / job.steps.length) * 100);
    db.patch('jobs', jobId, { steps: job.steps, progress: job.progress });
    await tick();
    i++;
  };

  await step('script');
  const script = normalizeScript(ep.script);

  await step('consent');
  const cast = castForProject(project.id);
  const byCharacter = {};
  for (const c of cast) if (consentValid(c)) byCharacter[c.characterId] = c;
  const blocked = cast.filter((c) => !consentValid(c)).map((c) => c.characterName);
  job.steps[1].detail = `${Object.keys(byCharacter).length} approved face${Object.keys(byCharacter).length === 1 ? '' : 's'}${blocked.length ? ` · ${blocked.length} not approved (shown as silhouettes)` : ''}`;

  await step('shots');
  const prevEp = ep.number > 1 ? db.find('episodes', (e) => e.projectId === project.id && e.number === ep.number - 1) : null;
  const prevShots = prevEp?.manifest ? prevEp.manifest.timeline.segments.flatMap((s) => s.shots || []).filter((s) => s.artKey) : [];
  const timeline = buildTimeline(script, { episodeNumber: ep.number, previous: prevEp ? { synopsis: prevEp.script.synopsis, shots: prevShots } : null });

  const shots = timeline.segments.flatMap((s) => (s.type === 'recap' ? [] : s.shots || []));
  const art = { ...(prevEp?.manifest?.art || {}) };
  for (let n = 0; n < shots.length; n++) {
    const s = shots[n];
    await step('art', `${n + 1} of ${shots.length}`);
    const out = await provider.generate({ prompt: s.visual, genre: series.genre, seed: `${ep.id}-${n}` });
    const file = db.writeFile(`art_${ep.id}_${n}.${out.ext}`, out.data);
    s.artKey = `a${n}`;
    art[s.artKey] = `/api/art/${file}`;
  }
  // The title/credits/end-card backdrops reuse the strongest frames.
  const keyArt = shots[0]?.artKey;

  await step('voices');
  const characters = {};
  series.characters.forEach((ch, idx) => {
    const c = byCharacter[ch.id];
    const h = hashNum(ch.name);
    characters[ch.name] = {
      id: ch.id, name: ch.name, role: ch.role, color: COLORS[idx % COLORS.length],
      castId: c?.id || null, actor: c ? c.friendName : null,
      photo: c ? `/api/cast/${c.id}/photo` : null,
      voice: { pitch: +(0.75 + (h % 60) / 100).toFixed(2), rate: +(0.98 + (h % 12) / 100).toFixed(2), index: h % 7 },
    };
  });

  await step('score');
  const music = { ...style.music, seed: hashNum(ep.id), cues: timeline.segments.map((s) => ({ at: s.start, type: s.type })) };

  await step('titles');
  const speaking = new Set(timeline.segments.flatMap((s) => (s.shots || []).flatMap((sh) => sh.dialogue.map((d) => d.character))));
  const starring = series.characters.filter((ch) => byCharacter[ch.id]).map((ch) => ({ actor: byCharacter[ch.id].friendName, character: ch.name, castId: byCharacter[ch.id].id }));
  const credits = {
    production: `${owner?.name || 'A friend'} presents`,
    starring,
    originals: series.characters.filter((ch) => !byCharacter[ch.id]).map((ch) => ch.name),
    writtenBy: `${series.engine === 'claude' ? 'The Director (Claude)' : 'The Director'} & ${owner?.name || 'you'}`,
    directedBy: owner?.name || 'you',
  };
  // Likeness = approved cast whose character speaks, plus everyone in Ep 1's credits.
  const likeness = Object.values(byCharacter)
    .filter((c) => ep.number === 1 || speaking.has(c.characterName))
    .map((c) => c.id);

  await step('assemble');
  const manifest = {
    renderer: 'animatic-v1',
    seam: 'RendererSeam: manifest → AnimaticRenderer (v1, client) | VideoModelRenderer (v2, server)',
    episodeId: ep.id, projectId: project.id, seriesTitle: series.title, number: ep.number, title: script.title,
    synopsis: script.synopsis, genre: series.genre, style, duration: timeline.duration, timeline,
    characters, credits, music, art, keyArt, likeness,
    sceneArtProvider: provider.label, director: series.engine,
    renderedAt: db.now(),
  };
  job.steps.forEach((x) => { x.status = 'done'; });
  db.patch('jobs', jobId, { status: 'done', progress: 100, steps: job.steps, finishedAt: db.now() });
  const wasPublished = Boolean(ep.publishedAt);
  db.patch('episodes', ep.id, {
    status: 'ready', manifest, flagged: null, shareToken: null, shareApprovals: {},
    publishedAt: ep.publishedAt || db.now(), renderCount: (ep.renderCount || 0) + 1,
  });
  db.audit(project.id, job.actorId, 'episode_rendered', { episodeId: ep.id, likeness, blocked });
  if (!wasPublished) {
    const recipients = new Set(castForProject(project.id).filter((c) => c.userId && c.status === 'approved').map((c) => c.userId));
    for (const uid of recipients) {
      if (uid !== project.ownerId) db.notify(uid, 'episode', `New episode of ${series.title}: Ep ${ep.number} “${script.title}”`, `/watch/${ep.id}`);
    }
  }
}
