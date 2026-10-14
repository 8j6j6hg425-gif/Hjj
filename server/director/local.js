// Offline Director: a deterministic, template-driven screenwriter.
// Used when no Claude API key is configured, so the full loop still runs
// end-to-end. It is honest about being template-based in the UI.

const CAMERAS = ['push-in', 'pan-left', 'pan-right', 'pull-out', 'tilt-up', 'drift'];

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

const BANK = {
  Horror: {
    threat: 'whatever is in the dark',
    cold: [
      ['{S}, long after midnight. One window still glows.', '{A}: Did you hear that? Someone said my name.'],
      ['A cracked phone screen lights up {S}: 1 new voice memo.', '{A}: That\'s my voice. I never recorded this.'],
    ],
    setup: [
      ['The group arrives at {S}, bags in hand, laughing too loud.', '{B}: One night. Then we never talk about this place again.'],
      ['Flashlight beams cut across dust inside {S}.', '{A}: Everyone stay where I can see you.'],
      ['A guestbook on the table. The last entry is dated tomorrow.', '{C}: Okay. That is not funny.'],
    ],
    escalate: [
      ['The lights die all at once. Somewhere above, footsteps.', '{B}: Count off. Now.', '{A}: One... two... who said three?'],
      ['A door at the end of the hall opens by itself, slowly.', '{C}: We are not going in there.'],
      ['Scratches on the inside of the door, spelling a name.', '{A}: {B}... that\'s your name.'],
      ['Their phones all ring at once. Same unknown number.', '{B}: Don\'t answer it. Don\'t answer it!'],
    ],
    reveal: [
      ['A photograph from fifty years ago. The same faces. Their faces.', '{A}: {T}.'],
      ['The mirror shows the room, but one of them is missing from it.', '{C}: {T}. It was always that.'],
    ],
    cliff: ['Behind them, the door locks. From the inside.', 'The flashlight flickers back on. There are five of them now.', 'A whisper, right in {A}\'s ear: "You came back."'],
    titles: ['The Last Light', 'Don\'t Look Back', 'What the Walls Know', 'Night {n}', 'Lights Out', 'It Remembers'],
  },
  'Sci-Fi': {
    threat: 'the signal',
    cold: [
      ['{S}. A terminal blinks awake with no one at the keyboard.', '{A}: It\'s typing back. It knows we\'re here.'],
      ['Rain on neon glass over {S}. A drone stops mid-air and turns.', '{A}: Since when do drones look at you?'],
    ],
    setup: [
      ['{A} and {B} hunch over a glowing schematic inside {S}.', '{B}: If this works, we rewrite the rules.'],
      ['A countdown appears on every screen in {S}.', '{C}: Who started a timer?', '{A}: Nobody. That\'s the problem.'],
      ['A message decodes, line by line: WE ARE ALREADY INSIDE.', '{B}: That\'s not a hack. That\'s a hello.'],
    ],
    escalate: [
      ['Doors seal. Air vents hiss. The system has locked them in.', '{A}: It\'s protecting something. Or someone.'],
      ['{C}\'s reflection blinks a half-second late.', '{C}: Tell me you saw that.'],
      ['Every clock in {S} jumps back ten minutes.', '{B}: We\'ve done this before. All of it.'],
    ],
    reveal: [
      ['The core opens. Inside, a file with their names on it.', '{A}: {T}.'],
      ['The AI speaks in {B}\'s voice, calm and kind.', '{B}: {T}. I\'m sorry you had to find out like this.'],
    ],
    cliff: ['The countdown hits zero. Nothing happens. Then everything does.', 'A second {A} walks through the door.', 'The screen reads: TEST #48 COMPLETE. BEGIN TEST #49.'],
    titles: ['Signal', 'Override', 'Loop State', 'Ghost Protocol Zero', 'Echo Code', 'Version {n}'],
  },
  'Space Adventure': {
    threat: 'the derelict',
    cold: [
      ['Stars streak past the hull as a battered ship drops out of warp near {S}.', '{A}: Hold on, this is gonna be loud!'],
      ['A distress beacon pulses from {S}. It\'s been calling for three hundred years.', '{A}: Somebody wanted to be found.'],
    ],
    setup: [
      ['The crew suits up in a cramped airlock, helmets clicking shut.', '{B}: Thirty minutes of air. Make it count.'],
      ['{S} looms in the viewport, impossibly huge.', '{C}: Tell me that\'s a moon.', '{A}: That\'s not a moon.'],
      ['A star map unfolds in glowing light across the bridge.', '{A}: There. Where no one has charted.'],
    ],
    escalate: [
      ['Warning klaxons. Something is pulling the ship in.', '{B}: Full reverse! Everything we\'ve got!'],
      ['Ancient doors grind open onto a hall of frozen statues.', '{C}: These aren\'t statues. They\'re pilots.'],
      ['Fighters swarm from the dark side of {S}.', '{A}: Shields up. Time to fly like we mean it.'],
    ],
    reveal: [
      ['A hologram flickers to life, showing their own ship, centuries old.', '{A}: {T}.'],
      ['The captain\'s log plays back in {B}\'s voice.', '{B}: {T}. We\'ve been here before.'],
    ],
    cliff: ['The jump drive dies. Something knocks on the hull. From outside.', 'A new star appears on the map, and it\'s moving toward them.', 'The beacon goes silent. Then it starts calling {A} by name.'],
    titles: ['Beyond the Rim', 'Lightfall', 'Drift', 'The Long Jump', 'Orbit {n}', 'Starbound'],
  },
  Comedy: {
    threat: 'the plan',
    cold: [
      ['{S}, 9:58 a.m. A fire alarm, a goat, and nobody can explain either.', '{A}: In my defense, the goat was already here.'],
      ['{A} stands proudly in front of a whiteboard titled "THE PLAN" at {S}.', '{A}: Trust me. This is my best plan yet.'],
    ],
    setup: [
      ['The crew huddles around a very bad diagram.', '{B}: Why is step three just a drawing of a duck?', '{A}: Step three is the duck.'],
      ['{C} arrives with snacks, a megaphone, and zero context.', '{C}: I heard there was a scheme. I\'m in.'],
      ['A sign on the door at {S}: ABSOLUTELY NO SHENANIGANS.', '{B}: That sign is about us. Specifically us.'],
    ],
    escalate: [
      ['Everything goes wrong in perfect order, like dominoes.', '{A}: Okay, new plan: same plan, but faster.'],
      ['{B} is now wearing a disguise. It is just a hat.', '{B}: Nobody will ever recognize me.', '{C}: Hi, {B}.'],
      ['A crowd forms. Someone is livestreaming. It\'s going viral.', '{C}: We\'re trending. Is that good?'],
    ],
    reveal: [
      ['The boss walks in, sees everything, and slowly sits down.', '{A}: So, funny story... {T}.'],
      ['{C} pulls off the hat dramatically.', '{C}: {T}. Surprise!'],
    ],
    cliff: ['The goat is gone. So is the car.', 'A news van pulls up. Live, in three, two...', '{A}\'s phone buzzes: "Great job. Now do it again tomorrow."'],
    titles: ['Absolutely No Shenanigans', 'The Plan', 'Bad Idea, Great Time', 'Worst Day Ever {n}', 'Chaos Club', 'We Can Explain'],
  },
  Mystery: {
    threat: 'the culprit',
    cold: [
      ['{S}. A clock stopped at 11:47. A chair still warm.', '{A}: Somebody left in a hurry. Or didn\'t leave at all.'],
      ['An envelope slides under the door at {S}. No stamp. Just {A}\'s name.', '{A}: It\'s an invitation. And a warning.'],
    ],
    setup: [
      ['Everyone gathers in the study, each with an alibi ready.', '{B}: I was in the garden. Alone. Obviously.'],
      ['{A} lays the clues out on the table: a key, a ticket, a torn photo.', '{A}: Three clues. One of them is a lie.'],
      ['Rain against tall windows at {S}. The power flickers.', '{C}: Whoever did this is still in this house.'],
    ],
    escalate: [
      ['A second note appears where the first one was.', '{B}: It\'s in my handwriting. I didn\'t write this.'],
      ['The torn photo matches a painting on the wall.', '{A}: The painting was moved. Recently.'],
      ['{C} finds a hidden door behind the bookcase.', '{C}: Every old house has a secret. This one has a staircase.'],
    ],
    reveal: [
      ['{A} turns the key. The lock clicks. Everyone holds their breath.', '{A}: {T}. It was in front of us the whole time.'],
      ['The last piece of the photo falls into place.', '{B}: {T}. Now it all makes sense.'],
    ],
    cliff: ['The lights go out. When they return, the key is gone.', 'A name is written in the fog on the window. It\'s {A}\'s.', 'Someone in the room is smiling. Only {A} notices.'],
    titles: ['The Eleventh Hour', 'One of Us', 'The Torn Photograph', 'Clue {n}', 'Behind the Bookcase', 'Alibi'],
  },
  Drama: {
    threat: 'the secret',
    cold: [
      ['Golden hour over {S}. {A} sits alone, holding an unopened letter.', '{A}: Some things you can\'t take back.'],
      ['A packed suitcase by the door at {S}. A phone buzzing, ignored.', '{A}: If I leave now, I don\'t come back.'],
    ],
    setup: [
      ['Old friends reunite at {S}, smiles a little too careful.', '{B}: You look the same. Exactly the same.'],
      ['{A} and {B} share a quiet moment on the steps.', '{B}: Why did you really come back?'],
      ['Music drifts from a party inside {S}.', '{C}: Tonight\'s supposed to be fun. Remember fun?'],
    ],
    escalate: [
      ['Voices rise in the kitchen. A glass breaks.', '{A}: You don\'t get to decide that for me!'],
      ['{C} finds the letter, opened, on the counter.', '{C}: You were going to tell us. When?'],
      ['Rain begins. Nobody moves to go inside.', '{B}: I waited for you. I waited for years.'],
    ],
    reveal: [
      ['{A} finally says it out loud.', '{A}: {T}.'],
      ['The letter, read aloud in {B}\'s shaking voice.', '{B}: "{T}." That\'s all it says.'],
    ],
    cliff: ['A car pulls up. Headlights. Someone nobody expected.', '{A} picks up the suitcase. Then puts it down.', 'The phone buzzes again. This time, {B} answers.'],
    titles: ['Golden Hour', 'Before We Go', 'The Letter', 'Chapter {n}', 'Stay', 'What We Don\'t Say'],
  },
};

