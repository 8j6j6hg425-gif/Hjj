// Per-category visual grammar, music palette and title-card style.
// Shared by the scene-art generator (server) and the animatic renderer (client,
// which receives it inside every episode manifest).

export const CATEGORIES = ['Horror', 'Sci-Fi', 'Space Adventure', 'Comedy', 'Mystery', 'Drama'];

export const STYLES = {
  'Horror': {
    key: 'horror', emoji: '🩸',
    font: 'Creepster', titleCase: 'upper', titleAnim: 'flicker',
    palette: { sky: ['#05070a', '#141a22', '#2a0d10'], accent: '#c1121f', glow: '#ffd27a', fog: '#9aa4ad', ink: '#020304' },
    grade: 'rgba(40,0,0,0.18)', grain: 0.10, letterbox: true,
    music: { bpm: 52, scale: [0, 1, 3, 6, 7, 8], root: 41, wave: 'sawtooth', pad: 'drone', perc: 'heartbeat' },
    endTag: 'Sleep tight.',
  },
  'Sci-Fi': {
    key: 'scifi', emoji: '🧬',
    font: 'Orbitron', titleCase: 'upper', titleAnim: 'scan',
    palette: { sky: ['#020617', '#0b1f3a', '#0e7490'], accent: '#22d3ee', glow: '#a5f3fc', fog: '#67e8f9', ink: '#01040c' },
    grade: 'rgba(0,40,60,0.15)', grain: 0.05, letterbox: true,
    music: { bpm: 104, scale: [0, 2, 3, 5, 7, 10], root: 45, wave: 'square', pad: 'arp', perc: 'tick' },
    endTag: 'Signal lost.',
  },
  'Space Adventure': {
    key: 'space', emoji: '🚀',
    font: 'Audiowide', titleCase: 'upper', titleAnim: 'warp',
    palette: { sky: ['#030014', '#1e0b3b', '#5b21b6'], accent: '#f59e0b', glow: '#fde68a', fog: '#c4b5fd', ink: '#02000a' },
    grade: 'rgba(30,0,60,0.12)', grain: 0.04, letterbox: true,
    music: { bpm: 92, scale: [0, 2, 4, 7, 9, 11], root: 48, wave: 'triangle', pad: 'brass', perc: 'boom' },
    endTag: 'To the stars.',
  },
  'Comedy': {
    key: 'comedy', emoji: '😂',
    font: 'Luckiest Guy', titleCase: 'upper', titleAnim: 'bounce',
    palette: { sky: ['#ff7a59', '#ffb347', '#ffe08a'], accent: '#ff2e63', glow: '#fff3b0', fog: '#ffffff', ink: '#3b1d0b' },
    grade: 'rgba(255,200,120,0.06)', grain: 0.02, letterbox: false,
    music: { bpm: 128, scale: [0, 2, 4, 5, 7, 9], root: 60, wave: 'square', pad: 'pluck', perc: 'bounce' },
    endTag: 'Same time next week?',
  },
  'Mystery': {
    key: 'mystery', emoji: '🔎',
    font: 'Cinzel', titleCase: 'upper', titleAnim: 'reveal',
    palette: { sky: ['#0b0f14', '#1c2530', '#3b2f1e'], accent: '#d4a017', glow: '#f5d58a', fog: '#b8c0c8', ink: '#05070a' },
    grade: 'rgba(60,40,10,0.14)', grain: 0.07, letterbox: true,
    music: { bpm: 76, scale: [0, 2, 3, 5, 7, 8, 11], root: 50, wave: 'triangle', pad: 'piano', perc: 'tick' },
    endTag: 'Nothing is what it seems.',
  },
  'Drama': {
    key: 'drama', emoji: '🎭',
    font: 'Playfair Display', titleCase: 'title', titleAnim: 'fade',
    palette: { sky: ['#140c10', '#3a1c2a', '#b45a3c'], accent: '#e8b04b', glow: '#ffe2b0', fog: '#e6d5c8', ink: '#0a0507' },
    grade: 'rgba(80,30,20,0.10)', grain: 0.05, letterbox: true,
    music: { bpm: 66, scale: [0, 2, 3, 5, 7, 8, 10], root: 52, wave: 'sine', pad: 'strings', perc: 'none' },
    endTag: 'Some stories stay with you.',
  },
};

export const styleFor = (genre) => STYLES[genre] || STYLES['Drama'];
