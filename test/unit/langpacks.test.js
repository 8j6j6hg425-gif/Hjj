// Every Director language pack must mirror the English pack exactly: same keys,
// same array lengths (scene-art tags are index-aligned), same placeholders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import en from '../../server/director/lang/en.js';
import { rawPack, LANG_CODES } from '../../server/director/lang/index.js';

const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');

function compare(a, b, path, errs) {
  if (a instanceof RegExp) { if (!(b instanceof RegExp)) errs.push(`${path}: expected RegExp`); return; }
  if (Array.isArray(a)) {
    if (!Array.isArray(b)) return errs.push(`${path}: expected array`);
    if (a.length !== b.length) errs.push(`${path}: length ${b.length} ≠ ${a.length}`);
    a.forEach((x, i) => b[i] !== undefined && compare(x, b[i], `${path}[${i}]`, errs));
    return;
  }
  if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object') return errs.push(`${path}: expected object`);
    for (const k of Object.keys(a)) {
      if (!(k in b)) errs.push(`${path}.${k}: missing`);
      else compare(a[k], b[k], `${path}.${k}`, errs);
    }
    return;
  }
  if (typeof a === 'string' && path.includes('.kw.')) return; // keyword lists are free-form
  if (typeof a === 'string' && ph(a) !== ph(b)) errs.push(`${path}: placeholders ${ph(b)} ≠ ${ph(a)}`);
}

for (const lang of LANG_CODES.filter((l) => l !== 'en')) {
  test(`language pack ${lang} mirrors en`, () => {
    const errs = [];
    const p = rawPack(lang);
    const { kw, ...rest } = en;
    compare(rest, p, lang, errs);
    for (const k of ['scene', 'rename', 'setting', 'twist', 'title']) if (!(p.kw?.[k] instanceof RegExp)) errs.push(`${lang}.kw.${k}: missing RegExp`);
    for (const k of ['scarier', 'funnier', 'darker', 'romantic', 'action', 'moreLines', 'newTake', 'episodes']) if (!Array.isArray(p.kw?.[k]) || !p.kw[k].length) errs.push(`${lang}.kw.${k}: missing list`);
    assert.deepEqual(errs, []);
  });
}
