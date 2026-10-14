import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeSeries, reviseSeries } from '../../server/director/local.js';
import { buildTimeline, normalizeScript, EPISODE_SECONDS } from '../../server/pipeline/timeline.js';
import { checkOriginality, checkPublicFigures } from '../../server/director/originality.js';
import { startInterview, handleAnswer, parseCharacters } from '../../server/director/index.js';
import { proceduralArt } from '../../server/pipeline/sceneArt.js';
import { CATEGORIES } from '../../server/pipeline/styles.js';

const answers = (genre, n = 3) => ({ pitch: 'my friends are trapped in a lighthouse on a stormy night', genre, logline: 'x', characters: [{ name: 'Maya', role: 'the skeptic' }, { name: 'Jordan', role: 'the keeper' }], setting: 'a lighthouse', twist: 'they never left', tone: 'Creepy', episodes: n });

test('every category writes a full series and every episode is exactly 90 seconds', () => {
  for (const g of CATEGORIES) {
    const s = writeSeries(answers(g, 4));
    assert.equal(s.episodes.length, 4);
    s.episodes.forEach((ep, i) => {
      const tl = buildTimeline(normalizeScript(ep), { episodeNumber: i + 1, previous: i ? { synopsis: 'prev', shots: [] } : null });
      const end = tl.segments.at(-1).start + tl.segments.at(-1).dur;
      assert.ok(Math.abs(end - EPISODE_SECONDS) < 1e-6, `${g} ep${i + 1} is ${end}s`);
      assert.equal(tl.segments[0].type, i === 0 ? 'coldOpen' : 'recap');
      if (i === 0) assert.ok(tl.segments.some((x) => x.type === 'credits'), 'ep1 has opening credits');
      assert.equal(tl.segments.at(-1).type, 'endCard');
    });
  }
});

test('revisions in plain language', () => {
  const r = reviseSeries(answers('Horror'), {}, 'make it scarier and make it 2 episodes');
  assert.deepEqual(r.applied, ['made it scarier', 'changed it to 2 episodes']);
  assert.equal(r.answers.episodes, 2);
});

test('originality + public figure guardrails', () => {
  assert.equal(checkOriginality('a Star Wars movie with my friends').ok, false);
  assert.equal(checkOriginality('a space rebellion with my friends').ok, true);
  assert.equal(checkPublicFigures('starring Taylor Swift').ok, false);
  assert.equal(checkPublicFigures('starring Maya').ok, true);
});

test('interview asks 7 guided questions then is ready', () => {
  const { interview } = startInterview('a horror movie where my friends are trapped in a lighthouse', 'Ava');
  const replies = ['Horror', 'Keep it', 'Maya – the skeptic, me – the one who stays', 'Surprise me', 'Surprise me', 'Slow-burn creepy', '2'];
  let ready = false;
  for (const r of replies) ready = handleAnswer(interview, r).ready;
  assert.equal(ready, true);
  const questions = interview.messages.filter((m) => m.from === 'director' && m.step && m.step !== 'writing');
  assert.equal(questions.length, 7);
  assert.equal(interview.answers.characters[1].name, 'Ava');
});

test('thin pitches get a follow-up instead of a script', () => {
  const { interview } = startInterview('a scary movie', 'Ava');
  assert.equal(interview.step, 'pitch');
  assert.match(interview.messages.at(-1).text, /give me a little more/i);
});

test('character parsing', () => {
  assert.deepEqual(parseCharacters('Maya – skeptic, Jordan as the keeper and Theo (the jock)'), [
    { name: 'Maya', role: 'the skeptic' }, { name: 'Jordan', role: 'the keeper' }, { name: 'Theo', role: 'the jock' }]);
});

test('procedural scene art is valid SVG for each category', () => {
  for (const g of CATEGORIES) {
    const svg = proceduralArt({ prompt: 'A lighthouse on a cliff at night, fog rolling in', genre: g, seed: 's' });
    assert.match(svg, /^<svg[\s\S]*<\/svg>$/);
    assert.ok(!svg.includes('undefined') && !svg.includes('NaN'), g);
  }
});
