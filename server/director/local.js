// Offline Director: a deterministic, template-driven screenwriter in 9 languages.
// Runs when no Claude API key is configured, so the full loop still works; the UI
// says it is template-based. Revisions edit the existing script in place
// ("vibe directing") instead of rebuilding it — only "new take" rewrites.
import { pack, fmt, LANGS } from './lang/index.js';
import { TAGS } from './lang/tags.js';

const CAMERAS = ['push-in', 'pan-left', 'pan-right', 'pull-out', 'tilt-up', 'drift'];
export const GENRES = ['Horror', 'Sci-Fi', 'Space Adventure', 'Comedy', 'Mystery', 'Drama'];

function rngFrom(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isCjk = (lang) => LANGS[lang]?.cjk;

export function isThin(text, lang) {
  const t = String(text || '').trim();
  if (isCjk(lang)) return t.replace(/\s+/g, '').length < 10;
  return t.split(/\s+/).filter(Boolean).length < 6;
}

function cleanSetting(s) {
  return String(s || '').trim().replace(/[.!。！]+$/, '').replace(/^(in|at|on|inside)\s+/i, '')
    .replace(/^(An?|The|Our|My)\b/, (w) => w.toLowerCase());
}

function fill(tpl, ctx) {
  return fmt(tpl, { A: ctx.a.name, B: ctx.b.name, C: ctx.c.name, S: ctx.setting, T: ctx.twist, n: ctx.n });
}

function parseLine(raw, ctx) {
  const m = fill(raw, ctx).match(/^([^:：]{1,40})[:：]\s*(.*)$/);
  return m ? { character: m[1].trim(), line: m[2].trim() } : null;
}

function makeShot(entry, tags, ctx, rng) {
  const [visual, ...lines] = entry;
  return { visual: capFirst(fill(visual, ctx)), tags: tags || '', camera: pick(rng, CAMERAS), dialogue: lines.map((l) => parseLine(l, ctx)).filter(Boolean).slice(0, 2) };
}

export function makeLogline(idea, genre, lang) {
  let p = String(idea || '').trim().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '');
  if (lang === 'en') p = p.replace(/^(a|an|the)?\s*(horror|sci-fi|scifi|space|comedy|mystery|drama)?\s*(movie|film|show|series|story)\s+(where|about|in which)\s+/i, '');
  return `${capFirst(p)}${pack(lang).loglineHooks[genre] || ''}`;
}

// Cast people become the characters. Fewer than 3 → the Director adds an original.
export function castToCharacters(cast, genre, lang) {
  const P = pack(lang);
  const roles = P.roles[genre] || P.roles.Drama;
  const chars = (cast || []).slice(0, 6).map((c, i) => ({
    id: `ch${i + 1}`, name: c.name, role: roles[i % roles.length], castId: c.castId || null, original: false,
  }));
  if (chars.length < 3) {
    const [name, role] = P.extras[genre] || P.extras.Drama;
    chars.push({ id: `ch${chars.length + 1}`, name, role, castId: null, original: true });
  }
  const spare = ['Sam', 'Riley', 'Alex'];
  while (chars.length < 3) chars.push({ id: `ch${chars.length + 1}`, name: spare[chars.length % 3], role: roles[(chars.length + 2) % roles.length], castId: null, original: true });
  return chars;
}

function writeEpisode(n, total, chars, a, rng, P) {
  const bank = P.bank[a.genre] || P.bank.Drama;
  const tags = TAGS[a.genre] || TAGS.Drama;
  const rot = (n - 1) % chars.length;
  const ctx = { a: chars[rot], b: chars[(rot + 1) % chars.length], c: chars[(rot + 2) % chars.length], setting: a.setting, twist: a.twist, n };
  const isFinal = n === total;
  const ci = Math.floor(rng() * bank.cold.length);
  const coldOpen = [makeShot(bank.cold[ci], tags.cold[ci], ctx, rng), makeShot([bank.closeUp], tags.closeUp, ctx, rng)];
  const act1 = [0, 1, 2].map((i) => makeShot(bank.setup[i], tags.setup[i], ctx, rng));
  const order = [0, 1, 2].sort(() => rng() - 0.5);
  const act2 = order.map((i) => makeShot(bank.escalate[i], tags.escalate[i], ctx, rng));
  let act3;
  if (isFinal) {
    const ri = Math.floor(rng() * bank.reveal.length);
    act3 = [makeShot(bank.reveal[ri], tags.reveal[ri], ctx, rng), makeShot(bank.together, tags.together, ctx, rng)];
  } else {
    act3 = [makeShot(bank.escalate[order[0]], tags.escalate[order[0]], { ...ctx, a: ctx.c, c: ctx.a }, rng), makeShot(bank.notOver, tags.notOver, ctx, rng)];
  }
  const cliff = isFinal ? fill(bank.button, ctx) : fill(pick(rng, bank.cliff), ctx);
  const title = fill(bank.episodeTitles[(n - 1 + Math.floor(rng() * 5)) % bank.episodeTitles.length], ctx);
  const synopsis = isFinal && total > 1 ? fill(P.synopsis.finale, ctx) : n === 1 ? fill(P.synopsis.pilot, ctx) : fill(P.synopsis.middle, ctx);
  return { number: n, title, synopsis, coldOpen, acts: [act1, act2, act3], cliffhanger: { line: cliff, kind: isFinal ? 'button' : 'cliffhanger' } };
}

