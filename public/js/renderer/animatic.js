// AnimaticRenderer (v1): plays an episode manifest on a <canvas> as a cinematic
// animatic — scene art with Ken Burns / parallax motion, character dialogue
// cards with consented cast photos, TTS voices, score + stingers, title cards,
// opening credits, cliffhanger and end card. Exactly manifest.duration seconds.
import { Score, audioContext } from './audio.js';
import { speak, hush, unlockSpeech } from './tts.js';
import { withAuth } from '../api.js';

export const W = 720, H = 1280;

const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, p) => a + (b - a) * p;

function loadImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = withAuth(url);
  });
}

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function rasterize(img, w, h) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  const s = Math.max(w / img.width, h / img.height);
  g.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
  return c;
}

function circleCrop(img, size = 256) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
  const s = Math.max(size / img.width, size / img.height);
  g.drawImage(img, (size - img.width * s) / 2, (size - img.height * s) / 2.4, img.width * s, img.height * s);
  return c;
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Line wrapping that works for spaced scripts AND for Chinese/Japanese/Korean
// (CJK characters can break anywhere; overlong words are split by character).
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
function tokens(text) {
  const out = [];
  for (const part of String(text).split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) { out.push(' '); continue; }
    if (CJK.test(part)) { for (const ch of part) out.push(ch); } else out.push(part);
  }
  return out;
}
function wrap(g, text, maxW) {
  const lines = [];
  let cur = '';
  for (const tok of tokens(text)) {
    if (tok === ' ') { if (cur) cur += ' '; continue; }
    const test = cur + tok;
    if (g.measureText(test).width <= maxW || !cur.trim()) {
      if (g.measureText(test).width > maxW && !cur.trim()) {
        // a single token longer than the line: split it by character
        let piece = '';
        for (const ch of tok) { if (g.measureText(piece + ch).width > maxW && piece) { lines.push(piece); piece = ch; } else piece += ch; }
        cur = piece;
      } else cur = test;
    } else { lines.push(cur.trim()); cur = tok; }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

function seeded(n) { let s = n >>> 0 || 3; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export class AnimaticRenderer {
  constructor(canvasEl, manifest, opts = {}) {
    this.canvas = canvasEl;
    this.canvas.width = W; this.canvas.height = H;
    this.g = canvasEl.getContext('2d', { alpha: false });
    this.m = manifest;
    this.opts = { voices: true, record: false, monitor: true, safeRight: 0, safeX: 0, ...opts };
    this.style = manifest.style;
    this.segments = manifest.timeline.segments;
    this.duration = manifest.duration;
    this.artSrc = {};
    this.artCache = new Map();
    this.photos = {};
    this.S = { episode: 'EPISODE {n}', previously: 'PREVIOUSLY ON', tbc: 'To be continued…', starring: 'STARRING', featuring: 'FEATURING', writtenBy: 'WRITTEN BY', directedBy: 'DIRECTED BY', playedBy: 'played by {name}', original: 'original character', silhouette: 'recast — face not approved', continue: 'Continue the story  ➜', made: 'Made with Pocket Premiere', animatic: 'Animatic: animated art + motion, not real video', starringLine: 'Starring {names}', as: 'as {character}', ...(manifest.strings || {}) };
    this.offset = 0;
    this.playing = false;
    this.ended = false;
    this.spoken = new Set();
    this.raf = null;
    this.rand = seeded(manifest.music?.seed || 1);
    this.particles = Array.from({ length: 70 }, () => ({ x: this.rand(), y: this.rand(), z: 0.3 + this.rand() * 0.7, s: this.rand() }));
  }

  async load(onProgress) {
    // Art: 3 parallax layers per shot (bg sky / mid scene / fg atmosphere). The
    // decoded SVGs are kept; bitmaps are rasterized lazily with a small LRU so
    // memory stays low on mid-range phones.
    const urls = Object.entries(this.m.art || {});
    let done = 0;
    const chars = Object.values(this.m.characters);
    const total = urls.length + chars.length + 1;
    const step = () => onProgress?.(++done / total);
    await Promise.all([
      ...urls.map(async ([k, layers]) => {
        const set = typeof layers === 'string' ? { mid: layers } : layers;
        const imgs = {};
        await Promise.all(Object.entries(set).map(async ([name, url]) => { imgs[name] = await loadImage(url); }));
        this.artSrc[k] = imgs;
        step();
      }),
      ...chars.map(async (ch) => {
        const list = ch.photos || (ch.photo ? [ch.photo] : []);
        const imgs = (await Promise.all(list.map(loadImage))).filter(Boolean);
        if (imgs.length) this.photos[ch.name] = imgs.map((i) => circleCrop(i));
        step();
      }),
      (async () => { try { await Promise.all([document.fonts.load(`64px "${this.style.font}"`), document.fonts.load('40px "Bebas Neue"')]); } catch { /* font fallback */ } step(); })(),
    ]);
    const keyLayers = this.layers(this.m.keyArt) || this.layers(Object.keys(this.artSrc)[0]);
    if (keyLayers) {
      const tiny = canvas(27, 48); const tg = tiny.getContext('2d');
      for (const name of ['bg', 'mid', 'fg']) if (keyLayers[name]) tg.drawImage(keyLayers[name], 0, 0, 27, 48);
      this.blurKey = tiny;
    }
    this.grain = canvas(160, 160);
    const gg = this.grain.getContext('2d');
    const id = gg.createImageData(160, 160);
    for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    gg.putImageData(id, 0, 0);
    this.grainPattern = this.g.createPattern(this.grain, 'repeat');
    this.vignette = this.g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.72);
    this.vignette.addColorStop(0, 'rgba(0,0,0,0)'); this.vignette.addColorStop(1, 'rgba(0,0,0,0.6)');
    this.loaded = true;
    this.drawFrame(Math.min(this.offset, this.duration - 0.01));
    return this;
  }

  // Phones taller than 9:16 crop the sides (object-fit: cover). Keep text inside
  // the visible area, and clear of an on-screen action rail (CSS px).
  fitTo(cssW, cssH, railCss = 0) {
    if (!cssW || !cssH) return;
    const visibleW = Math.min(W, (H * cssW) / cssH);
    this.opts.safeX = Math.max(0, (W - visibleW) / 2);
    this.opts.safeRight = railCss * (visibleW / cssW);
    if (!this.playing && this.loaded) this.drawFrame(this.offset);
  }

  get sw() { return W - 2 * this.opts.safeX; }

  // ── transport ──
  get time() {
    if (!this.playing) return this.offset;
    if (this.score) return this.score.time();
    return this.offset + (performance.now() - this.wallStart) / 1000;
  }

  play() {
    if (this.playing || !this.loaded) return;
    if (this.ended) { this.offset = 0; this.ended = false; this.spoken.clear(); }
    if (this.opts.voices) unlockSpeech();
    const ctx = audioContext();
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      this.score = new Score(ctx, this.m.music, this.segments, { record: this.opts.record, monitor: this.opts.monitor });
      this.score.start(this.offset);
    } else this.score = null;
    // Lines already passed are not re-spoken after a resume.
    for (const l of this.lines()) if (l.start < this.offset - 0.2) this.spoken.add(l.key);
    this.wallStart = performance.now();
    this.playing = true;
    this.opts.onState?.('playing');
    const loop = () => {
      if (!this.playing) return;
      const t = this.time;
      if (t >= this.duration) { this.finish(); return; }
      this.drawFrame(t);
      this.voice(t);
      this.opts.onTime?.(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.time;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.score?.stop(); this.score = null;
    if (this.opts.voices) hush();
    this.opts.onState?.('paused');
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  restart() { this.pause(); this.offset = 0; this.ended = false; this.spoken.clear(); this.play(); }

  finish() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.drawFrame(this.duration - 0.01);
    this.score?.stop(); this.score = null;
    this.offset = this.duration; this.ended = true;
    if (this.opts.voices) hush();
    this.opts.onTime?.(this.duration);
    this.opts.onState?.('ended');
    this.opts.onEnd?.();
  }

  destroy() { this.pause(); this.artSrc = {}; this.artCache.clear(); this.photos = {}; }

  // Rasterize a shot's layers on demand (LRU of 6 shots).
  layers(key) {
    if (!key) return null;
    let l = this.artCache.get(key);
    if (l) { this.artCache.delete(key); this.artCache.set(key, l); return l; }
    const src = this.artSrc[key];
    if (!src) return null;
    l = {};
    if (src.bg) l.bg = rasterize(src.bg, W / 2, H / 2);
    if (src.mid) l.mid = rasterize(src.mid, W, H);
    if (src.fg) l.fg = rasterize(src.fg, W * 0.75, H * 0.75);
    this.artCache.set(key, l);
    while (this.artCache.size > 6) this.artCache.delete(this.artCache.keys().next().value);
    return l;
  }

  fmtS(key, vars = {}) { return String(this.S[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)); }

  get audioStream() { return this.score?.streamDest?.stream || null; }

  lines() {
    if (!this._lines) {
      this._lines = this.segments.flatMap((s) => (s.shots || []).flatMap((sh) => sh.dialogue.map((d, i) => ({ ...d, key: `${sh.start}-${i}` }))));
    }
    return this._lines;
  }

  voice(t) {
    if (!this.opts.voices) return;
    for (const l of this.lines()) {
      if (!this.spoken.has(l.key) && t >= l.start && t < l.start + 0.6) {
        this.spoken.add(l.key);
        speak(l.line, this.m.characters[l.character]?.voice);
      }
    }
  }

  async posterBlob() {
    const title = this.segments.find((s) => s.type === 'title');
    this.drawFrame(title ? title.start + title.dur * 0.75 : 1);
    return new Promise((r) => this.canvas.toBlob(r, 'image/png'));
  }

  // ── drawing ──
  font(size, family = this.style.font) { return `${size}px "${family}", "Bebas Neue", Impact, sans-serif`; }
  caseT(s) { return this.style.titleCase === 'upper' ? String(s).toUpperCase() : s; }

  drawArt(key, camera, p, alpha = 1) {
    const L = this.layers(key);
    const g = this.g;
    g.globalAlpha = alpha;
    if (!L) {
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, this.style.palette.sky[0]); gr.addColorStop(1, this.style.palette.sky[2]);
      g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1; return;
    }
    let s = 1.12, dx = 0, dy = 0;
    const e = ease(p);
    switch (camera) {
      case 'push-in': s = lerp(1.06, 1.24, e); break;
      case 'pull-out': s = lerp(1.26, 1.06, e); break;
      case 'pan-left': s = 1.22; dx = lerp(0.08, -0.08, e) * W; break;
      case 'pan-right': s = 1.22; dx = lerp(-0.08, 0.08, e) * W; break;
      case 'tilt-up': s = 1.22; dy = lerp(-0.07, 0.07, e) * H; break;
      default: s = lerp(1.1, 1.18, e); dx = lerp(-0.02, 0.03, e) * W; dy = lerp(0.02, -0.02, e) * H;
    }
    // Parallax: the sky drifts least, the scene follows the camera, the
    // foreground atmosphere moves most — real depth from layered art.
    const layer = (img, depth, extra) => {
      if (!img) return;
      const sc = 1 + (s - 1) * depth + extra;
      const w = W * sc, h = H * sc;
      g.drawImage(img, (W - w) / 2 + dx * depth, (H - h) / 2 + dy * depth, w, h);
    };
    g.imageSmoothingEnabled = true;
    layer(L.bg, 0.45, 0.04);
    layer(L.mid, 1, 0);
    layer(L.fg, 1.7, 0.06);
    g.globalAlpha = 1;
  }

  drawBlurKey(dark = 0.55) {
    const g = this.g;
    if (this.blurKey) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(this.blurKey, -20, -20, W + 40, H + 40); }
    else { g.fillStyle = this.style.palette.ink; g.fillRect(0, 0, W, H); }
    g.fillStyle = `rgba(0,0,0,${dark})`; g.fillRect(0, 0, W, H);
  }

  drawShots(seg, t) {
    const shots = seg.shots || [];
    let idx = shots.findIndex((s) => t >= s.start && t < s.start + s.dur);
    if (idx < 0) idx = shots.length - 1;
    const shot = shots[idx];
    if (!shot) return null;
    const p = clamp01((t - shot.start) / shot.dur);
    const prev = shots[idx - 1];
    if (p > 0.5 && shots[idx + 1]) this.layers(shots[idx + 1].artKey);
    const fadeIn = clamp01((t - shot.start) / 0.5);
    if (prev && fadeIn < 1) this.drawArt(prev.artKey, prev.camera, 1, 1);
    this.drawArt(shot.artKey, shot.camera, p, prev ? fadeIn : 1);
    return shot;
  }

  drawFx(t) {
    const g = this.g, k = this.style.key, pal = this.style.palette;
    g.save();
    if (k === 'horror' || k === 'mystery') {
      for (let i = 0; i < 3; i++) {
        const x = ((t * (8 + i * 5) + i * 300) % (W + 600)) - 300;
        const gr = g.createRadialGradient(x, H * (0.62 + i * 0.1), 10, x, H * (0.62 + i * 0.1), 360);
        gr.addColorStop(0, `${pal.fog}2a`); gr.addColorStop(1, `${pal.fog}00`);
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      if (k === 'mystery') {
        g.strokeStyle = 'rgba(200,210,220,0.18)'; g.lineWidth = 1.5;
        for (const pt of this.particles) { const y = ((pt.y + t * 0.5 * pt.z) % 1) * H, x = pt.x * W; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6, y + 26 * pt.z); g.stroke(); }
      }
    } else if (k === 'scifi') {
      g.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = (t * 40) % 6; y < H; y += 6) g.fillRect(0, y, W, 2);
      if (Math.sin(t * 3.1) > 0.985) { const y = (Math.sin(t * 77) * 0.5 + 0.5) * H; g.drawImage(this.canvas, 0, y, W, 40, 14, y, W, 40); }
    } else if (k === 'space') {
      g.fillStyle = 'rgba(255,255,255,0.7)';
      for (const pt of this.particles) {
        const z = ((pt.s + t * 0.08 * pt.z) % 1);
        const x = W / 2 + (pt.x - 0.5) * W * z * 2.2, y = H / 2 + (pt.y - 0.5) * H * z * 2.2;
        g.globalAlpha = z * 0.8; g.fillRect(x, y, 1.5 + z * 2.5, 1.5 + z * 2.5);
      }
      g.globalAlpha = 1;
    } else if (k === 'drama') {
      const x = W * (0.8 + Math.sin(t * 0.3) * 0.15);
      const gr = g.createRadialGradient(x, H * 0.15, 10, x, H * 0.15, 520);
      gr.addColorStop(0, 'rgba(255,190,120,0.22)'); gr.addColorStop(1, 'rgba(255,190,120,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    } else if (k === 'comedy') {
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, W, H);
    }
    g.restore();
  }

  drawDialogue(shot, t) {
    if (!shot) return;
    const line = shot.dialogue.find((d) => t >= d.start && t < d.start + d.dur);
    if (!line) return;
    const g = this.g;
    const ch = this.m.characters[line.character] || { name: line.character, color: '#f5c542' };
    const p = clamp01((t - line.start) / 0.25);
    const out = clamp01((line.start + line.dur - t) / 0.2);
    const a = Math.min(p, out);
    const typed = line.line.slice(0, Math.ceil(line.line.length * clamp01((t - line.start) / (line.dur * 0.45))));
    g.save();
    g.globalAlpha = a;
    const cardX = 30 + this.opts.safeX, cardW = this.sw - 60 - this.opts.safeRight, top = H * 0.555 + (1 - ease(p)) * 24;
    g.font = '600 33px -apple-system, "SF Pro Text", Roboto, sans-serif';
    const lines = wrap(g, line.line, cardW - 60).slice(0, 3);
    const cardH = 132 + lines.length * 42;
    rr(g, cardX, top, cardW, cardH, 30);
    g.fillStyle = 'rgba(8,8,8,0.62)'; g.fill();
    g.lineWidth = 2; g.strokeStyle = `${ch.color}88`; g.stroke();
    // portrait
    const cx = cardX + 66, cy = top + 62, r = 44;
    g.beginPath(); g.arc(cx, cy, r + 5, 0, Math.PI * 2); g.fillStyle = ch.color; g.fill();
    const list = this.photos[ch.name];
    // Rotate the cast member's approved photos across scenes.
    const ph = list ? list[(Math.round(shot.start * 10) + shot.dialogue.indexOf(line)) % list.length] : null;
    if (ph) g.drawImage(ph, cx - r, cy - r, r * 2, r * 2);
    else {
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = '#151515'; g.fill();
      g.fillStyle = '#3a3a3a'; g.beginPath(); g.arc(cx, cy - 10, 16, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(cx, cy + 28, 28, 20, 0, Math.PI, 0); g.fill();
    }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = ch.color; g.font = '800 30px -apple-system, "SF Pro Text", Roboto, sans-serif';
    g.fillText(ch.name, cx + r + 22, top + 56);
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '500 22px -apple-system, "SF Pro Text", Roboto, sans-serif';
    g.fillText(ch.actor ? this.fmtS('playedBy', { name: ch.actor }) : ch.blocked ? this.fmtS('silhouette') : this.fmtS('original'), cx + r + 22, top + 88);
    g.fillStyle = '#fff'; g.font = '600 33px -apple-system, "SF Pro Text", Roboto, sans-serif';
    const typedLines = wrap(g, typed, cardW - 60).slice(0, 3);
    typedLines.forEach((l, i) => g.fillText(l, cardX + 30, top + 150 + i * 42));
    g.restore();
  }

  drawTitle(seg, t) {
    const g = this.g, p = clamp01((t - seg.start) / seg.dur), st = this.style, pal = st.palette;
    this.drawBlurKey(0.45);
    const title = this.caseT(this.m.seriesTitle);
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 104;
    g.font = this.font(size);
    while (g.measureText(title).width > this.sw - 60 && size > 40) { size -= 4; g.font = this.font(size); }
    const lines = g.measureText(title).width > this.sw - 60 ? wrap(g, title, this.sw - 60) : [title];
    const y0 = H * 0.44 - (lines.length - 1) * size * 0.55;
    let alpha = ease(p / 0.25), scale = 1, jitter = 0;
    if (st.titleAnim === 'flicker') { alpha = p < 0.3 ? (Math.sin(t * 60) > 0.2 ? 1 : 0.15) * ease(p / 0.1) : 1; jitter = p < 0.3 ? (Math.random() - 0.5) * 6 : 0; }
    if (st.titleAnim === 'warp') { scale = lerp(2.6, 1, ease(p / 0.3)); }
    if (st.titleAnim === 'bounce') { const q = clamp01(p / 0.35); scale = q < 1 ? 1 + Math.sin(q * Math.PI * 2.5) * (1 - q) * 0.5 : 1; scale *= ease(q * 3); }
    if (st.titleAnim === 'warp') {
      g.strokeStyle = `${pal.glow}66`; g.lineWidth = 2;
      for (const pt of this.particles.slice(0, 40)) { const a = pt.x * Math.PI * 2, r1 = 80 + pt.s * 200 * (1 - p), r2 = r1 + 260 * (1 - ease(p / 0.4)); g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * r1, H * 0.44 + Math.sin(a) * r1); g.lineTo(W / 2 + Math.cos(a) * r2, H * 0.44 + Math.sin(a) * r2); g.stroke(); }
    }
    g.translate(W / 2 + jitter, H * 0.44); g.scale(scale, scale); g.translate(-W / 2, -H * 0.44);
    g.globalAlpha = alpha;
    g.shadowColor = pal.accent; g.shadowBlur = st.key === 'horror' ? 30 : 22;
    g.fillStyle = st.key === 'comedy' ? '#fff8e0' : '#fff';
    lines.forEach((l, i) => {
      if (st.titleAnim === 'scan') {
        g.save(); g.beginPath(); g.rect(0, 0, W * ease(p / 0.45), H); g.clip();
        g.fillText(l, W / 2, y0 + i * size * 1.05); g.restore();
      } else if (st.titleAnim === 'reveal') {
        const n = Math.ceil(l.length * ease(p / 0.55));
        g.fillText(l.slice(0, n), W / 2, y0 + i * size * 1.05);
      } else g.fillText(l, W / 2, y0 + i * size * 1.05);
    });
    if (st.key === 'comedy') { g.shadowBlur = 0; g.lineWidth = 5; g.strokeStyle = pal.accent; lines.forEach((l, i) => g.strokeText(l, W / 2, y0 + i * size * 1.05)); }
    g.restore();
    g.save();
    g.textAlign = 'center';
    g.globalAlpha = ease((p - 0.35) / 0.25);
    g.fillStyle = pal.accent; g.fillRect(W / 2 - 40, H * 0.44 + lines.length * size * 0.55 + 18, 80, 4);
    g.fillStyle = '#fff'; g.font = '400 42px "Bebas Neue", Impact, sans-serif';
    g.fillText(this.fmtS('episode', { n: this.m.number }), W / 2, H * 0.44 + lines.length * size * 0.55 + 74);
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = 'italic 500 28px -apple-system, Georgia, serif';
    g.fillText(`“${this.m.title}”`, W / 2, H * 0.44 + lines.length * size * 0.55 + 116);
    g.restore();
  }

  creditCards() {
    if (this._credits) return this._credits;
    const c = this.m.credits;
    const cards = [{ label: '', big: c.production }];
    for (const s of c.starring) cards.push({ label: this.fmtS('starring'), big: s.actor, small: this.fmtS('as', { character: s.character }), photo: s.character });
    if (!c.starring.length && c.originals.length) cards.push({ label: this.fmtS('featuring'), big: c.originals.slice(0, 3).join(' · ') });
    cards.push({ label: this.fmtS('writtenBy'), big: c.writtenBy });
    cards.push({ label: this.fmtS('directedBy'), big: c.directedBy });
    this._credits = cards;
    return cards;
  }

  drawCredits(seg, t) {
    const g = this.g, cards = this.creditCards();
    const per = seg.dur / cards.length;
    const i = Math.min(cards.length - 1, Math.floor((t - seg.start) / per));
    const p = clamp01((t - seg.start - i * per) / per);
    this.drawArt(this.m.keyArt, 'push-in', clamp01((t - seg.start) / seg.dur), 1);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, W, H);
    const card = cards[i];
    const a = Math.min(ease(p / 0.2), ease((1 - p) / 0.15));
    g.save(); g.globalAlpha = a; g.textAlign = 'center';
    let y = H * 0.46;
    if (card.photo && this.photos[card.photo]) {
      const phs = this.photos[card.photo];
      const r = 92;
      g.beginPath(); g.arc(W / 2, y - 150, r + 6, 0, Math.PI * 2); g.fillStyle = this.style.palette.accent; g.fill();
      g.drawImage(phs[Math.floor(p * phs.length) % phs.length], W / 2 - r, y - 150 - r, r * 2, r * 2);
      y += 20;
    }
    if (card.label) { g.fillStyle = this.style.palette.accent; g.font = '400 34px "Bebas Neue", Impact, sans-serif'; g.fillText(card.label.split('').join(String.fromCharCode(8202)), W / 2, y); }
    g.fillStyle = '#fff';
    let size = 72; g.font = this.font(size);
    const big = this.caseT(card.big);
    while (g.measureText(big).width > this.sw - 60 && size > 34) { size -= 4; g.font = this.font(size); }
    g.fillText(big, W / 2, y + 30 + size * 0.8);
    if (card.small) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = 'italic 500 30px -apple-system, Georgia, serif'; g.fillText(card.small, W / 2, y + 60 + size * 1.2); }
    g.restore();
  }

  drawRecap(seg, t) {
    const g = this.g;
    const shot = this.drawShots(seg, t);
    if (!shot) this.drawBlurKey(0.3);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, W, H);
    g.save(); g.textAlign = 'center';
    g.fillStyle = this.style.palette.accent; g.font = '400 40px "Bebas Neue", Impact, sans-serif';
    g.fillText(this.fmtS('previously'), W / 2, H * 0.2);
    g.fillStyle = '#fff'; g.font = this.font(58); g.fillText(this.caseT(this.m.seriesTitle), W / 2, H * 0.2 + 70);
    if (seg.text) {
      g.font = '500 30px -apple-system, Roboto, sans-serif';
      const lines = wrap(g, seg.text, this.sw - 90).slice(0, 4);
      g.globalAlpha = ease((t - seg.start) / 1.2);
      lines.forEach((l, i) => g.fillText(l, W / 2, H * 0.72 + i * 40));
    }
    g.restore();
  }

  drawCliff(seg, t) {
    const g = this.g, p = clamp01((t - seg.start) / seg.dur);
    const lastAct = [...this.segments].reverse().find((s) => s.type === 'act');
    const last = lastAct?.shots?.[lastAct.shots.length - 1];
    if (last) this.drawArt(last.artKey, last.camera, 1 + p * 0.2, 1);
    g.fillStyle = `rgba(0,0,0,${0.35 + p * 0.3})`; g.fillRect(0, 0, W, H);
    if (p < 0.08) { g.fillStyle = `rgba(255,255,255,${(1 - p / 0.08) * 0.85})`; g.fillRect(0, 0, W, H); }
    g.save(); g.textAlign = 'center'; g.fillStyle = '#fff';
    g.font = '700 40px -apple-system, Roboto, sans-serif';
    const lines = wrap(g, seg.text, this.sw - 80).slice(0, 4);
    g.globalAlpha = ease((p - 0.05) / 0.2);
    lines.forEach((l, i) => g.fillText(l, W / 2, H * 0.42 + i * 52));
    if (seg.kind !== 'button') {
      g.globalAlpha = ease((p - 0.5) / 0.2);
      g.fillStyle = this.style.palette.accent; g.font = this.font(64);
      g.fillText(this.caseT(this.fmtS('tbc')), W / 2, H * 0.42 + lines.length * 52 + 90);
    }
    g.restore();
  }

  drawEnd(seg, t) {
    const g = this.g, p = clamp01((t - seg.start) / seg.dur), st = this.style;
    this.drawBlurKey(0.62);
    g.save(); g.textAlign = 'center'; g.globalAlpha = ease(p / 0.15);
    g.fillStyle = st.palette.accent; g.font = '400 34px "Bebas Neue", Impact, sans-serif';
    g.fillText(`${this.fmtS('episode', { n: this.m.number })} · ${(this.m.genreLabel || this.m.genre).toUpperCase()}`, W / 2, H * 0.27);
    g.fillStyle = '#fff';
    let size = 84; g.font = this.font(size);
    const title = this.caseT(this.m.seriesTitle);
    while (g.measureText(title).width > this.sw - 60 && size > 36) { size -= 4; g.font = this.font(size); }
    g.fillText(title, W / 2, H * 0.27 + 30 + size);
    const starring = this.m.credits.starring.map((s) => s.actor);
    g.font = '500 28px -apple-system, Roboto, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.8)';
    if (starring.length) wrap(g, this.fmtS('starringLine', { names: starring.join(', ') }), this.sw - 80).slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, H * 0.45 + i * 38));
    g.font = 'italic 500 30px -apple-system, Georgia, serif'; g.fillStyle = st.palette.glow;
    g.fillText(st.endTag, W / 2, H * 0.56);
    // CTA pill
    const pw = Math.min(420, this.sw - 60), ph = 78, px = (W - pw) / 2, py = H * 0.63;
    rr(g, px, py, pw, ph, 39); g.fillStyle = '#fff'; g.fill();
    g.fillStyle = '#000'; g.font = '700 30px -apple-system, Roboto, sans-serif';
    g.fillText(this.fmtS('continue'), W / 2, py + 50);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '500 21px -apple-system, Roboto, sans-serif';
    g.fillText(this.fmtS('made'), W / 2, H * 0.9);
    g.fillText(this.fmtS('animatic'), W / 2, H * 0.9 + 28);
    g.restore();
  }

  drawFrame(t) {
    const g = this.g;
    t = Math.max(0, Math.min(this.duration - 0.001, t));
    const seg = this.segments.find((s) => t >= s.start && t < s.start + s.dur) || this.segments[this.segments.length - 1];
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    let shot = null;
    switch (seg.type) {
      case 'recap': this.drawRecap(seg, t); break;
      case 'coldOpen': case 'act': shot = this.drawShots(seg, t); break;
      case 'title': this.drawTitle(seg, t); break;
      case 'credits': this.drawCredits(seg, t); break;
      case 'cliffhanger': this.drawCliff(seg, t); break;
      case 'endCard': this.drawEnd(seg, t); break;
      default: break;
    }
    this.drawFx(t);
    if (shot) this.drawDialogue(shot, t);
    // grade, vignette, letterbox, grain
    g.fillStyle = this.vignette; g.fillRect(0, 0, W, H);
    if (this.style.letterbox && (seg.type === 'act' || seg.type === 'coldOpen')) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, 54); g.fillRect(0, H - 54, W, 54);
    }
    if (this.style.grain && this.grainPattern) {
      g.save(); g.globalAlpha = this.style.grain; g.globalCompositeOperation = 'overlay';
      g.translate(Math.floor(Math.random() * 160), Math.floor(Math.random() * 160));
      g.fillStyle = this.grainPattern; g.fillRect(-160, -160, W + 160, H + 160);
      g.restore();
    }
    // dips between segments + fade in/out of the whole episode
    const intoSeg = t - seg.start, leftSeg = seg.start + seg.dur - t;
    let black = 0;
    if (seg.type !== 'act' || seg.act === 1) black = Math.max(black, 1 - intoSeg / 0.35);
    if (t < 0.6) black = Math.max(black, 1 - t / 0.6);
    if (this.duration - t < 0.8) black = Math.max(black, 1 - (this.duration - t) / 0.8);
    if (leftSeg < 0.2 && seg.type !== 'act') black = Math.max(black, 1 - leftSeg / 0.2);
    if (black > 0) { g.fillStyle = `rgba(0,0,0,${Math.min(1, black) * 0.92})`; g.fillRect(0, 0, W, H); }
  }
}
