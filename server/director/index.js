// The Director: a DM-style interview (7 guided questions), then a series bible
// and per-episode scripts. Engine seam: Claude when configured, else offline.
import { CATEGORIES } from '../pipeline/styles.js';
import { checkOriginality, checkPublicFigures, originalityRefusal, publicFigureRefusal } from './originality.js';
import { writeSeries, reviseSeries, draftNextEpisode, makeLogline, defaultSetting, defaultTwist } from './local.js';
import { claudeAvailable, claudeWriteSeries, claudeReviseSeries, claudeDraftNext } from './claude.js';

export const engineInfo = () => claudeAvailable()
  ? { engine: 'claude', label: 'Claude Director', note: 'Scripts are written by Claude.' }
  : { engine: 'offline', label: 'Offline Director', note: 'No AI key is configured on this server, so the Director writes from built-in templates. Add ANTHROPIC_API_KEY to switch to Claude.' };

const STEPS = ['genre', 'logline', 'characters', 'setting', 'twist', 'tone', 'episodes'];

const SETTING_CHIPS = {
  Horror: ['An abandoned lighthouse', 'A cabin in the woods', 'Our dorm after midnight', 'Surprise me'],
  'Sci-Fi': ['A sealed research lab', 'A neon city in 2099', 'Inside a simulation', 'Surprise me'],
  'Space Adventure': ['A lost moon base', 'A battered cargo ship', 'The edge of the galaxy', 'Surprise me'],
  Comedy: ['The world\'s worst summer job', 'A wedding gone wrong', 'Our group chat, IRL', 'Surprise me'],
  Mystery: ['A creaky old mansion', 'A snowed-in ski lodge', 'Our high school reunion', 'Surprise me'],
  Drama: ['A lake house at the end of summer', 'Our hometown', 'The last night before college', 'Surprise me'],
};
const TONE_CHIPS = {
  Horror: ['Genuinely terrifying', 'Slow-burn creepy', 'Campy & fun'],
  'Sci-Fi': ['Mind-bending', 'Tense thriller', 'Fun & weird'],
  'Space Adventure': ['Epic & heroic', 'Scrappy & funny', 'Lonely & eerie'],
  Comedy: ['Absolute chaos', 'Dry & awkward', 'Wholesome'],
  Mystery: ['Cozy whodunit', 'Dark & twisty', 'Paranoid'],
  Drama: ['Heartfelt', 'Messy & real', 'Bittersweet'],
};

function guessGenre(text) {
  const t = text.toLowerCase();
  const rules = [
    ['Space Adventure', /space|planet|galax|spaceship|starship|astronaut|moon|alien fleet|orbit/],
    ['Sci-Fi', /robot|\bai\b|clone|future|simulation|lab|hack|cyber|time travel|portal|experiment/],
    ['Horror', /horror|ghost|haunt|demon|zombie|scary|creepy|killer|monster|curse|trapped|lighthouse|blood/],
    ['Mystery', /mystery|murder|detective|whodunit|clue|missing|disappear|secret/],
    ['Comedy', /comedy|funny|prank|chaos|disaster|wedding|roommate|heist gone|awkward/],
    ['Drama', /drama|breakup|love|family|friendship|goodbye|college|reunion/],
  ];
  return (rules.find(([, re]) => re.test(t)) || [null])[0];
}

// "Maya – the skeptic, Jordan as the keeper, me (final girl) and Theo"
export function parseCharacters(text, creatorName) {
  return String(text)
    .split(/\n|,|;|\band\b|&/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      let m = part.match(/^([\p{L}'’.-]+(?:\s[\p{L}'’.-]+)?)\s*(?:[-–—:]|\bas\b|\bis\b|\bplays\b)\s*(.+)$/iu)
        || part.match(/^([\p{L}'’.-]+(?:\s[\p{L}'’.-]+)?)\s*\((.+)\)$/u);
      let name = m ? m[1] : part.split(/\s+/).slice(0, 2).join(' ');
      let role = m ? m[2].replace(/[.)]+$/, '') : '';
      if (/^(me|myself|i)$/i.test(name)) name = creatorName || 'Me';
      name = name.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
      if (role && !/^(the|a|an)\s/i.test(role)) role = `the ${role}`;
      return { name: name.slice(0, 24), role: role.slice(0, 80) };
    })
    .filter((c) => c.name.length >= 2)
    .slice(0, 5);
}

