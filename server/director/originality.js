// Lightweight originality + likeness guardrails.
// This is a keyword screen, not a legal clearance tool: it catches the obvious
// cases (named franchises, characters, celebrities) and the Director redirects
// the user to an original take. The Claude Director adds a model-side check.

const FRANCHISES = [
  ['star wars', 'your own space rebellion'], ['jedi', 'your own order of space knights'],
  ['darth vader', 'an original masked villain'], ['skywalker', 'an original farm-kid-turned-hero'],
  ['star trek', 'your own starship crew'], ['harry potter', 'your own school of magic'],
  ['hogwarts', 'your own school of magic'], ['marvel', 'your own superhero team'],
  ['avengers', 'your own superhero team'], ['spider-man', 'an original masked hero'],
  ['spiderman', 'an original masked hero'], ['batman', 'an original vigilante'],
  ['superman', 'an original super-powered hero'], ['joker', 'an original chaos villain'],
  ['wonder woman', 'an original warrior hero'], ['x-men', 'your own team of gifted outcasts'],
  ['iron man', 'an original inventor-hero'], ['thanos', 'an original cosmic villain'],
  ['lord of the rings', 'your own fantasy quest'], ['hobbit', 'your own fantasy quest'],
  ['frodo', 'an original reluctant hero'], ['gandalf', 'an original wizard mentor'],
  ['game of thrones', 'your own kingdom feud'], ['stranger things', 'your own small-town mystery'],
  ['pokemon', 'your own creature-collecting world'], ['pikachu', 'an original creature sidekick'],
  ['mario', 'an original video-game-world hero'], ['zelda', 'your own fantasy quest'],
  ['minecraft', 'your own block-built world'], ['fortnite', 'your own battle-royale island'],
  ['jurassic park', 'your own dinosaur island'], ['the matrix', 'your own simulated-reality thriller'],
  ['terminator', 'your own robot-uprising story'], ['alien vs predator', 'your own creature showdown'],
  ['ghostbusters', 'your own ghost-hunting crew'], ['scooby', 'your own mystery-solving gang'],
  ['sherlock', 'an original detective'], ['james bond', 'an original secret agent'],
  ['007', 'an original secret agent'], ['mission impossible', 'your own spy heist'],
  ['fast and furious', 'your own street-racing crew'], ['toy story', 'your own living-toys adventure'],
  ['frozen', 'your own winter-kingdom tale'], ['shrek', 'your own fairytale misfit'],
  ['the office', 'your own workplace comedy'], ['friends tv', 'your own hangout comedy'],
  ['squid game', 'your own deadly-games thriller'], ['hunger games', 'your own survival-games story'],
  ['twilight', 'your own vampire romance'], ['scream', 'your own masked-killer slasher'],
  ['ghostface', 'an original masked killer'], ['freddy krueger', 'an original dream-stalking villain'],
  ['jason voorhees', 'an original masked killer'], ['michael myers', 'an original masked killer'],
  ['pennywise', 'an original creepy clown'], ['chucky', 'an original haunted doll'],
  ['annabelle', 'an original haunted doll'], ['wednesday addams', 'an original goth heroine'],
  ['doctor who', 'your own time-travel adventure'], ['tardis', 'your own time machine'],
  ['back to the future', 'your own time-travel adventure'], ['indiana jones', 'an original treasure hunter'],
  ['pirates of the caribbean', 'your own pirate adventure'], ['jack sparrow', 'an original pirate captain'],
  ['dune', 'your own desert-planet saga'], ['avatar', 'your own alien-world epic'],
  ['transformers', 'your own shape-shifting robots'], ['godzilla', 'your own giant-monster story'],
  ['king kong', 'your own giant-creature story'], ['simpsons', 'your own animated family'],
  ['spongebob', 'your own undersea comedy'], ['breaking bad', 'your own crime drama'],
  ['the walking dead', 'your own zombie survival story'], ['resident evil', 'your own outbreak thriller'],
  ['halo', 'your own space-marine story'], ['among us', 'your own spaceship whodunit'],
];

// Public figures: a starter list. The real protection is structural — a face
// can only render after that person approves it themselves via their own text.
const PUBLIC_FIGURES = [
  'taylor swift', 'beyonce', 'beyoncé', 'drake', 'kanye', 'ye west', 'kim kardashian', 'kardashian',
  'kylie jenner', 'rihanna', 'ariana grande', 'billie eilish', 'zendaya', 'tom holland', 'timothee chalamet',
  'timothée chalamet', 'sydney sweeney', 'pedro pascal', 'ryan reynolds', 'dwayne johnson', 'the rock',
  'keanu reeves', 'leonardo dicaprio', 'brad pitt', 'margot robbie', 'scarlett johansson', 'tom cruise',
  'elon musk', 'mark zuckerberg', 'jeff bezos', 'bill gates', 'donald trump', 'joe biden', 'kamala harris',
  'barack obama', 'obama', 'trump', 'biden', 'putin', 'king charles', 'prince harry', 'meghan markle',
  'mrbeast', 'mr beast', 'pewdiepie', 'logan paul', 'jake paul', 'kai cenat', 'ishowspeed', 'addison rae',
  'charli damelio', "charli d'amelio", 'khaby lame', 'lebron', 'lebron james', 'messi', 'ronaldo',
  'cristiano ronaldo', 'serena williams', 'snoop dogg', 'eminem', 'bad bunny', 'olivia rodrigo',
  'sabrina carpenter', 'travis kelce', 'selena gomez', 'justin bieber', 'harry styles', 'dua lipa',
  'lady gaga', 'jenna ortega', 'millie bobby brown', 'chris hemsworth', 'robert downey', 'pope',
];

const norm = (s) => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9'é\- ]+/g, ' ').replace(/\s+/g, ' ')} `;

export function checkOriginality(text) {
  const t = norm(text);
  for (const [term, alt] of FRANCHISES) {
    if (t.includes(` ${term} `) || t.includes(` ${term}s `)) {
      return { ok: false, term, alternative: alt };
    }
  }
  return { ok: true };
}

export function checkPublicFigures(text) {
  const t = norm(text);
  for (const name of PUBLIC_FIGURES) {
    if (t.includes(` ${name} `)) return { ok: false, name };
  }
  return { ok: true };
}

const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function originalityRefusal(r) {
  return `I can't build episodes on ${titleCase(r.term)} — that's someone else's copyrighted world. ` +
    `But we can make ${r.alternative} that's 100% yours. Tell me your version: who's in it and what goes wrong?`;
}

export function publicFigureRefusal(r) {
  return `I can't put ${titleCase(r.name)} in your movie. Pocket Premiere only casts real people who approve ` +
    `themselves by text, and celebrities or public figures aren't part of that. Cast your friends instead — ` +
    `or invent an original character inspired by the vibe.`;
}
