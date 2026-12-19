import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCategory, classifySection, normalise } from '../lib/classifier.mjs';
import { topLevelSpans, measureList, catKey, countExtensions } from '../lib/lists.mjs';

// Placeholder names only (ADR-0001): they carry the rule words of ADR-0019, nothing else.

test('normalise: Arabic forms, diacritics, Latin accents, punctuation', () => {
  assert.equal(normalise('[مُترجَم]'), 'مترجم');
  assert.equal(normalise('أفلام فرنسية'), 'افلام فرنسيه');
  assert.equal(normalise('Français | Œuvre'), 'francais oeuvre');
  assert.equal(normalise('٢٠١٩'), '2019');
});

test('rule kinds in ADR-0019 order', () => {
  const c = (n, s = 'vod') => classifyCategory(n, s);
  // markers consume their words
  assert.deepEqual(c('Example Films English Sub'), {
    tags: ['sub'],
    rules: ['marker:sub:english-sub'],
  });
  assert.deepEqual(c('[AR-DUB] Example Films'), {
    tags: ['dub-ar'],
    rules: ['marker:dub-ar:ar-dub'],
  });
  assert.deepEqual(c('[مترجم] Example Films').tags, ['sub']);
  assert.deepEqual(c('VOSTFR Example').tags, ['sub']);
  // prefixes
  assert.deepEqual(c('FR | Example'), { tags: ['fr'], rules: ['prefix:FR'] });
  assert.deepEqual(c('DE: Example').rules, ['prefix:other']);
  assert.deepEqual(c('VIP | Example').tags, []); // not a language code
  // language words, each part of a bilingual name on its own
  assert.deepEqual(c('French Movies | أفلام فرنسية'), { tags: ['fr'], rules: ['word:fr'] });
  assert.deepEqual(c('Turkish Example Films').tags, ['other']);
  // countries: live only, and only when no prefix or language word matched
  assert.deepEqual(c('Tunisia تونس', 'live'), { tags: ['ar'], rules: ['country:ar'] });
  assert.deepEqual(c('Tunisia تونس', 'vod').tags, []);
  assert.deepEqual(c('FR | France', 'live').rules, ['prefix:FR']);
  // Arabic script alone is never a signal
  assert.deepEqual(c('مسلسلات').tags, []);
});

test('classifySection returns counts only', () => {
  const r = classifySection(['FR | Example', 'Example', 'Germany', 'Example English Sub'], 'live');
  assert.equal(r.categories, 4);
  assert.equal(r.notSure, 1);
  assert.equal(r.onlyOther, 1);
  assert.equal(r.shownWithAllFourOn, 3);
  assert.deepEqual(r.byRuleKind, { marker: 1, prefix: 1, word: 0, country: 1 });
  assert.ok(!JSON.stringify(r).includes('Example'));
});

test('topLevelSpans finds raw item boundaries, including strings with brackets and escapes', () => {
  const text = ' [ {"a":"x,]}"} , {"b":[1,2,{"c":"\\"}"}]},"s" ,7 ] ';
  const spans = topLevelSpans(text);
  assert.deepEqual(
    spans.map(([s, e]) => text.slice(s, e)),
    ['{"a":"x,]}"}', '{"b":[1,2,{"c":"\\"}"}]}', '"s"', '7'],
  );
  assert.deepEqual(topLevelSpans('[]'), []);
  assert.equal(topLevelSpans('{"a":1}'), null);
  assert.equal(topLevelSpans('[1,2'), null);
});

test('measureList: bytes per category equal the size of a category_id response', () => {
  const items = [
    { stream_id: 1, name: 'Example ا', category_id: '10' },
    { stream_id: 2, name: 'Example 2', category_id: '10' },
    { stream_id: 3, name: 'Example 3', category_id: '11', category_ids: [11, 12] },
    { stream_id: 4, name: 'Example 4', category_id: null },
  ];
  const text = JSON.stringify(items);
  const m = measureList(text, items);
  const cat10 = JSON.stringify(items.filter((x) => x.category_id === '10'));
  assert.equal(m.perCategory['10'].bytes, Buffer.byteLength(cat10));
  assert.equal(m.perCategory['10'].items, 2);
  assert.equal(m.perCategory['(none)'].items, 1);
  assert.equal(m.summary.items, 4);
  assert.equal(m.summary.itemsWithoutCategory, 1);
  assert.equal(m.summary.itemsInSeveralCategories, 1);
  assert.equal(m.summary.largestByItems.categoryId, '10');
  assert.equal(m.summary.bytesMethod, 'raw item spans');
  assert.ok(!JSON.stringify(m).includes('Example'));
});

test('catKey and countExtensions keep only safe short values', () => {
  assert.equal(catKey(12), '12');
  assert.equal(catKey('000123456789'), '000123456789');
  assert.equal(catKey(''), '(none)');
  assert.equal(catKey(null), '(none)');
  // digits only: a text slug could be a category name; never a prototype key
  for (const v of [
    'a b/c',
    'news-hd',
    'Sports_1',
    '__proto__',
    'constructor',
    '1234567890123',
    '-1',
    '1.5',
  ])
    assert.equal(catKey(v), '(other)', v);
  assert.deepEqual(
    countExtensions([
      { container_extension: 'MP4' },
      { container_extension: 'mkv' },
      { container_extension: 'weird.ext' },
      {},
    ]),
    { mp4: 1, mkv: 1, other: 1, '(none)': 1 },
  );
});

test('measureList: a slug or "__proto__" category id is counted as (other), never as a key', () => {
  const items = [
    { stream_id: 1, category_id: '7' },
    { stream_id: 2, category_id: '__proto__' },
    { stream_id: 3, category_id: 'sports-hd' },
  ];
  const m = measureList(JSON.stringify(items), items);
  assert.equal(Object.getPrototypeOf(m.perCategory), null);
  assert.deepEqual(Object.keys(m.perCategory).sort(), ['(other)', '7']);
  assert.equal(m.perCategory['(other)'].items, 2);
  assert.equal(m.summary.itemsWithUnusualCategoryId, 2);
  assert.equal(m.summary.categoriesWithItems, 1);
  assert.ok(!JSON.stringify(m).includes('sports') && !JSON.stringify(m).includes('proto'));
});
