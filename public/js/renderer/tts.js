// Character voices via the device's built-in text-to-speech (Web Speech API),
// in the episode's language (e.g. es-ES, ja-JP, zh-HK for Cantonese).
// Browsers cannot record these system voices into an exported file, so MP4
// exports carry music, stingers and burned-in captions instead.
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let all = [];
function loadVoices() { all = synth?.getVoices() || []; }
if (synth) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices); }

export const ttsAvailable = () => Boolean(synth && window.SpeechSynthesisUtterance);

function voicesFor(lang = 'en-US') {
  const l = lang.toLowerCase();
  const exact = all.filter((v) => v.lang.toLowerCase().replace('_', '-') === l);
  if (exact.length) return exact;
  if (l === 'zh-hk') { const yue = all.filter((v) => /yue|zh[-_]hk|cantonese/i.test(`${v.lang} ${v.name}`)); if (yue.length) return yue; }
  const base = l.split('-')[0];
  return all.filter((v) => v.lang.toLowerCase().startsWith(base));
}

// iOS only allows speech that starts inside a user gesture; call this from a tap.
export function unlockSpeech() {
  if (!ttsAvailable()) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch { /* ignore */ }
}

export function speak(line, voice = {}) {
  if (!ttsAvailable()) return;
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(line);
    const lang = voice.lang || 'en-US';
    u.lang = lang;
    const vs = voicesFor(lang);
    if (vs.length) u.voice = vs[(voice.index || 0) % vs.length];
    u.pitch = Math.max(0.1, Math.min(2, voice.pitch || 1));
    u.rate = Math.max(0.5, Math.min(1.6, (voice.rate || 1) * 1.06));
    u.volume = 1;
    synth.speak(u);
  } catch { /* speech unavailable */ }
}

export function hush() { try { synth?.cancel(); } catch { /* ignore */ } }
