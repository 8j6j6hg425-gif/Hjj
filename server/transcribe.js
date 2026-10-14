// Speech-to-text seam for voice input that can't use the browser's live speech
// recognition — e.g. inside Instagram's in-app browser (mic blocked → user
// uploads a voice memo) or browsers without the Web Speech API (recorded clip).
//
// Provider: local Whisper via Transformers.js (optional dependency). The model
// downloads from the Hugging Face hub on first use (PP_WHISPER_MODEL, default
// onnx-community/whisper-base) or loads from PP_WHISPER_MODEL_DIR. Audio is
// decoded with ffmpeg. If any piece is missing, the API says exactly what.
import { spawn, spawnSync } from 'node:child_process';
import { LANGS } from './director/lang/index.js';

const MODEL = process.env.PP_WHISPER_MODEL || 'onnx-community/whisper-base';
const HAS_FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0;
let pipePromise = null;
let lastError = null;

async function loadPipeline() {
  let tf;
  try { tf = await import('@huggingface/transformers'); }
  catch { throw new Error('Server transcription isn\'t installed (optional package @huggingface/transformers is missing).'); }
  if (process.env.PP_WHISPER_MODEL_DIR) { tf.env.localModelPath = process.env.PP_WHISPER_MODEL_DIR; tf.env.allowRemoteModels = false; }
  try {
    return await tf.pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
  } catch (err) {
    throw new Error(`The speech model (${MODEL}) couldn't be loaded on the server: ${String(err.message || err).slice(0, 160)}`);
  }
}

export function transcribeStatus() {
  if (!HAS_FFMPEG) return { available: false, reason: 'ffmpeg is not installed on the server, so uploaded audio can\'t be decoded.' };
  if (lastError) return { available: false, reason: lastError };
  return { available: true, model: MODEL };
}

function decode(buf) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1']);
    const chunks = [];
    let err = '';
    ff.stdout.on('data', (c) => chunks.push(c));
    ff.stderr.on('data', (c) => { err += c; });
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Couldn't read that audio file (${err.trim().split('\n').pop() || 'unknown format'}).`));
      const b = Buffer.concat(chunks);
      resolve(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)));
    });
    ff.stdin.on('error', () => {});
    ff.stdin.end(buf);
  });
}

export async function transcribe(buf, lang) {
  const st = transcribeStatus();
  if (!st.available) throw Object.assign(new Error(st.reason), { status: 503 });
  const audio = await decode(buf);
  if (audio.length < 16000 * 0.4) throw Object.assign(new Error('That clip is too short — record at least a second of speech.'), { status: 400 });
  if (audio.length > 16000 * 180) throw Object.assign(new Error('Keep voice notes under 3 minutes.'), { status: 413 });
  pipePromise ||= loadPipeline().catch((e) => { pipePromise = null; lastError = e.message; setTimeout(() => { lastError = null; }, 60000); throw e; });
  let asr;
  try { asr = await pipePromise; } catch (e) { throw Object.assign(e, { status: 503 }); }
  const out = await asr(audio, { language: LANGS[lang]?.whisper || 'english', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
  return String(out?.text || '').trim();
}