const dm = (text, extra = {}) => ({ from: 'director', text, at: new Date().toISOString(), ...extra });
const me = (text) => ({ from: 'user', text, at: new Date().toISOString() });

function question(step, a) {
  switch (step) {
    case 'genre': {
      const g = guessGenre(a.pitch);
      return dm(g ? `Love it. This feels like ${g} to me — right? Pick the category so I can set the look and the score.` : 'Love it. Which category is this?', { chips: CATEGORIES, step });
    }
    case 'logline':
      return dm(`Here's my logline:\n“${a.logline}”\nKeep it, or rewrite it in your own words.`, { chips: ['Keep it'], step });
    case 'characters':
      return dm('Who\'s in it? List your friends and who they play — like "Maya – the skeptic, Jordan – the keeper\'s grandson, me – the one who stays". You\'ll invite each of them by text before anyone\'s face appears.', { step });
    case 'setting':
      return dm('Where does it happen?', { chips: SETTING_CHIPS[a.genre] || ['Surprise me'], step });
    case 'twist':
      return dm('What\'s the twist nobody sees coming? (Or let me surprise you.)', { chips: ['Surprise me'], step });
    case 'tone':
      return dm('What\'s the vibe?', { chips: TONE_CHIPS[a.genre] || ['Balanced'], step });
    case 'episodes':
      return dm('Last one: how many 90-second episodes?', { chips: ['1', '2', '3', '4', '5', '6'], step });
    default:
      return null;
  }
}

export function startInterview(pitch, creatorName) {
  const interview = { step: 'pitch', answers: { pitch: '' }, messages: [], creatorName };
  return { interview, ...handleAnswer(interview, pitch) };
}

// Pure-ish interview step. Returns { interview, ready } where ready means the
// answers are complete and scripts should be generated.
export function handleAnswer(interview, raw) {
  const text = String(raw || '').trim();
  const iv = interview;
  const a = iv.answers;
  if (text) iv.messages.push(me(text));
  if (!text) return { ready: false };

  const ip = checkOriginality(text);
  if (!ip.ok) { iv.messages.push(dm(originalityRefusal(ip), { refusal: 'copyright' })); return { ready: false }; }
  const pf = checkPublicFigures(text);
  if (!pf.ok) { iv.messages.push(dm(publicFigureRefusal(pf), { refusal: 'public_figure' })); return { ready: false }; }

  const surprise = /^surprise me|^you (pick|choose)|^idk|^dunno/i.test(text);
  switch (iv.step) {
    case 'pitch': {
      a.pitch = a.pitch ? `${a.pitch} ${text}` : text;
      const words = a.pitch.split(/\s+/).filter(Boolean).length;
      if (words < 6) {
        iv.messages.push(dm('Ooh, I\'m intrigued — but give me a little more. Who\'s in it, where are they, and what goes wrong?'));
        return { ready: false };
      }
      iv.step = 'genre';
      break;
    }
    case 'genre': {
      const g = CATEGORIES.find((c) => c.toLowerCase() === text.toLowerCase())
        || (/^(yes|yeah|yep|right|correct|y)\b/i.test(text) ? guessGenre(a.pitch) : null)
        || guessGenre(text);
      if (!g) { iv.messages.push(dm('Pick one of these so I can match the visuals and music:', { chips: CATEGORIES, step: 'genre' })); return { ready: false }; }
      a.genre = g;
      a.logline = makeLogline(a.pitch, g);
      iv.step = 'logline';
      break;
    }
    case 'logline':
      if (!/^(keep|keep it|yes|yep|good|perfect|love it|ok|okay)\b/i.test(text)) a.logline = text;
      iv.step = 'characters';
      break;
    case 'characters': {
      const chars = /^(no one|nobody|none|skip|just characters|invent)/i.test(text) ? [] : parseCharacters(text, iv.creatorName);
      if (!chars.length && !/^(no one|nobody|none|skip|just characters|invent)/i.test(text)) {
        iv.messages.push(dm('I couldn\'t catch the names. Try "Name – role, Name – role". Or say "skip" and I\'ll invent original characters.'));
        return { ready: false };
      }
      a.characters = chars;
      iv.step = 'setting';
      break;
    }
    case 'setting':
      a.setting = surprise ? defaultSetting(a.genre) : text;
      iv.step = 'twist';
      break;
    case 'twist':
      a.twist = surprise ? defaultTwist(a.genre) : text;
      iv.step = 'tone';
      break;
    case 'tone':
      a.tone = text;
      iv.step = 'episodes';
      break;
    case 'episodes': {
      const n = parseInt(text, 10) || ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 })[text.toLowerCase()];
      if (!n || n < 1 || n > 6) { iv.messages.push(dm('Pick 1 to 6 episodes.', { chips: ['1', '2', '3', '4', '5', '6'], step: 'episodes' })); return { ready: false }; }
      a.episodes = n;
      iv.step = 'writing';
      iv.messages.push(dm(`That's everything I need. Writing your series bible and ${n} script${n > 1 ? 's' : ''} now…`, { step: 'writing' }));
      return { ready: true };
    }
    default:
      return { ready: false };
  }
  iv.messages.push(question(iv.step, a));
  return { ready: false };
}

