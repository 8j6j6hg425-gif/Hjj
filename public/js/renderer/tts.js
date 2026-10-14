// Character voices via the device's built-in text-to-speech (Web Speech API).
// Note: browsers cannot record these system voices into an exported file, so
// MP4 exports carry music, stingers and burned-in captions instead.
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let voices = [];
function loadVoices() { voices = synth?.getVoices().filter((v) => /^en/i.test(v.lang)) || []; }
if (synth) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices); }

export const ttsAvailable = () => Boolean(synth && window.SpeechSynthesisUtterance);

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
    if (voices.length) u.voice = voices[(voice.index || 0) % voices.length];
    u.pitch = Math.max(0.1, Math.min(2, voice.pitch || 1));
    u.rate = Math.max(0.5, Math.min(1.6, (voice.rate || 1) * 1.06));
    u.volume = 1;
    synth.speak(u);
  } catch { /* speech unavailable */ }
}

export function hush() { try { synth?.cancel(); } catch { /* ignore */ } }