const TONE_WORDS = {
  scarier: ['pitch-black', 'unbearable', 'something breathing'],
  funnier: ['ridiculous', 'chaotic', 'a slide whistle'],
  darker: ['cold', 'hopeless', 'a long shadow'],
  romantic: ['warm', 'close', 'a lingering look'],
  action: ['explosive', 'breakneck', 'a blur of motion'],
};

const DEFAULT_SETTINGS = {
  Horror: 'an abandoned lighthouse', 'Sci-Fi': 'a sealed research lab', 'Space Adventure': 'a lost moon base',
  Comedy: 'the world\'s worst summer job', Mystery: 'a creaky old mansion', Drama: 'a lake house at the end of summer',
};
const DEFAULT_TWISTS = {
  Horror: 'they never actually left the lighthouse last summer', 'Sci-Fi': 'they are copies, and the originals are still asleep',
  'Space Adventure': 'the ship is their own, from the future', Comedy: 'the boss planned the whole thing',
  Mystery: 'the victim staged it all', Drama: 'the letter was never meant for them',
};

export const defaultSetting = (genre) => DEFAULT_SETTINGS[genre] || 'a town that sleeps too early';
export const defaultTwist = (genre) => DEFAULT_TWISTS[genre] || 'nothing was what it seemed';

const ORIGINAL_EXTRAS = {
  Horror: { name: 'The Keeper', role: 'a figure who watches from the stairs' },
  'Sci-Fi': { name: 'HALCYON', role: 'the facility AI' },
  'Space Adventure': { name: 'Rook', role: 'the ship\'s sarcastic robot' },
  Comedy: { name: 'Gary', role: 'the boss who sees everything' },
  Mystery: { name: 'Inspector Vale', role: 'the detective who arrives too late' },
  Drama: { name: 'June', role: 'the friend who never left town' },
};