// answers: { lang, genre, idea, cast:[{castId,name}], setting, settingTags, twist, pacing, episodes }
export function writeSeries(answers, { seed = 0, title } = {}) {
  const lang = answers.lang || 'en';
  const P = pack(lang);
  const genre = GENRES.includes(answers.genre) ? answers.genre : 'Drama';
  const rng = rngFrom(`${answers.idea}|${seed}|${lang}`);
  const a = {
    ...answers, genre,
    setting: cleanSetting(answers.setting || P.settings[genre][0]),
    twist: String(answers.twist || P.twists[genre]).replace(/[.!。！]+$/, ''),
  };
  const total = Math.max(1, Math.min(6, Number(answers.episodes) || 3));
  const characters = castToCharacters(answers.cast, genre, lang);
  const episodes = [];
  for (let n = 1; n <= total; n++) episodes.push(writeEpisode(n, total, characters, a, rng, P));
  const series = {
    engine: 'offline', lang, title: title || pick(rng, P.bank[genre].seriesTitles),
    logline: makeLogline(answers.idea, genre, lang), genre, tone: answers.pacing || P.pacing[genre][0],
    setting: a.setting, settingTags: answers.settingTags || '', twist: a.twist, characters, episodes,
    arc: episodes.map((e) => e.synopsis), seed,
  };
  if (answers.pacing) applyToneFromPacing(series, answers.pacing, lang);
  return series;
}

function applyToneFromPacing(series, pacing, lang) {
  const t = String(pacing).toLowerCase();
  const P = pack(lang);
  const idx = Object.values(P.pacing).map((arr) => arr.map((x) => x.toLowerCase()).indexOf(t)).find((i) => i >= 0);
  const map = { 'Horror': ['scarier', 'darker', 'funnier'], 'Sci-Fi': ['darker', 'action', 'funnier'], 'Space Adventure': ['action', 'funnier', 'darker'], 'Comedy': ['funnier', 'funnier', 'romantic'], 'Mystery': ['romantic', 'darker', 'scarier'], 'Drama': ['romantic', 'darker', 'romantic'] };
  if (idx === undefined || idx < 0) return;
  applyTone(series, map[series.genre][idx], null, lang, 2);
}

// ── in-place edit operations ────────────────────────────────────────────────
const allShots = (series) => series.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]);

function applyTone(series, tone, sceneKey, lang, perEpisode = 3) {
  const P = pack(lang);
  const vis = P.toneVisuals[tone], lines = P.toneLines[tone];
  if (!vis) return { matched: 0 };
  let matched = 0, k = 0;
  for (const ep of series.episodes) {
    const shots = [...ep.coldOpen, ...ep.acts.flat()];
    const targets = sceneKey
      ? shots.filter((s) => `${s.visual} ${s.tags}`.toLowerCase().includes(sceneKey.toLowerCase()))
      : shots.filter((_, i) => i % Math.max(1, Math.floor(shots.length / perEpisode)) === 0).slice(0, perEpisode);
    for (const s of targets) {
      const phrase = vis[k % vis.length];
      if (!s.visual.includes(phrase)) s.visual = `${s.visual.replace(/[.。]?$/, '')} — ${phrase}.`;
      if (tone === 'scarier' || tone === 'darker') s.tags = `${s.tags} fog dark`.trim();
      if (s.dialogue.length < 2) {
        const speaker = s.dialogue[0]?.character || series.characters[k % series.characters.length].name;
        s.dialogue.push({ character: speaker, line: lines[k % lines.length] });
      }
      matched++; k++;
    }
  }
  series.toneHistory = [...(series.toneHistory || []), tone];
  return { matched };
}

