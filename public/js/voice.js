// Voice pitching: live speech-to-text into a text field, with a recording
// indicator, a stop control and real mic-permission guidance. Uses the Web
// Speech API (Safari on iPhone 14.5+, Chrome). If the browser can't transcribe,
// the user gets a working path instead (keyboard dictation), never a dead end.
import { h, icon } from './ui.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function guidance(code) {
  if (code === 'not-allowed' || code === 'permission') {
    return isIOS
      ? 'Microphone access is off for this site. In Safari tap “aA” › Website Settings › Microphone › Allow, then tap the mic again. (Home-screen app: Settings › Safari › Microphone.)'
      : 'Microphone access is blocked. Click the lock icon in the address bar › Microphone › Allow, then tap the mic again.';
  }
  if (code === 'service-not-allowed') {
    return isIOS
      ? 'Speech recognition needs Siri & Dictation. Turn on Settings › General › Keyboard › Enable Dictation, then try again — or tap the 🎤 on your keyboard to dictate.'
      : 'Speech recognition is disabled in this browser. You can still dictate with your keyboard\'s mic key.';
  }
  if (code === 'no-speech') return 'I didn\'t hear anything. Tap the mic and start talking — I\'ll write it down as you go.';
  if (code === 'audio-capture') return 'No microphone was found. Check that one is connected and not used by another app.';
  if (code === 'network') return 'Speech recognition needs a connection right now. Try again, or tap your keyboard\'s 🎤 to dictate.';
  if (code === 'unsupported') {
    return isIOS
      ? 'Live transcription isn\'t available in this browser. Tap the text box, then the 🎤 on your iPhone keyboard to dictate your pitch.'
      : 'Live transcription isn\'t available in this browser. Use your keyboard\'s dictation (Win+H on Windows, Fn Fn on Mac), or open the app in Safari or Chrome.';
  }
  return 'Voice input stopped unexpectedly. Tap the mic to try again.';
}

export const voiceSupported = () => Boolean(SR);

// Returns { button, status } elements bound to a textarea/input.
export function voiceInput(field, { big = false, onText } = {}) {
  let rec = null, active = false, base = '', startedAt = 0, timer = null;
  const status = h('div', { class: 'voice-status small muted', role: 'status' });
  const button = h('button', { type: 'button', class: big ? 'mic-big' : 'iconbtn', 'aria-label': 'Talk to pitch', 'aria-pressed': 'false' }, icon('mic'));

  const setUI = () => {
    button.classList.toggle('rec', active);
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? 'Stop recording' : 'Talk to pitch');
    button.replaceChildren(icon(active ? 'stop' : 'mic'));
    if (!big) button.style.color = active ? 'var(--red)' : '';
  };
  const tickStatus = () => {
    const s = Math.floor((Date.now() - startedAt) / 1000);
    status.replaceChildren(h('span', { class: 'rec-indicator' }, h('i'), `Listening… 0:${String(s).padStart(2, '0')}`), h('span', { class: 'faint' }, '  · tap ■ to stop'));
  };

  function stop() {
    active = false; clearInterval(timer); setUI();
    try { rec?.stop(); } catch { /* already stopped */ }
  }

  function start() {
    if (!SR) { status.textContent = guidance('unsupported'); field.focus(); return; }
    rec = new SR();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    base = field.value.trim();
    rec.onresult = (e) => {
      let finalText = '', interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      field.value = [base, (finalText + interim).trim()].filter(Boolean).join(' ');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      onText?.(field.value);
    };
    rec.onerror = (e) => { if (e.error === 'aborted') return; status.textContent = guidance(e.error); stop(); };
    rec.onend = () => {
      if (active) { clearInterval(timer); active = false; setUI(); status.textContent = field.value.trim() ? 'Got it. Edit anything, or tap the mic to add more.' : guidance('no-speech'); }
    };
    try {
      rec.start();
      active = true; startedAt = Date.now(); setUI(); tickStatus();
      timer = setInterval(tickStatus, 500);
    } catch {
      status.textContent = guidance('unknown');
    }
  }

  button.addEventListener('click', () => (active ? stop() : start()));
  if (!SR) status.textContent = big ? guidance('unsupported') : '';
  return { button, status, stop };
}
