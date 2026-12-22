#!/usr/bin/env node
// Edit a real clip with HappyWan (Wan 4.0) video-edit and lay it out next to the original.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { openAsBlob } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_SECONDS, buildFilter, buildPrompt, estimateCost, validatePlan } from './lib.mjs';

const API = process.env.WAVESPEED_BASE_URL ?? 'https://api.wavespeed.ai/api/v3';
const MODEL = 'alibaba/happywan/video-edit';
const POLL_MS = Number(process.env.SCENE_SWAP_POLL_MS ?? 4000);
const TIMEOUT_MS = 45 * 60_000;
const USAGE = `Usage:
  node tools/scene-swap/index.mjs --video clip.mp4 --plan plan.json [--out out.mp4]
      Shows the prompt and the estimated price. Spends nothing.
  ... --yes             Uploads the clip and runs the paid edit.
  ... --resume <id>     Collects an edit that was already submitted.
  ... --edited ai.mp4   Skips the API and only builds the split screen.`;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.error) throw new Error(`Could not run ${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stderr.trim().slice(-1500)}`);
  return r.stdout;
}

function probe(file) {
  const info = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file]));
  return { duration: Number(info.format.duration), audio: info.streams.some((s) => s.codec_type === 'audio') };
}

async function api(path, init = {}) {
  const key = process.env.WAVESPEED_API_KEY;
  if (!key) throw new Error('Set WAVESPEED_API_KEY first (create one at wavespeed.ai).');
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${key}` } });
  const body = await res.text();
  if (!res.ok) throw Object.assign(new Error(`WaveSpeed answered ${res.status}: ${body.slice(0, 500)}`), { status: res.status });
  const json = JSON.parse(body);
  return json.data ?? json;
}

async function submit(clip, plan, prompt) {
  const form = new FormData();
  form.set('file', await openAsBlob(clip, { type: 'video/mp4' }), 'source.mp4');
  console.log('Uploading the clip...');
  const { download_url: video } = await api('/media/upload/binary', { method: 'POST', body: form });
  if (!video) throw new Error('The upload answer had no download_url.');
  // Submitted once on purpose: retrying an unclear failure could pay twice.
  const task = await api(`/${MODEL}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, video, resolution: plan.resolution ?? '720p', generate_audio: plan.generateAudio ?? true }),
  });
  if (!task.id) throw new Error('No task id came back. Check your WaveSpeed history before running again.');
  return task.id;
}

async function collect(id, file) {
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    let task;
    try {
      task = await api(`/predictions/${encodeURIComponent(id)}/result`);
    } catch (err) {
      // Reading a result is free, so brief network and server errors are retried.
      if (err.status && err.status < 500 && err.status !== 429) throw err;
    }
    if (task?.status === 'completed') {
      const url = task.outputs?.[0];
      if (typeof url !== 'string') throw new Error('The edit finished without a video.');
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Could not download the result (${res.status}): ${url}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return;
    }
    if (['failed', 'cancelled', 'timeout', 'deleted'].includes(task?.status)) {
      throw new Error(`The edit ended as ${task.status}: ${task.error || 'no reason given'}`);
    }
    if (Date.now() > deadline) throw new Error('Timed out while waiting.');
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

function findFont(override, candidates) {
  const font = [override, ...candidates].filter(Boolean).find((f) => existsSync(f));
  if (!font) throw new Error('No font found. Set "font" in the plan to the path of a .ttf file.');
  return font;
}

function compose({ edited, original, plan, out, work }) {
  const put = (name, text) => {
    const file = join(work, name);
    writeFileSync(file, text);
    return file;
  };
  const captions = plan.captions ?? [];
  const files = {
    title: put('title.txt', plan.title ?? ''),
    edited: put('edited.txt', 'AI EDIT'),
    original: put('original.txt', 'ORIGINAL'),
    captions: captions.map((c, i) => put(`caption${i}.txt`, c.text)),
  };
  const fonts = {
    bold: findFont(plan.font, ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf']),
    mono: findFont(plan.font, ['/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', '/System/Library/Fonts/Supplemental/Courier New.ttf', 'C:/Windows/Fonts/consola.ttf']),
  };
  mkdirSync(dirname(out), { recursive: true });
  run('ffmpeg', ['-v', 'error', '-y', '-i', edited, '-i', original,
    '-filter_complex', buildFilter({ files, captions, fonts }),
    '-map', '[v]', '-map', probe(edited).audio ? '0:a:0' : '1:a:0?',
    '-t', String(probe(edited).duration),
    '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
}

async function main() {
  const { values: o } = parseArgs({
    options: {
      video: { type: 'string' }, plan: { type: 'string' }, out: { type: 'string', default: 'scene-swap.mp4' },
      edited: { type: 'string' }, resume: { type: 'string' }, yes: { type: 'boolean', default: false }, help: { type: 'boolean' },
    },
  });
  if (o.help || !o.video || !o.plan) return console.log(USAGE);
  const plan = JSON.parse(readFileSync(o.plan, 'utf8'));
  const out = resolve(o.out);
  const duration = Math.min(MAX_SECONDS, probe(o.video).duration);
  validatePlan(plan, duration);
  const prompt = buildPrompt(plan, duration);

  if (!o.edited && !o.resume && !o.yes) {
    console.log(`${prompt}\n\nClip: ${duration.toFixed(1)} s. Estimated list price: $${estimateCost(duration, plan.resolution).toFixed(2)}.`);
    return console.log('Nothing was uploaded. Add --yes to run it.');
  }

  const work = mkdtempSync(join(tmpdir(), 'scene-swap-'));
  try {
    let edited = o.edited;
    if (!edited) {
      let id = o.resume;
      if (!id) {
        const clip = join(work, 'source.mp4');
        run('ffmpeg', ['-v', 'error', '-y', '-i', o.video, '-t', String(MAX_SECONDS), '-vf', "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
          '-c:v', 'libx264', '-crf', '20', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-map_metadata', '-1', clip]);
        id = await submit(clip, plan, prompt);
        console.log(`Submitted. If this stops, continue with: --resume ${id}`);
      }
      edited = out.replace(/(\.[^./\\]+)?$/, '.edited.mp4');
      mkdirSync(dirname(out), { recursive: true });
      await collect(id, edited);
      console.log(`AI edit saved: ${edited}`);
    }
    compose({ edited, original: o.video, plan, out, work });
    console.log(`Split screen saved: ${out}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
