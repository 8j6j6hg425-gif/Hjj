// Procedural score + stingers per category, scheduled on the WebAudio clock.
// The audio clock is also the renderer's master clock, so picture and sound stay in sync.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s % 10000) / 10000; };
}

let sharedCtx = null;
export function audioContext() {
  if (!sharedCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    sharedCtx = AC ? new AC() : null;
  }
  return sharedCtx;
}

export class Score {
  constructor(ctx, music, segments, { record = false, monitor = true } = {}) {
    this.ctx = ctx;
    this.music = music;
    this.segments = segments;
    this.rand = seeded(music.seed || 7);
    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    this.comp = ctx.createDynamicsCompressor();
    this.master.connect(this.comp);
    if (monitor) this.comp.connect(ctx.destination);
    if (record) { this.streamDest = ctx.createMediaStreamDestination(); this.comp.connect(this.streamDest); }
    this.noise = this.makeNoise();
    this.beat = 60 / music.bpm;
    this.prog = this.makeProgression();
    this.scheduledUntil = 0;
    this.t0 = 0;
    this.timer = null;
    this.firedCues = new Set();
    this.voices = [];
  }

  makeNoise() {
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  makeProgression() {
    const sc = this.music.scale;
    const degs = [0, Math.min(3, sc.length - 1), Math.min(4, sc.length - 1), Math.min(5, sc.length - 1)];
    return Array.from({ length: 8 }, () => degs[Math.floor(this.rand() * degs.length)]);
  }

  note(deg, oct = 0) {
    const sc = this.music.scale;
    const o = Math.floor(deg / sc.length);
    return this.music.root + sc[((deg % sc.length) + sc.length) % sc.length] + 12 * (o + oct);
  }

  tone(time, midi, dur, { type = 'sine', gain = 0.12, attack = 0.01, release = 0.2, detune = 0, filter } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.value = mtof(midi); o.detune.value = detune;
    let node = o;
    if (filter) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; o.connect(f); node = f; }
    node.connect(g); g.connect(this.master);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + attack);
    g.gain.setValueAtTime(gain, Math.max(time + attack, time + dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.start(time); o.stop(time + dur + 0.05);
    this.voices.push(o);
  }

  hit(time, { freq = 60, gain = 0.6, dur = 0.5, noise = 0.15, filter = 2000 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.setValueAtTime(freq * 2.2, time); o.frequency.exponentialRampToValueAtTime(freq, time + 0.12);
    g.gain.setValueAtTime(gain, time); g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g); g.connect(this.master); o.start(time); o.stop(time + dur + 0.05);
    if (noise) {
      const n = ctx.createBufferSource(); n.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter;
      const ng = ctx.createGain(); ng.gain.setValueAtTime(noise, time); ng.gain.exponentialRampToValueAtTime(0.0001, time + Math.min(dur, 0.6));
      n.connect(f); f.connect(ng); ng.connect(this.master); n.start(time); n.stop(time + 0.8);
    }
  }

  swell(time, dur, gain = 0.25) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(300, time); f.frequency.exponentialRampToValueAtTime(5000, time + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(gain, time + dur * 0.95); g.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.05);
    n.connect(f); f.connect(g); g.connect(this.master); n.start(time); n.stop(time + dur + 0.1);
  }

  stinger(time, type) {
    const k = this.music.pad;
    if (type === 'title') {
      this.hit(time, { freq: 45, gain: 0.8, dur: 1.6, noise: 0.3 });
      const chord = [0, 2, 4].map((d) => this.note(d, -1));
      chord.forEach((m) => this.tone(time, m, 3.5, { type: k === 'drone' ? 'sawtooth' : 'triangle', gain: 0.07, attack: 0.02, release: 2.5, filter: 1800 }));
      if (k === 'drone') this.tone(time, this.note(1, 0), 3, { type: 'sawtooth', gain: 0.05, release: 2, filter: 1200 });
    } else if (type === 'cliffhanger') {
      this.swell(time - 1.2, 1.2, 0.3);
      this.hit(time, { freq: 38, gain: 0.95, dur: 2.2, noise: 0.45, filter: 3000 });
      [0, 1, 4].map((d) => this.note(d, 0)).forEach((m) => this.tone(time, m, 3, { type: 'sawtooth', gain: 0.05, release: 2.6, filter: 2200 }));
    } else if (type === 'endCard') {
      [0, 2, 4, 7].map((d) => this.note(d, 0)).forEach((m, i) => this.tone(time + i * 0.12, m, 4, { type: 'triangle', gain: 0.06, release: 3 }));
    } else if (type === 'recap' || type === 'credits') {
      this.hit(time, { freq: 70, gain: 0.35, dur: 0.6, noise: 0.08 });
    }
  }

  // Intensity curve across the episode: builds through act 2, peaks at the cliffhanger.
  intensity(t) {
    const seg = this.segments.find((s) => t >= s.start && t < s.start + s.dur) || this.segments[0];
    return ({ recap: 0.4, coldOpen: 0.55, title: 0.3, credits: 0.5, act: seg.act === 1 ? 0.5 : seg.act === 2 ? 0.8 : 0.95, cliffhanger: 0.2, endCard: 0.35 })[seg.type] ?? 0.5;
  }

