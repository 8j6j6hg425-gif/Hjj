import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrompt, estimateCost, validatePlan } from '../../tools/scene-swap/lib.mjs';

const root = new URL('../../', import.meta.url).pathname;
const planFile = join(root, 'tools/scene-swap/plan.example.json');
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('scene-swap: example plan is valid and becomes a timeline', () => {
  validatePlan(plan, 45);
  const prompt = buildPrompt(plan, 45);
  assert.match(prompt, /\[00:14\.0-00:17\.0\] As the performer/);
  assert.match(prompt, /\[00:37\.0-00:45\.0\]/);
});

test('scene-swap: edits past the end of the clip are dropped', () => {
  const prompt = buildPrompt(plan, 10);
  assert.match(prompt, /\[00:06\.0-00:10\.0\]/);
  assert.doesNotMatch(prompt, /forest/);
});

test('scene-swap: bad plans are refused', () => {
  assert.throws(() => validatePlan({ edits: [] }, 10), /at least one/);
  assert.throws(() => validatePlan({ edits: [{ at: 5, prompt: 'a' }, { at: 5, prompt: 'b' }] }, 10), /later than/);
  assert.throws(() => validatePlan({ edits: [{ at: 0, prompt: 'a' }], resolution: '8k' }, 10), /resolution/);
  assert.throws(() => validatePlan(plan, 1), /at least 2 seconds/);
});

test('scene-swap: price matches the published table', () => {
  assert.equal(estimateCost(45, '720p'), 9);
  assert.equal(estimateCost(5.01, '720p'), 1.2);
  assert.equal(estimateCost(10, '1080p'), 4);
});

test('scene-swap: full run against a stand-in API', { skip: !hasFfmpeg }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scene-swap-test-'));
  const clip = (name, src) => {
    const file = join(dir, name);
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${src}=s=320x180:r=30:d=3`, '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-pix_fmt', 'yuv420p', file]);
    assert.equal(r.status, 0, String(r.stderr));
    return file;
  };
  const source = clip('source.mp4', 'testsrc');
  const result = readFileSync(clip('result.mp4', 'smptebars'));
  const calls = [];
  let polls = 0;
  let body;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    calls.push(`${req.method} ${req.url}`);
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = (data) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ code: 200, data }));
    if (req.url === '/result.mp4') return res.end(result);
    if (req.headers.authorization !== 'Bearer test') return res.writeHead(401).end('no');
    if (req.url === '/media/upload/binary') return send({ download_url: `${base}/source.mp4` });
    if (req.url === '/alibaba/happywan/video-edit') {
      body = JSON.parse(Buffer.concat(chunks));
      return send({ id: 'job1', status: 'created' });
    }
    polls += 1;
    if (polls === 1) return res.writeHead(503).end('busy');
    return send(polls < 3 ? { status: 'processing' } : { status: 'completed', outputs: [`${base}/result.mp4`] });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const out = join(dir, 'out.mp4');
    const env = { ...process.env, WAVESPEED_API_KEY: 'test', WAVESPEED_BASE_URL: `http://127.0.0.1:${server.address().port}`, SCENE_SWAP_POLL_MS: '10' };
    const cli = (...extra) => new Promise((done) => {
      const p = spawn(process.execPath, [join(root, 'tools/scene-swap/index.mjs'), '--video', source, '--plan', planFile, '--out', out, ...extra], { env });
      let log = '';
      p.stdout.on('data', (d) => { log += d; });
      p.stderr.on('data', (d) => { log += d; });
      p.on('close', (code) => done({ code, log }));
    });

    const dry = await cli();
    assert.equal(dry.code, 0, dry.log);
    assert.match(dry.log, /\$0\.\d\d/);
    assert.equal(calls.length, 0, 'a preview must not contact the API');

    const paid = await cli('--yes');
    assert.equal(paid.code, 0, paid.log);
    assert.equal(calls.filter((c) => c.startsWith('POST /alibaba')).length, 1);
    assert.equal(body.resolution, '720p');
    assert.equal(body.generate_audio, true);
    const info = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', out], { encoding: 'utf8' }).stdout);
    const video = info.streams.find((s) => s.codec_type === 'video');
    assert.deepEqual([video.width, video.height], [1080, 1920]);
    assert.ok(info.streams.some((s) => s.codec_type === 'audio'));
    assert.ok(Math.abs(Number(info.format.duration) - 3) < 0.2);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
