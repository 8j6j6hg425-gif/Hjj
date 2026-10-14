// MP4 export: records the animatic (picture + score + stingers + burned-in
// captions) in real time with MediaRecorder, then uploads it. If the browser
// records WebM, the server converts it to MP4 with ffmpeg.
import { createRenderer } from './index.js';
import { api, auth } from '../api.js';

const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function exportSupport() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return { ok: false, reason: 'This browser can\'t record video from the app (MediaRecorder / canvas capture missing). Try Safari 14.5+ or Chrome.' };
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
  if (!type) return { ok: false, reason: 'This browser can\'t record a supported video format.' };
  return { ok: true, type, native: type.startsWith('video/mp4') };
}

export async function recordEpisode(manifest, canvas, { onProgress, signal } = {}) {
  const sup = exportSupport();
  if (!sup.ok) throw new Error(sup.reason);
  const r = createRenderer(canvas, manifest, { voices: false, record: true, monitor: false });
  await r.load();
  const video = canvas.captureStream(30);
  const chunks = [];
  let rec;
  await new Promise((resolve, reject) => {
    r.opts.onTime = (t) => onProgress?.(t / manifest.duration);
    r.opts.onEnd = () => setTimeout(() => rec.state !== 'inactive' && rec.stop(), 250);
    r.play();
    const tracks = [...video.getVideoTracks()];
    const aud = r.audioStream;
    if (aud) tracks.push(...aud.getAudioTracks());
    rec = new MediaRecorder(new MediaStream(tracks), { mimeType: sup.type, videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 160_000 });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = resolve;
    rec.onerror = (e) => reject(e.error || new Error('Recording failed'));
    rec.start(1000);
    signal?.addEventListener('abort', () => { r.destroy(); if (rec.state !== 'inactive') rec.stop(); reject(new DOMException('Export cancelled', 'AbortError')); });
  });
  r.destroy();
  video.getTracks().forEach((t) => t.stop());
  return new Blob(chunks, { type: sup.type.split(';')[0] });
}

export async function uploadExport(episodeId, blob) {
  return api(`/api/episodes/${episodeId}/export`, { method: 'POST', body: blob, raw: true, headers: { 'Content-Type': blob.type } });
}

export const downloadUrl = (url) => `${url}?t=${encodeURIComponent(auth.token)}`;
