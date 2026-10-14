import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeSeries, reviseSeries, isThin, addCastCharacter, draftNextEpisode } from '../../server/director/local.js';
import { buildTimeline, normalizeScript, EPISODE_SECONDS } from '../../server/pipeline/timeline.js';
import { checkOriginality, checkPublicFigures } from '../../server/director/originality.js';
import { beginDirecting, answerDirector } from '../../server/director/index.js';
import { proceduralArt, proceduralLayers, detect } from '../../server/pipeline/sceneArt.js';
import { CATEGORIES } from '../../server/pipeline/styles.js';
import { LANG_CODES, pack } from '../../server/director/lang/index.js';

const answers = (genre, n = 3, lang = 'en') => ({
  lang, genre, idea: 'my friends get trapped in a lighthouse and the light keeps turning on by itself', episodes: n,
  cast: [{ castId: 'c1', name: 'Maya' }, { castId: 'c2', name: 'Jordan' }], setting: '', twist: '', pacing: '',
});

test('every category × every language writes a full series, and every episode is exactly 90 seconds', () => {
  for (const lang of LANG_CODES) {
    for (const g of CATEGORIES) {
      const s = writeSeries(answers(g, 3, lang));
      assert.equal(s.episodes.length, 3);
      assert.equal(s.lang, lang);
      assert.ok(s.characters.some((c) => c.name === 'Maya' && c.castId === 'c1'), 'cast become characters');
      s.episodes.forEach((ep, i) => {
        const tl = buildTimeline(normalizeScript(ep), { episodeNumber: i + 1, previous: i ? { synopsis: 'prev', shots: [] } : null });
        const end = tl.segments.at(-1).start + tl.segments.at(-1).dur;
        assert.ok(Math.abs(end - EPISODE_SECONDS) < 1e-6, `${lang} ${g} ep${i + 1} is ${end}s`);
        assert.equal(tl.segments[0].type, i === 0 ? 'coldOpen' : 'recap');
        assert.equal(tl.segments.at(-1).type, 'endCard');
        for (const sh of [...ep.coldOpen, ...ep.acts.flat()]) {
          assert.ok(!/\{[ABCSTn]\}/.test(JSON.stringify(sh)), `${lang} ${g}: unfilled placeholder ${JSON.stringify(sh)}`);
          for (const d of sh.dialogue) assert.ok(s.characters.some((c) => c.name === d.character), `${lang} ${g}: unknown speaker ${d.character}`);
        }
      });
    }
  }
});

test('vibe directing edits the script in place instead of rebuilding it', () => {
  const s = writeSeries({ ...answers('Horror', 2), setting: 'an abandoned lighthouse', settingTags: 'lighthouse sea' });
  const r = reviseSeries(s, answers('Horror', 2), 'make the lighthouse scene scarier');
  assert.deepEqual(r.applied, ['made the lighthouse scene scarier']);
  const changed = r.series.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]).filter((sh, i) => JSON.stringify(sh) !== JSON.stringify(s.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()])[i]));
  assert.ok(changed.length > 0 && changed.length < 20, `targeted edit touched ${changed.length} shots`);
  assert.equal(r.series.title, s.title, 'title kept');
  const count = (ser) => ser.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]).flatMap((x) => x.dialogue).filter((d) => d.character === 'Maya').length;
  const more = reviseSeries(s, answers('Horror', 2), 'give Maya more lines');
  assert.ok(count(more.series) > count(s) + 2, 'Maya got more lines');
  assert.equal(reviseSeries(s, answers('Horror', 2), 'make it 3 episodes').series.episodes.length, 3);
  assert.equal(reviseSeries(s, answers('Horror', 2), 'blah blah').applied.length, 0);
});

test('revisions understand other languages', () => {
  const cases = { es: 'hazlo más terrorífico', fr: 'rends-le plus flippant', de: 'mach es gruseliger', pt: 'deixa mais assustador', ja: 'もっと怖くして', ko: '더 무섭게 해 줘', zh: '再吓人一点', yue: '整驚啲' };
  for (const [lang, ins] of Object.entries(cases)) {
    const s = writeSeries(answers('Horror', 1, lang));
    const r = reviseSeries(s, answers('Horror', 1, lang), ins);
    assert.equal(r.applied.length, 1, `${lang}: ${ins}`);
    assert.equal(r.applied[0], pack(lang).ops.scarier);
  }
});

