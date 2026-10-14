// The Director ("vibe directing"): the user gives cast + style + idea; the
// Director checks the idea, asks up to 3 quick optional questions (each can be
// skipped with "You decide" or jumped with "Generate now"), then expands it into
// a full series. Afterwards, plain-language notes edit the script in place.
// Engine seam: Claude when configured, else the offline template Director.
import { checkOriginality, checkPublicFigures } from './originality.js';
import { writeSeries, reviseSeries, draftNextEpisode, isThin, addCastCharacter } from './local.js';
import { claudeAvailable, claudeWriteSeries, claudeReviseSeries, claudeDraftNext } from './claude.js';
import { pack, fmt, styleName } from './lang/index.js';
import { TAGS } from './lang/tags.js';

export const engineInfo = () => claudeAvailable()
  ? { engine: 'claude', label: 'Claude Director', note: 'Scripts are written by Claude.' }
  : { engine: 'offline', label: 'Offline Director', note: 'No AI key is configured on this server, so the Director writes from built-in templates. Add ANTHROPIC_API_KEY to switch to Claude.' };

const now = () => new Date().toISOString();
const dm = (text, extra = {}) => ({ from: 'director', text, at: now(), ...extra });
const me = (text) => ({ from: 'user', text, at: now() });

const titleCase = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase());
function guard(text, lang) {
  const P = pack(lang);
  const ip = checkOriginality(text);
  if (!ip.ok) return dm(fmt(P.director.copyright, { term: titleCase(ip.term), alt: lang === 'en' ? ip.alternative : P.director.originalAlt }), { refusal: 'copyright' });
  const pf = checkPublicFigures(text);
  if (!pf.ok) return dm(fmt(P.director.publicFigure, { name: titleCase(pf.name) }), { refusal: 'public_figure' });
  return null;
}
export const guardText = (text, lang) => guard(text, lang);

const castNames = (cast) => cast.map((c) => c.name);
function joinNames(names, lang) {
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')}${pack(lang).render.and}${names[names.length - 1]}`;
}

function question(stage, project) {
  const P = pack(project.lang);
  const D = P.director, g = project.genre;
  const tail = [D.youDecide, D.generateNow];
  if (stage === 'qSetting') return dm(D.qSetting, { chips: [...P.settings[g], ...tail], stage });
  if (stage === 'qTwist') return dm(D.qTwist, { chips: tail, stage });
  if (stage === 'qPacing') return dm(D.qPacing, { chips: [...P.pacing[g], ...tail], stage });
  return null;
}

// Step 3 → 4: the idea arrives. Returns { ready } (ready = start writing now).
export function beginDirecting(project, cast) {
  const P = pack(project.lang);
  const iv = project.interview = { stage: 'idea', messages: [] };
  iv.messages.push(me(project.idea));
  const blocked = guard(project.idea, project.lang);
  if (blocked) { iv.messages.push(blocked); return { ready: false }; }
  if (isThin(project.idea, project.lang)) { iv.messages.push(dm(P.director.thin, { stage: 'idea' })); return { ready: false }; }
  const names = castNames(cast);
  iv.messages.push(dm(fmt(names.length ? P.director.hello : P.director.helloNoCast, { style: styleName(project.lang, project.genre), cast: joinNames(names, project.lang) })));
  iv.stage = 'qSetting';
  iv.messages.push(question('qSetting', project));
  return { ready: false };
}

export function answerDirector(project, raw) {
  const P = pack(project.lang);
  const D = P.director;
  const iv = project.interview;
  const text = String(raw || '').trim();
  if (!text) return { ready: false };
  iv.messages.push(me(text));
  const blocked = guard(text, project.lang);
  if (blocked) { iv.messages.push(blocked); return { ready: false }; }
  const a = project.answers ||= {};
  if (text === D.generateNow) { iv.stage = 'writing'; return { ready: true }; }
  const decide = text === D.youDecide;
  switch (iv.stage) {
    case 'idea':
      project.idea = `${project.idea} ${text}`.trim();
      if (isThin(project.idea, project.lang)) { iv.messages.push(dm(D.thin, { stage: 'idea' })); return { ready: false }; }
      iv.stage = 'qSetting';
      iv.messages.push(dm(fmt(D.helloNoCast, { style: styleName(project.lang, project.genre) })));
      break;
    case 'qSetting': {
      const i = P.settings[project.genre].indexOf(text);
      a.setting = decide ? '' : text;
      a.settingTags = i >= 0 ? TAGS[project.genre].settings[i] : '';
      iv.stage = 'qTwist';
      break;
    }
    case 'qTwist':
      a.twist = decide ? '' : text;
      iv.stage = 'qPacing';
      break;
    case 'qPacing':
      a.pacing = decide ? '' : text;
      iv.stage = 'writing';
      return { ready: true };
    default:
      return { ready: false };
  }
  iv.messages.push(question(iv.stage, project));
  return { ready: false };
}

export function answersFor(project, cast) {
  return {
    ...(project.answers || {}), lang: project.lang, genre: project.genre, idea: project.idea, episodes: project.episodes || 3,
    cast: cast.map((c) => ({ castId: c.id, name: c.name })),
  };
}

function screen(series, lang) {
  const text = JSON.stringify(series.episodes.map((e) => [e.title, e.coldOpen, e.acts, e.cliffhanger]));
  const ip = checkOriginality(text);
  if (!ip.ok) return { refusal: fmt(pack(lang).director.copyright, { term: titleCase(ip.term), alt: lang === 'en' ? ip.alternative : pack(lang).director.originalAlt }) };
  return { series };
}

export async function generateSeries(answers) {
  if (claudeAvailable()) {
    const out = await claudeWriteSeries(answers);
    return out.refusal ? out : screen(out, answers.lang);
  }
  return screen(writeSeries(answers), answers.lang);
}

export async function reviseExisting(series, answers, instruction, intent) {
  const lang = series.lang || answers.lang;
  const blocked = guard(instruction, lang);
  if (blocked) return { refusal: blocked.text };
  if (claudeAvailable()) {
    const out = await claudeReviseSeries(series, answers, instruction);
    if (out.refusal) return out;
    return { ...screen(out, lang), applied: [instruction], notes: [], answers };
  }
  const r = reviseSeries(series, answers, instruction, { intent });
  if (!r.applied.length) {
    const P = pack(lang);
    const name = series.characters.find((c) => !c.original)?.name || series.characters[0].name;
    return { notUnderstood: true, message: fmt(P.director.notUnderstood, { name, scene: series.setting.split(/\s+/).slice(-1)[0] }) };
  }
  return { ...screen(r.series, lang), applied: r.applied, notes: r.notes, answers: r.answers };
}

export async function draftContinuation(series, idea, proposerName) {
  const lang = series.lang || 'en';
  const blocked = guard(idea, lang);
  if (blocked) return { refusal: blocked.text };
  if (isThin(idea, lang) && String(idea).trim().split(/\s+/).length < 4) return { refusal: pack(lang).director.proposalThin };
  if (claudeAvailable()) {
    const ep = await claudeDraftNext(series, idea, proposerName);
    return ep.refusal ? { refusal: ep.refusal } : { episode: ep };
  }
  return { episode: draftNextEpisode(series, idea, proposerName, lang) };
}

export { addCastCharacter };