function shortSetting(s) {
  return String(s || '').replace(/^(in|at|on|inside)\s+/i, '').trim().replace(/[.!]+$/, '')
    .replace(/^(An?|The|Our|My)\b/, (w) => w.toLowerCase());
}

function fill(tpl, ctx) {
  return tpl
    .replace(/\{A\}/g, ctx.a.name).replace(/\{B\}/g, ctx.b.name).replace(/\{C\}/g, ctx.c.name)
    .replace(/\{S\}/g, ctx.setting).replace(/\{T\}/g, ctx.twistLine).replace(/\{n\}/g, String(ctx.n));
}

function capFirst(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function makeShot(beat, ctx, rng, extra = '') {
  const [visual, ...lines] = beat;
  const dialogue = lines.map((l) => {
    const m = fill(l, ctx).match(/^([^:]{1,40}):\s*(.*)$/);
    return m ? { character: m[1].trim(), line: m[2].trim() } : null;
  }).filter(Boolean);
  let v = capFirst(fill(visual, ctx));
  if (extra) v += ` ${capFirst(extra)}.`;
  return { visual: v, camera: pick(rng, CAMERAS), dialogue };
}

export function makeLogline(pitch, genre) {
  let p = String(pitch || '').trim().replace(/\s+/g, ' ');
  p = p.replace(/^(a|an|the)?\s*(horror|sci-fi|scifi|space|comedy|mystery|drama)?\s*(movie|film|show|series|story)\s+(where|about|in which)\s+/i, '');
  p = capFirst(p.replace(/[.!?]+$/, ''));
  const hooks = {
    Horror: ' — and something in the dark wants them to stay.',
    'Sci-Fi': ' — until the system starts making its own rules.',
    'Space Adventure': ' — and the universe is about to get a lot bigger.',
    Comedy: ' — and absolutely everything goes wrong.',
    Mystery: ' — and everyone is hiding something.',
    Drama: ' — and nothing will ever be the same.',
  };
  return `${p}${hooks[genre] || '.'}`;
}

function seriesTitle(genre, setting, rng) {
  const words = shortSetting(setting).toLowerCase().replace(/^(an?|the)\s+/i, '').split(/\s+/);
  const MOTIFS = ['lighthouse', 'mansion', 'house', 'cabin', 'castle', 'school', 'station', 'ship', 'lab', 'hotel', 'motel', 'asylum', 'forest', 'woods', 'moon', 'planet', 'island', 'city', 'mall', 'diner', 'carnival', 'camp', 'church', 'museum', 'library', 'base', 'farm', 'lake', 'party', 'job', 'office', 'apartment', 'dorm', 'campus'];
  const noun = words.find((w) => MOTIFS.includes(w)) || words.slice(-1)[0] || 'Night';
  const N = capFirst(noun);
  const options = {
    Horror: [`The ${N}`, `Night at the ${N}`, `Don't Go to the ${N}`, `The Last ${N}`],
    'Sci-Fi': [`${N} Protocol`, `Project ${N}`, `The ${N} Signal`],
    'Space Adventure': [`Beyond the ${N}`, `${N} Rising`, `Voyage of the ${N}`],
    Comedy: [`Chaos at the ${N}`, `${N} Disaster`, `Welcome to the ${N}`],
    Mystery: [`The ${N} Affair`, `Murder at the ${N}`, `Secrets of the ${N}`],
    Drama: [`Summer at the ${N}`, `After the ${N}`, `The ${N}`],
  };
  return pick(rng, options[genre] || [`The ${N}`]);
}

// Build or rebuild a whole series from interview answers + knobs.
export function writeSeries(answers, knobs = {}) {
  const genre = answers.genre in BANK ? answers.genre : 'Drama';
  const bank = BANK[genre];
  const seed = `${answers.pitch}|${knobs.seed || 0}`;
  const rng = rngFrom(seed);
  const setting = shortSetting(answers.setting || defaultSetting(genre));
  const twist = (answers.twist || defaultTwist(genre)).replace(/[.!]+$/, '');
  const total = Math.max(1, Math.min(6, Number(answers.episodes) || 3));

  let characters = (answers.characters || []).slice(0, 5).map((c, i) => ({
    id: `ch${i + 1}`, name: c.name, role: c.role || 'a friend who came along', original: false,
    description: `${c.name} — ${c.role || 'a friend who came along'}.`,
  }));
  if (characters.length < 3) {
    const extra = ORIGINAL_EXTRAS[genre];
    characters.push({ id: `ch${characters.length + 1}`, name: extra.name, role: extra.role, original: true, description: `${extra.name} — ${extra.role} (original character).` });
  }
  while (characters.length < 2) {
    characters.push({ id: `ch${characters.length + 1}`, name: 'Sam', role: 'the one who says "this is a bad idea"', original: true, description: 'Sam — an original character.' });
  }

  const toneKey = knobs.tone || null;
  const toneExtra = toneKey && TONE_WORDS[toneKey] ? TONE_WORDS[toneKey] : null;

  const episodes = [];
  for (let n = 1; n <= total; n++) {
    const rot = (n - 1) % characters.length;
    const ctx = {
      a: characters[rot], b: characters[(rot + 1) % characters.length], c: characters[(rot + 2) % characters.length],
      setting, twistLine: capFirst(twist), n,
    };
    const extra = () => (toneExtra && rng() < 0.6 ? `the air feels ${pick(rng, toneExtra)}` : '');
    const isFinal = n === total;
    const setupBeats = bank.setup;
    const escBeats = [...bank.escalate].sort(() => rng() - 0.5);

    const coldOpen = [makeShot(pick(rng, bank.cold), ctx, rng, extra())];
    coldOpen.push(makeShot([`Close on ${ctx.a.name}'s face, lit by ${genre === 'Comedy' ? 'pure panic' : 'a single cold light'}.`], ctx, rng));
    const act1 = [makeShot(setupBeats[0], ctx, rng), makeShot(setupBeats[1], ctx, rng, extra()), makeShot(setupBeats[2] || setupBeats[0], ctx, rng)];
    const act2 = [makeShot(escBeats[0], ctx, rng, extra()), makeShot(escBeats[1], ctx, rng), makeShot(escBeats[2] || escBeats[0], ctx, rng, extra())];
    let act3;
    if (isFinal) {
      act3 = [makeShot(pick(rng, bank.reveal), ctx, rng, extra()), makeShot([`Everyone stands together in ${setting} as the dust settles.`, `${ctx.b.name}: We made it. All of us.`], ctx, rng)];
    } else {
      act3 = [makeShot(escBeats[3] || escBeats[1], ctx, rng), makeShot([`${ctx.a.name} realizes the truth is closer than anyone thought.`, `${ctx.a.name}: It's not over. It's just starting.`], ctx, rng, extra())];
    }
    const cliffLine = isFinal
      ? (genre === 'Comedy' ? `${ctx.a.name} winks at the camera. Roll credits.` : `Quiet. Then, far away, a single light turns on.`)
      : fill(pick(rng, bank.cliff), ctx);
    const epTitle = n === 1 ? 'Pilot' : fill(pick(rng, bank.titles), ctx);
    const synopsis = isFinal && total > 1
      ? `The finale. In ${setting}, ${ctx.a.name} and the others finally learn the truth: ${twist}.`
      : n === 1
        ? `${ctx.a.name}, ${ctx.b.name} and ${ctx.c.name} arrive at ${setting}. Something is waiting for them.`
        : `Episode ${n}. ${ctx.a.name} pushes deeper into ${setting} while ${ctx.b.name} starts to crack.`;
    episodes.push({
      number: n, title: epTitle, synopsis,
      coldOpen, acts: [act1, act2, act3],
      cliffhanger: { line: cliffLine, kind: isFinal ? 'button' : 'cliffhanger' },
    });
  }

  const title = knobs.title || seriesTitle(genre, setting, rng);
  return {
    engine: 'offline',
    title,
    logline: answers.logline || makeLogline(answers.pitch, genre),
    genre, tone: answers.tone || 'Balanced', setting, twist,
    characters, episodes, arc: episodes.map((e) => e.synopsis),
    knobs,
  };
}

// Plain-language revisions the offline Director understands.
export function reviseSeries(answers, knobs, instruction) {
  const t = instruction.toLowerCase();
  const applied = [];
  const a = { ...answers, characters: [...(answers.characters || [])] };
  const k = { ...knobs };
  if (/scar|creep|terrif|horrif|spook/.test(t)) { k.tone = 'scarier'; applied.push('made it scarier'); }
  else if (/funn|joke|comed|silly|lighter|goof/.test(t)) { k.tone = 'funnier'; applied.push('made it funnier'); }
  else if (/dark|grim|bleak|serious/.test(t)) { k.tone = 'darker'; applied.push('made it darker'); }
  else if (/roman|love|crush/.test(t)) { k.tone = 'romantic'; applied.push('added romance'); }
  else if (/action|faster|intense|explos/.test(t)) { k.tone = 'action'; applied.push('cranked up the action'); }
  const ep = t.match(/(\d+)\s*episodes?/) || t.match(/\b(one|two|three|four|five|six)\s+episodes?/);
  if (ep) {
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    a.episodes = Math.max(1, Math.min(6, Number(ep[1]) || words[ep[1]]));
    applied.push(`changed it to ${a.episodes} episode${a.episodes > 1 ? 's' : ''}`);
  }
  const rename = instruction.match(/(?:rename|call)\s+([\w'-]+)\s+(?:to\s+|as\s+)?([\w'-]+)/i);
  if (rename) {
    const idx = a.characters.findIndex((c) => c.name.toLowerCase() === rename[1].toLowerCase());
    if (idx >= 0) { a.characters[idx] = { ...a.characters[idx], name: rename[2] }; applied.push(`renamed ${rename[1]} to ${rename[2]}`); }
  }
  const setting = instruction.match(/(?:set it (?:in|at|on)|setting (?:to|is|should be)|move it to)\s+(.+?)(?:[.!]|$)/i);
  if (setting) { a.setting = setting[1]; applied.push(`moved it to ${setting[1]}`); }
  const twist = instruction.match(/twist (?:is|should be|to)\s+(.+?)(?:[.!]|$)/i);
  if (twist) { a.twist = twist[1]; applied.push('changed the twist'); }
  const title = instruction.match(/(?:title|call it|name it)\s+(?:is\s+|to\s+)?["“]?([^"”]+?)["”]?(?:[.!]|$)/i);
  if (title && !rename) { k.title = title[1].trim(); applied.push(`retitled it "${k.title}"`); }
  if (/new take|different|again|rewrite|another version|redo/.test(t)) { k.seed = (k.seed || 0) + 1; applied.push('wrote a fresh take'); }
  if (applied.length && !/new take|different|again|rewrite|redo/.test(t)) k.seed = (k.seed || 0) + 1;
  return { answers: a, knobs: k, applied };
}

// Draft a follow-up episode from a cast member's "continue the story" idea.
export function draftNextEpisode(series, idea, proposerName) {
  const n = series.episodes.length + 1;
  const answers = {
    pitch: idea, genre: series.genre, setting: series.setting, twist: series.twist,
    characters: series.characters.map((c) => ({ name: c.name, role: c.role })), episodes: n,
  };
  const draft = writeSeries(answers, { ...(series.knobs || {}), seed: `${idea}-${n}` });
  const ep = draft.episodes[n - 1];
  ep.number = n;
  ep.title = `${capFirst(String(idea).split(/\s+/).slice(0, 4).join(' ').replace(/[.!?,]+$/, ''))}`;
  ep.synopsis = `Pitched by ${proposerName}: ${idea}`;
  ep.coldOpen[0] = { ...ep.coldOpen[0], visual: `${capFirst(idea.replace(/[.!?]+$/, ''))}. ${ep.coldOpen[0].visual}` };
  ep.cliffhanger = { line: ep.cliffhanger.line, kind: 'cliffhanger' };
  return ep;
}
