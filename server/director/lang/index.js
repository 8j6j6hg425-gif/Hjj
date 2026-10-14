// Launch languages. Director conversation, scripts, on-screen episode text,
// TTS voices and voice-input transcription all follow the selected language.
import en from './en.js';
import es from './es.js';
import fr from './fr.js';
import de from './de.js';
import pt from './pt.js';
import ja from './ja.js';
import ko from './ko.js';
import zh from './zh.js';
import yue from './yue.js';

export const LANGS = {
  en: { name: 'English', native: 'English', tts: 'en-US', sr: 'en-US', whisper: 'english', cjk: false },
  es: { name: 'Spanish', native: 'Español', tts: 'es-ES', sr: 'es-ES', whisper: 'spanish', cjk: false },
  fr: { name: 'French', native: 'Français', tts: 'fr-FR', sr: 'fr-FR', whisper: 'french', cjk: false },
  de: { name: 'German', native: 'Deutsch', tts: 'de-DE', sr: 'de-DE', whisper: 'german', cjk: false },
  pt: { name: 'Portuguese', native: 'Português', tts: 'pt-BR', sr: 'pt-BR', whisper: 'portuguese', cjk: false },
  ja: { name: 'Japanese', native: '日本語', tts: 'ja-JP', sr: 'ja-JP', whisper: 'japanese', cjk: true },
  ko: { name: 'Korean', native: '한국어', tts: 'ko-KR', sr: 'ko-KR', whisper: 'korean', cjk: true },
  zh: { name: 'Mandarin', native: '普通话', tts: 'zh-CN', sr: 'zh-CN', whisper: 'chinese', cjk: true },
  yue: { name: 'Cantonese', native: '廣東話', tts: 'zh-HK', sr: 'zh-HK', whisper: 'chinese', cjk: true },
};
export const LANG_CODES = Object.keys(LANGS);
export const normLang = (l) => (LANGS[l] ? l : 'en');

const PACKS = { en, es, fr, de, pt, ja, ko, zh, yue };

function merge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null || over instanceof RegExp) return over ?? base;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = merge(base[k], over[k]);
  return out;
}
const cache = {};
// Missing keys fall back to English so a partial pack never breaks the app.
export function pack(lang) {
  const l = normLang(lang);
  return (cache[l] ||= l === 'en' ? en : merge(en, PACKS[l]));
}
export const rawPack = (lang) => PACKS[normLang(lang)];

export function fmt(str, vars = {}) {
  return String(str ?? '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}
export const styleName = (lang, genre) => pack(lang).styles?.[genre] || genre;
