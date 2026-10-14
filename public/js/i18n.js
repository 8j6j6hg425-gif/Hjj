// UI language. Strings are written in English at the call site — t('Pitch it') —
// and looked up in the active language's dictionary (public/js/i18n/<lang>.js).
// The Director, scripts, on-screen episode text, TTS voices and voice input all
// follow the same language.
export const LANGS = {
  en: { native: 'English', tts: 'en-US', sr: 'en-US' },
  es: { native: 'Español', tts: 'es-ES', sr: 'es-ES' },
  fr: { native: 'Français', tts: 'fr-FR', sr: 'fr-FR' },
  de: { native: 'Deutsch', tts: 'de-DE', sr: 'de-DE' },
  pt: { native: 'Português', tts: 'pt-BR', sr: 'pt-BR' },
  ja: { native: '日本語', tts: 'ja-JP', sr: 'ja-JP' },
  ko: { native: '한국어', tts: 'ko-KR', sr: 'ko-KR' },
  zh: { native: '普通话', tts: 'zh-CN', sr: 'zh-CN' },
  yue: { native: '廣東話', tts: 'zh-HK', sr: 'zh-HK' },
};
const SHORT = { en: 'EN', es: 'ES', fr: 'FR', de: 'DE', pt: 'PT', ja: '日本', ko: '한국', zh: '中文', yue: '粵' };

let lang = 'en';
let dict = {};

function stored() { try { return localStorage.getItem('pp_lang'); } catch { return null; } }
export function detectLang() {
  const s = stored();
  if (LANGS[s]) return s;
  const n = (navigator.language || 'en').toLowerCase();
  if (n.startsWith('zh-hk') || n.startsWith('yue')) return 'yue';
  const base = n.split('-')[0];
  return LANGS[base] ? base : 'en';
}

export async function setLang(l) {
  lang = LANGS[l] ? l : 'en';
  try { localStorage.setItem('pp_lang', lang); } catch { /* private mode */ }
  try { dict = lang === 'en' ? {} : (await import(`./i18n/${lang}.js`)).default; } catch { dict = {}; }
  document.documentElement.lang = LANGS[lang].tts;
}

export function t(s, vars) {
  const out = dict[s] ?? s;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : out;
}
export const getLang = () => lang;
export const shortLang = (l = lang) => SHORT[l];
export const srLang = (l = lang) => LANGS[l]?.sr || 'en-US';