function giveMoreLines(series, name, lang) {
  const P = pack(lang);
  const ch = series.characters.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!ch) return 0;
  const reactions = P.bank[series.genre]?.reactions || P.bank.Drama.reactions;
  let added = 0;
  for (const ep of series.episodes) {
    let perEp = 0;
    for (const s of [...ep.coldOpen, ...ep.acts.flat()]) {
      if (perEp >= 3) break;
      if (s.dialogue.length >= 2 || s.dialogue.some((d) => d.character === ch.name)) continue;
      s.dialogue.push({ character: ch.name, line: reactions[(added + ep.number) % reactions.length] });
      added++; perEp++;
    }
    // Hand them one existing line too, so it's a real bigger part.
    const steal = ep.acts[1].find((s) => s.dialogue[0] && s.dialogue[0].character !== ch.name && s.dialogue.length === 1);
    if (steal) { steal.dialogue[0].character = ch.name; added++; }
  }
  return added;
}

function renameCharacter(series, from, to) {
  const ch = series.characters.find((c) => c.name.toLowerCase() === from.toLowerCase());
  if (!ch) return false;
  const old = ch.name;
  ch.name = to;
  const re = new RegExp(old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  for (const ep of series.episodes) {
    ep.synopsis = ep.synopsis.replace(re, to);
    ep.cliffhanger.line = ep.cliffhanger.line.replace(re, to);
    for (const s of [...ep.coldOpen, ...ep.acts.flat()]) {
      s.visual = s.visual.replace(re, to);
      for (const d of s.dialogue) { if (d.character === old) d.character = to; d.line = d.line.replace(re, to); }
    }
  }
  series.arc = series.episodes.map((e) => e.synopsis);
  return true;
}

function replaceEverywhere(series, from, to) {
  if (!from || from === to) return;
  const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  for (const ep of series.episodes) {
    ep.synopsis = ep.synopsis.replace(re, to);
    ep.cliffhanger.line = ep.cliffhanger.line.replace(re, to);
    for (const s of [...ep.coldOpen, ...ep.acts.flat()]) {
      s.visual = s.visual.replace(re, to);
      for (const d of s.dialogue) d.line = d.line.replace(re, to);
    }
  }
  series.arc = series.episodes.map((e) => e.synopsis);
}

function setEpisodeCount(series, answers, n) {
  const cur = series.episodes.length;
  if (n === cur) return;
  if (n < cur) {
    series.episodes = series.episodes.slice(0, n);
  } else {
    const extra = writeSeries({ ...answers, episodes: n, cast: series.characters.filter((c) => !c.original).map((c) => ({ name: c.name, castId: c.castId })) }, { seed: `${series.seed}-more` });
    for (let i = cur; i < n; i++) series.episodes.push({ ...extra.episodes[i], number: i + 1 });
  }
  series.episodes.forEach((e, i) => { e.cliffhanger.kind = i === series.episodes.length - 1 ? 'button' : 'cliffhanger'; });
  series.arc = series.episodes.map((e) => e.synopsis);
}

const has = (t, list) => list.some((w) => t.includes(w));

// Parse a plain-language note into edit operations, in the project's language.
export function parseInstruction(instruction, series, lang, intent) {
  if (intent) return [intent];
  const P = pack(lang);
  const raw = String(instruction);
  const t = raw.toLowerCase();
  const ops = [];
  const name = series.characters.map((c) => c.name).find((n) => t.includes(n.toLowerCase()));
  if (name && has(t, P.kw.moreLines)) ops.push({ op: 'moreLines', name });
  for (const tone of ['scarier', 'funnier', 'darker', 'romantic', 'action']) {
    if (has(t, P.kw[tone])) {
      const sm = raw.match(P.kw.scene);
      ops.push({ op: 'tone', tone, scene: sm ? sm[1].trim() : null });
      break;
    }
  }
  if (has(t, P.kw.episodes)) {
    const m = t.match(/(\d+)/);
    if (m) ops.push({ op: 'episodes', n: Math.max(1, Math.min(6, Number(m[1]))) });
  }
  const rn = raw.match(P.kw.rename);
  if (rn && series.characters.some((c) => c.name.toLowerCase() === rn[1].toLowerCase())) ops.push({ op: 'rename', from: rn[1], to: rn[2] });
  const st = raw.match(P.kw.setting);
  if (st) ops.push({ op: 'setting', setting: st[1] });
  const tw = raw.match(P.kw.twist);
  if (tw) ops.push({ op: 'twist', twist: tw[1] });
  const ti = raw.match(P.kw.title);
  if (ti && !rn) ops.push({ op: 'title', title: ti[1].trim() });
  if (has(t, P.kw.newTake)) ops.push({ op: 'newTake' });
  return ops;
}

// Apply ops to a copy of the series. Returns { series, answers, applied[], notes[] }.
export function reviseSeries(seriesIn, answersIn, instruction, { intent } = {}) {
  const lang = seriesIn.lang || answersIn.lang || 'en';
  const P = pack(lang);
  let series = structuredClone(seriesIn);
  const answers = { ...answersIn };
  const ops = parseInstruction(instruction, series, lang, intent);
  const applied = [], notes = [];
  for (const o of ops) {
    if (o.op === 'newTake') {
      const keep = { title: series.title };
      series = writeSeries({ ...answers, cast: series.characters.filter((c) => !c.original).map((c) => ({ name: c.name, castId: c.castId })), episodes: series.episodes.length }, { seed: (Number(series.seed) || 0) + 1 + Math.floor(Math.random() * 1000), title: keep.title });
      applied.push(P.ops.newTake);
    } else if (o.op === 'tone') {
      const r = applyTone(series, o.tone, o.scene, lang);
      if (o.scene && !r.matched) { notes.push(fmt(P.director.sceneMissing, { scene: o.scene })); applyTone(series, o.tone, null, lang); }
      applied.push(o.scene && r.matched ? fmt(P.ops.sceneTone, { scene: o.scene, tone: P.ops.toneWord[o.tone] }) : P.ops[o.tone]);
    } else if (o.op === 'moreLines') {
      if (giveMoreLines(series, o.name, lang)) applied.push(fmt(P.ops.moreLines, { name: o.name }));
    } else if (o.op === 'episodes') {
      answers.episodes = o.n; setEpisodeCount(series, answers, o.n); applied.push(fmt(P.ops.episodes, { n: o.n }));
    } else if (o.op === 'rename') {
      if (renameCharacter(series, o.from, o.to)) applied.push(fmt(P.ops.rename, { a: o.from, b: o.to }));
    } else if (o.op === 'setting') {
      const s = cleanSetting(o.setting); replaceEverywhere(series, series.setting, s); series.setting = s; series.settingTags = ''; answers.setting = s; applied.push(fmt(P.ops.setting, { s }));
    } else if (o.op === 'twist') {
      const tw = o.twist.replace(/[.!。！]+$/, ''); replaceEverywhere(series, series.twist, tw); series.twist = tw; answers.twist = tw; applied.push(P.ops.twist);
    } else if (o.op === 'title') {
      series.title = o.title; applied.push(fmt(P.ops.title, { t: o.title }));
    }
  }
  return { series, answers, applied, notes };
}

// A cast member added after the script exists joins as a new character with lines.
export function addCastCharacter(series, cast, lang) {
  const P = pack(lang);
  const roles = P.roles[series.genre] || P.roles.Drama;
  // Replace an original (Director-invented) character first, so the story stays tight.
  const orig = series.characters.find((c) => c.original);
  let ch;
  if (orig) {
    renameCharacter(series, orig.name, cast.name);
    ch = orig; ch.original = false; ch.castId = cast.castId; ch.role = roles[series.characters.indexOf(orig) % roles.length];
  } else {
    ch = { id: `ch${series.characters.length + 1}`, name: cast.name, role: roles[series.characters.length % roles.length], castId: cast.castId, original: false };
    series.characters.push(ch);
    giveMoreLines(series, ch.name, lang);
  }
  return ch;
}

export function draftNextEpisode(series, idea, proposerName, lang) {
  const P = pack(lang);
  const n = series.episodes.length + 1;
  const draft = writeSeries({
    lang, idea, genre: series.genre, setting: series.setting, twist: series.twist, episodes: n + 1,
    cast: series.characters.filter((c) => !c.original).map((c) => ({ name: c.name, castId: c.castId })),
  }, { seed: `${idea}-${n}` });
  const ep = draft.episodes[n - 1];
  ep.number = n;
  ep.title = capFirst(String(idea).trim().split(/\s+/).slice(0, isCjk(lang) ? 1 : 4).join(' ').slice(0, 28).replace(/[.!?,。！？，]+$/, ''));
  ep.synopsis = fmt(P.synopsis.sequel, { name: proposerName, idea });
  ep.coldOpen[0] = { ...ep.coldOpen[0], visual: `${capFirst(String(idea).replace(/[.!?。！？]+$/, ''))}. ${ep.coldOpen[0].visual}` };
  ep.cliffhanger = { line: ep.cliffhanger.line, kind: 'cliffhanger' };
  return ep;
}

export { allShots };