test('cast added after the script becomes a character with lines; sequels draft', () => {
  const s = writeSeries(answers('Comedy', 2));
  const ch = addCastCharacter(s, { castId: 'c9', name: 'Theo' }, 'en');
  assert.equal(ch.castId, 'c9');
  assert.ok(s.episodes.some((e) => [...e.coldOpen, ...e.acts.flat()].some((x) => x.dialogue.some((d) => d.character === 'Theo'))));
  const ep = draftNextEpisode(s, 'Theo opens a bakery that only sells cursed croissants', 'Ava', 'en');
  assert.equal(ep.number, 3);
});

test('originality + public figure guardrails', () => {
  assert.equal(checkOriginality('a Star Wars movie with my friends').ok, false);
  assert.equal(checkOriginality('a space rebellion with my friends').ok, true);
  assert.equal(checkPublicFigures('starring Taylor Swift').ok, false);
  assert.equal(checkPublicFigures('starring Maya').ok, true);
});

test('Director: thin ideas get a follow-up; 3 optional questions then writing; answers in the project language', () => {
  const thin = { lang: 'en', genre: 'Horror', idea: 'a scary movie', episodes: 2 };
  beginDirecting(thin, []);
  assert.equal(thin.interview.stage, 'idea');
  for (const lang of LANG_CODES) {
    const P = pack(lang);
    const p = { lang, genre: 'Horror', idea: lang === 'en' || !['ja', 'ko', 'zh', 'yue'].includes(lang) ? 'my friends get trapped in a lighthouse at night' : '友達が夜の灯台に閉じ込められて明かりが勝手につく', episodes: 2 };
    beginDirecting(p, [{ id: 'c1', name: 'Maya' }]);
    assert.equal(p.interview.stage, 'qSetting', lang);
    assert.equal(p.interview.messages.at(-1).text, P.director.qSetting);
    answerDirector(p, P.settings.Horror[0]);
    assert.ok(p.answers.settingTags.includes('lighthouse'));
    answerDirector(p, P.director.youDecide);
    const r = answerDirector(p, P.pacing.Horror[1]);
    assert.equal(r.ready, true, lang);
  }
  const g = { lang: 'en', genre: 'Horror', idea: 'my friends get trapped in a lighthouse at night', episodes: 1 };
  beginDirecting(g, []);
  assert.equal(answerDirector(g, pack('en').director.generateNow).ready, true, 'Generate now skips the questions');
});

test('thin-idea check works for spaced and CJK languages', () => {
  assert.equal(isThin('a scary movie', 'en'), true);
  assert.equal(isThin('my friends get trapped in a lighthouse', 'en'), false);
  assert.equal(isThin('怖い映画', 'ja'), true);
  assert.equal(isThin('友達が夜の灯台に閉じ込められる話', 'ja'), false);
});

test('procedural animation art: 3 parallax layers, valid SVG, multilingual motif detection', () => {
  for (const g of CATEGORIES) {
    const l = proceduralLayers({ prompt: 'A lighthouse on a cliff at night | night exterior lighthouse sea fog', genre: g, seed: 's' });
    for (const k of ['bg', 'mid', 'fg']) {
      assert.match(l[k], /^<svg[\s\S]*<\/svg>$/);
      assert.ok(!l[k].includes('undefined') && !l[k].includes('NaN'), `${g} ${k}`);
    }
    assert.match(proceduralArt({ prompt: 'x', genre: g, seed: 's' }), /^<svg/);
  }
  assert.equal(detect('灯台の夜', 'Horror').motif, 'lighthouse');
  assert.equal(detect('un faro abandonado', 'Horror').motif, 'lighthouse');
  assert.equal(detect('저택에 비가 내린다', 'Mystery').motif, 'mansion');
  assert.equal(detect('Close on Maya’s face', 'Drama').close, true);
});