  scheduleBeat(b, time) {
    const m = this.music;
    const t = b * this.beat;
    const inten = this.intensity(t);
    const bar = Math.floor(b / 4), beatInBar = b % 4;
    const chordDeg = this.prog[bar % this.prog.length];
    // Pad / bed
    if (beatInBar === 0) {
      const len = this.beat * 4;
      if (m.pad === 'drone') { this.tone(time, this.note(chordDeg, -2), len + 0.4, { type: 'sawtooth', gain: 0.05 * inten + 0.02, attack: 1, release: 1, filter: 500 + 900 * inten, detune: -6 }); this.tone(time, this.note(chordDeg + 1, -1), len, { type: 'sine', gain: 0.03 * inten, attack: 1.2, release: 1 }); }
      else if (m.pad === 'strings' || m.pad === 'brass') [0, 2, 4].forEach((d) => this.tone(time, this.note(chordDeg + d, m.pad === 'brass' ? -1 : 0), len + 0.3, { type: m.pad === 'brass' ? 'sawtooth' : 'triangle', gain: 0.035 + 0.02 * inten, attack: 0.6, release: 0.9, filter: m.pad === 'brass' ? 1400 : 2600 }));
      else this.tone(time, this.note(chordDeg, -2), len, { type: 'triangle', gain: 0.07, attack: 0.05, release: 0.6, filter: 900 });
    }
    // Melodic layer
    const r = this.rand();
    if (m.pad === 'arp') {
      [0, 0.5].forEach((off, i) => this.tone(time + off * this.beat, this.note(chordDeg + [0, 2, 4, 7][(b * 2 + i) % 4], 1), this.beat * 0.45, { type: 'square', gain: 0.03 + 0.02 * inten, release: 0.1, filter: 2400 }));
    } else if (m.pad === 'pluck') {
      if (r < 0.75) this.tone(time, this.note(chordDeg + [0, 2, 4, 5][b % 4], 1), this.beat * 0.4, { type: 'square', gain: 0.045, release: 0.15, filter: 3000 });
    } else if (m.pad === 'piano') {
      if (beatInBar % 2 === 0 || r < 0.3) this.tone(time, this.note(chordDeg + [0, 4, 2, 6][b % 4], 1), this.beat * 1.6, { type: 'triangle', gain: 0.06, attack: 0.005, release: 1.2 });
    } else if (m.pad === 'drone' && r < 0.12 * inten) {
      this.tone(time, this.note(chordDeg + 1, 1), this.beat * 2, { type: 'sine', gain: 0.03, attack: 0.4, release: 1, detune: 30 });
    } else if (m.pad === 'strings' && beatInBar === 2 && r < 0.6) {
      this.tone(time, this.note(chordDeg + 4, 1), this.beat * 2, { type: 'sine', gain: 0.04, attack: 0.2, release: 1.4 });
    } else if (m.pad === 'brass' && beatInBar === 0 && r < 0.5) {
      this.tone(time, this.note(chordDeg + 4, 1), this.beat * 1.5, { type: 'triangle', gain: 0.05, attack: 0.05, release: 0.8 });
    }
    // Percussion
    if (inten < 0.25) return;
    if (m.perc === 'heartbeat' && beatInBar % 2 === 0) { this.hit(time, { freq: 48, gain: 0.35 * inten, dur: 0.25, noise: 0 }); this.hit(time + 0.22, { freq: 44, gain: 0.25 * inten, dur: 0.22, noise: 0 }); }
    else if (m.perc === 'tick') this.hit(time, { freq: 2400, gain: 0.02, dur: 0.04, noise: 0.03 + 0.03 * inten, filter: 8000 });
    else if (m.perc === 'boom' && beatInBar === 0) this.hit(time, { freq: 50, gain: 0.5 * inten, dur: 0.7, noise: 0.05 });
    else if (m.perc === 'bounce') { if (beatInBar % 2 === 0) this.hit(time, { freq: 60, gain: 0.45, dur: 0.25, noise: 0 }); else this.hit(time, { freq: 220, gain: 0.08, dur: 0.12, noise: 0.18, filter: 5000 }); }
  }

  pump() {
    const now = this.ctx.currentTime;
    const horizon = now + 0.5;
    while (this.scheduledUntil < horizon) {
      const t = this.scheduledUntil - this.t0;
      const b = Math.round(t / this.beat);
      if (t >= 0 && t < 90) this.scheduleBeat(b, this.scheduledUntil);
      this.scheduledUntil += this.beat;
    }
    for (const s of this.segments) {
      const at = this.t0 + s.start;
      if (!this.firedCues.has(s.start) && at < horizon && at >= now - 0.05) {
        this.firedCues.add(s.start);
        this.stinger(Math.max(at, now), s.type);
      }
    }
  }

  start(offset = 0) {
    const now = this.ctx.currentTime;
    this.t0 = now - offset;
    this.scheduledUntil = this.t0 + Math.ceil(offset / this.beat) * this.beat;
    for (const s of this.segments) if (s.start < offset) this.firedCues.add(s.start);
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(0.0001, now);
    this.master.gain.exponentialRampToValueAtTime(0.9, now + 0.3);
    this.master.gain.setValueAtTime(0.9, this.t0 + 88.5);
    this.master.gain.exponentialRampToValueAtTime(0.0001, this.t0 + 90);
    this.pump();
    this.timer = setInterval(() => this.pump(), 100);
  }

  time() { return this.ctx.currentTime - this.t0; }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    const now = this.ctx.currentTime;
    try { this.master.gain.cancelScheduledValues(now); this.master.gain.setValueAtTime(0.0001, now); } catch { /* closed */ }
    for (const v of this.voices) { try { v.stop(); } catch { /* already stopped */ } }
    this.voices = [];
    setTimeout(() => { try { this.master.disconnect(); this.comp.disconnect(); } catch { /* gone */ } }, 100);
  }
}