function scriptText(series) {
  return JSON.stringify(series.episodes.map((e) => [e.title, e.coldOpen, e.acts, e.cliffhanger]));
}

function toneKnob(tone) {
  const t = String(tone || '').toLowerCase();
  if (/terrif|scary|creep/.test(t)) return 'scarier';
  if (/chaos|fun|campy|funny|weird|wholesome|scrappy/.test(t)) return 'funnier';
  if (/dark|twisty|paranoid|eerie|bleak/.test(t)) return 'darker';
  if (/heart|bittersweet|romant/.test(t)) return 'romantic';
  if (/epic|thriller|tense|heroic/.test(t)) return 'action';
  return null;
}

// Post-generation originality pass on scripts too.
function screen(series) {
  const ip = checkOriginality(scriptText(series));
  if (!ip.ok) return { refusal: originalityRefusal(ip) };
  return { series };
}

export async function generateSeries(answers) {
  if (claudeAvailable()) {
    const out = await claudeWriteSeries(answers);
    if (out.refusal) return out;
    return screen(out);
  }
  return screen(writeSeries(answers, { tone: toneKnob(answers.tone) }));
}

export async function reviseExisting(series, answers, instruction) {
  const ip = checkOriginality(instruction);
  if (!ip.ok) return { refusal: originalityRefusal(ip) };
  const pf = checkPublicFigures(instruction);
  if (!pf.ok) return { refusal: publicFigureRefusal(pf) };
  if (claudeAvailable()) {
    const out = await claudeReviseSeries(series, answers, instruction);
    if (out.refusal) return out;
    return { ...screen(out), applied: ['revised it with Claude'], answers };
  }
  const r = reviseSeries(answers, series.knobs || {}, instruction);
  if (!r.applied.length) {
    return {
      notUnderstood: true,
      message: 'The offline Director didn\'t catch a change it knows how to make. Try: "make it scarier", "funnier", "darker", "more action", "set it in a ski lodge", "rename Maya to Mia", "make it 4 episodes", "the twist is …", "call it …", or "new take".',
    };
  }
  return { ...screen(writeSeries(r.answers, r.knobs)), applied: r.applied, answers: r.answers };
}

export async function draftContinuation(series, idea, proposerName) {
  const ip = checkOriginality(idea);
  if (!ip.ok) return { refusal: originalityRefusal(ip) };
  const pf = checkPublicFigures(idea);
  if (!pf.ok) return { refusal: publicFigureRefusal(pf) };
  if (String(idea).trim().split(/\s+/).length < 4) return { refusal: 'Give the Director a bit more to work with — what happens next, and to who?' };
  if (claudeAvailable()) {
    const ep = await claudeDraftNext(series, idea, proposerName);
    return ep.refusal ? { refusal: ep.refusal } : { episode: ep };
  }
  return { episode: draftNextEpisode(series, idea, proposerName) };
}
