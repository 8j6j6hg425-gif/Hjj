// ─── RENDERER SEAM ──────────────────────────────────────────────────────────
// Everything in the app plays episodes through createRenderer(). v1 returns the
// AnimaticRenderer (canvas animatic). In v2, when the server attaches a real
// generated video to the manifest (manifest.video), a VideoRenderer with the
// same interface (load/play/pause/toggle/restart/destroy/posterBlob, onTime,
// onState, onEnd) slots in here and nothing else in the app changes.
// ────────────────────────────────────────────────────────────────────────────
import { AnimaticRenderer } from './animatic.js';

export const RENDERER_VERSION = 'animatic-v1';

export function createRenderer(canvas, manifest, opts) {
  if (manifest.video) {
    throw new Error('This episode was made by a video model renderer, which is not part of v1.');
  }
  return new AnimaticRenderer(canvas, manifest, opts);
}

export const ABOUT_EPISODE = 'About this episode: Pocket Premiere v1 makes cinematic animatics — stylized animation-art scenes with parallax camera motion, character cards using your cast’s approved photos, text-to-speech voices and an original score. It is not photorealistic video of anyone. The renderer sits behind a seam (RendererSeam: renderer/index.js in the app, pipeline/jobs.js on the server) so a true video-generation model can replace it in v2.';
