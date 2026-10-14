// Voice input in the selected language. Three real paths, chosen per device:
//  1. Live speech-to-text (Web Speech API — Safari on iPhone 14.5+, Chrome).
//  2. Record a clip in-app (MediaRecorder) → server transcription, where the
//     browser can use the mic but has no live speech recognition.
//  3. Restricted in-app browsers (Instagram, TikTok, Facebook… block the mic):
//     keyboard dictation, upload a voice memo for server transcription, or open
//     in Safari/Chrome. Never a dead control.
import { api, auth } from './api.js';
import { h, icon, sheet, toast } from './ui.js';
import { t, srLang, getLang } from './i18n.js';
import { state } from './app.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const UA = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function inAppBrowser() {
  const tests = [['Instagram', /Instagram/i], ['Facebook', /FBAN|FBAV|FB_IAB|FBIOS/], ['TikTok', /musical_ly|TikTok|BytedanceWebview|Bytedance/i], ['Snapchat', /Snapchat/i], ['LINE', /\bLine\//], ['X', /Twitter/i], ['LinkedIn', /LinkedInApp/i]];
  const hit = tests.find(([, re]) => re.test(UA));
  return hit ? hit[0] : null;
}
const canRecord = () => Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

function micGuidance(code) {
  if (code === 'not-allowed' || code === 'permission') {
    return isIOS
      ? t('Microphone access is off for this site. In Safari tap “aA” › Website Settings › Microphone › Allow, then tap the mic again.')
      : t('Microphone access is blocked. Click the lock icon in the address bar › Microphone › Allow, then tap the mic again.');
  }
  if (code === 'service-not-allowed') return t('Speech recognition needs Siri & Dictation. Turn on Settings › General › Keyboard › Enable Dictation — or tap the 🎤 on your keyboard.');
  if (code === 'no-speech') return t('I didn’t hear anything. Tap the mic and start talking.');
  if (code === 'audio-capture') return t('No microphone was found. Check that one is connected and not used by another app.');
  if (code === 'network') return t('Speech recognition needs a connection. Try again, or tap your keyboard’s 🎤 to dictate.');
  return t('Voice input stopped unexpectedly. Tap the mic to try again.');
}

async function uploadAudio(blob) {
  const r = await fetch(`/api/transcribe?lang=${getLang()}`, { method: 'POST', headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || t('Transcription failed.'));
  return j.text;
}

export function voiceInput(field, { big = false, onText } = {}) {
  let rec = null, mediaRec = null, active = false, base = '', startedAt = 0, timer = null;
  const status = h('div', { class: 'voice-status small muted', role: 'status' });
  const button = h('button', { type: 'button', class: big ? 'mic-big' : 'iconbtn', 'aria-label': t('Talk'), 'aria-pressed': 'false' }, icon('mic'));
  const webview = inAppBrowser();
  const mode = webview ? 'webview' : SR ? 'live' : canRecord() ? 'record' : 'none';
  const sttOk = state.config?.transcribe?.available !== false;

  const insert = (text) => {
    if (!text) return;
    field.value = [field.value.trim(), text.trim()].filter(Boolean).join(' ');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    onText?.(field.value);
  };
  const setUI = () => {
    button.classList.toggle('rec', active);
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? t('Stop recording') : t('Talk'));
    button.replaceChildren(icon(active ? 'stop' : 'mic'));
    if (!big) button.style.color = active ? 'var(--red)' : '';
  };
  const tick = () => {
    const s = Math.floor((Date.now() - startedAt) / 1000);
    status.replaceChildren(h('span', { class: 'rec-indicator' }, h('i'), `${t('Listening…')} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`), h('span', { class: 'faint' }, `  · ${t('tap ■ to stop')}`));
  };
  const startTimer = () => { active = true; startedAt = Date.now(); setUI(); tick(); timer = setInterval(tick, 500); };

  function stop() {
    clearInterval(timer);
    const was = active;
    active = false; setUI();
    try { rec?.stop(); } catch { /* stopped */ }
    if (mediaRec && mediaRec.state !== 'inactive') mediaRec.stop();
    return was;
  }

  function startLive() {
    rec = new SR();
    rec.lang = srLang();
    rec.interimResults = true;
    rec.continuous = true;
    base = field.value.trim();
    rec.onresult = (e) => {
      let txt = '';
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
      field.value = [base, txt.trim()].filter(Boolean).join(' ');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      onText?.(field.value);
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted') return;
      clearInterval(timer); active = false; setUI();
      status.textContent = micGuidance(e.error);
      // Live recognition refused (e.g. Siri off) → fall back to recording a clip.
      if ((e.error === 'service-not-allowed' || e.error === 'network') && canRecord() && sttOk) status.append(' ', h('button', { class: 'btn small', type: 'button', onclick: startRecord }, t('Record a clip instead')));
    };
    rec.onend = () => { if (active) { clearInterval(timer); active = false; setUI(); status.textContent = field.value.trim() ? t('Got it. Edit anything, or tap the mic to add more.') : micGuidance('no-speech'); } };
    try { rec.start(); startTimer(); } catch { status.textContent = micGuidance('unknown'); }
  }

  async function startRecord() {
    if (!sttOk) { status.textContent = t('Voice notes need server transcription, which isn’t set up here. Tap the text box and use your keyboard’s 🎤 dictation.'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { status.textContent = micGuidance(e.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture'); return; }
    const chunks = [];
    mediaRec = new MediaRecorder(stream);
    mediaRec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mediaRec.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      status.textContent = t('Transcribing…');
      try { insert(await uploadAudio(new Blob(chunks, { type: mediaRec.mimeType || 'audio/webm' }))); status.textContent = t('Got it. Edit anything, or tap the mic to add more.'); }
      catch (err) { status.textContent = `${err.message} ${t('You can also type, or use your keyboard’s 🎤 dictation.')}`; }
    };
    mediaRec.start();
    startTimer();
  }

  function pickAudioFile() {
    const input = h('input', { type: 'file', accept: 'audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      input.remove();
      if (!f) return;
      status.textContent = t('Transcribing…');
      try { insert(await uploadAudio(f)); status.textContent = t('Got it. Edit anything, or tap the mic to add more.'); }
      catch (err) { status.textContent = `${err.message} ${t('You can also type, or use your keyboard’s 🎤 dictation.')}`; }
    });
    document.body.append(input);
    input.click();
  }

  function webviewSheet() {
    const s = sheet(t('Voice input'), h('div', { class: 'stack' },
      h('div', { class: 'webview-note' }, h('b', null, t('You’re in {app}’s in-app browser. ', { app: webview })), t('It blocks the microphone for websites, so here are ways that work:')),
      h('button', { class: 'btn block', onclick: () => { s.close(); field.focus(); toast(t('Now tap the 🎤 on your keyboard to dictate')); } }, icon('mic'), t('Use keyboard dictation')),
      h('button', { class: 'btn block', disabled: !sttOk, onclick: () => { s.close(); pickAudioFile(); } }, icon('download'), t('Upload a voice memo')),
      !sttOk ? h('p', { class: 'small faint', style: { margin: 0 } }, t('Voice-memo upload needs server transcription, which isn’t set up on this server.')) : null,
      h('div', { class: 'notice small' }, h('b', null, t('Or open in your browser: ')), isIOS ? t('tap ••• (top right) › “Open in external browser” / “Open in Safari”. The mic works there.') : t('tap ⋮ (top right) › “Open in browser”. The mic works there.'))));
  }

  button.addEventListener('click', () => {
    if (active) { stop(); return; }
    if (mode === 'live') startLive();
    else if (mode === 'record') startRecord();
    else if (mode === 'webview') webviewSheet();
    else { status.textContent = t('Live transcription isn’t available in this browser. Tap the text box and use your keyboard’s 🎤 dictation.'); field.focus(); }
  });
  if (mode === 'webview' && big) status.replaceChildren(h('span', null, t('{app} blocks the mic here — tap the mic for options that work.', { app: webview })));
  const extra = mode !== 'webview' && sttOk ? h('button', { type: 'button', class: 'btn small ghost', onclick: pickAudioFile }, t('Upload a voice memo')) : null;
  return { button, status, stop, extra, mode };
}
