// The words of a title as TMDB may write them (CMP-08, K15 to K17; docs/briefs/CMP-08.md §3.1). Every
// title is invented.
import { foldWords, type SmartKind } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { bareOf, closeKeyOf, hasOneSpelling, saysEnough, steadyOf } from './title-words.ts';

const bare = (title: string, kind: SmartKind = 'series') => {
  const { words, part } = bareOf(foldWords(title), kind);
  return part === 1 ? words.join(' ') : [words.join(' '), part];
};

describe('the bare name', () => {
  it.each([
    ['مسلسل منارة الضباب', 'مناره الضباب'],
    ['برنامج منارة الضباب كامل', 'مناره الضباب'],
    ['منارة الضباب الموسم الثاني عشر', 'مناره الضباب'],
    ['منارة الضباب موسم 3', 'مناره الضباب'],
    ['منارة الضباب م2', 'مناره الضباب'],
    ['منارة الضباب الجزء الأول', 'مناره الضباب'],
    ['منارة الضباب ٣', 'مناره الضباب'],
    ['The Brumeval Files Saison 2', 'the brumeval files'],
    ['The Brumeval Files S01', 'the brumeval files'],
    // A number may be of its name, in Latin letters, and a word alone is the name.
    ['Brumeval 2', 'brumeval 2'],
    ['الموسم الثاني', 'الموسم الثاني'],
    ['مسلسل', 'مسلسل'],
    ['منارة الموسم', 'مناره الموسم'],
  ])('of a series: %s → %s', (title, expected) => {
    expect(bare(title)).toBe(expected);
  });

  it.each<[string, string | [string, number]]>([
    ['فيلم منارة الضباب', 'مناره الضباب'],
    ['مسرحية منارة الضباب', 'مناره الضباب'],
    ['منارة الضباب الجزء الأول', 'مناره الضباب'],
    ['منارة الضباب الجزء الثاني', ['مناره الضباب', 2]],
    ['منارة الضباب ج3', ['مناره الضباب', 3]],
    ['منارة الضباب 2', ['مناره الضباب', 2]],
    // A film's own words: no list adds them.
    ['منارة الضباب الجزء الأخير', 'مناره الضباب الجزء الاخير'],
    ['منارة الضباب الموسم الثاني', 'مناره الضباب الموسم الثاني'],
    ['Brumeval Part 2', 'brumeval part 2'],
    ['The Last Season 2', 'the last season 2'],
  ])('of a film: %s → %s', (title, expected) => {
    expect(bare(title, 'movie')).toEqual(expected);
  });
});

describe('one name in several spellings', () => {
  const key = (title: string) => closeKeyOf(foldWords(title), 'movie');

  it.each([
    ['منارة الضباب', 'المناره ضباب'],
    ['عبد العزيز والبحر', 'عبدالعزيز و البحر'],
    ['عبد الله', 'عبدالله'],
    ['رؤية المساء', 'روية المسا'],
    ['ڤيلا الشاطئ', 'فيلا الشاطي'],
    ['منارة الضباب الجزء الثاني', 'منارة الضباب ٢'],
  ])('%s, %s', (one, other) => {
    expect(key(one)).toBe(key(other));
  });

  it('a word more, another part, or another word is another name', () => {
    const all = ['منارة الضباب', 'منارة الضباب 2', 'منارة الضباب البعيد', 'منارة الضبان', 'الله'];
    expect(new Set([...all, 'له'].map(key)).size).toBe(all.length + 1);
  });

  it('Latin words stay words, with their spaces', () => {
    expect(key('Fog over Brumeval')).toBe('fog over brumeval');
    expect(key('Fogover Brumeval')).not.toBe(key('Fog over Brumeval'));
  });
});

it.each([
  ['منارة الضباب', 'الضباب'],
  ['أسرار البيت القديم', 'البيت القديم'],
  ['عبدالله والذئب', 'عبدالل'],
  ['أسرار الميناء', 'المينا'],
  ['في القصر', 'القصر'],
  // No start of them says enough.
  ['أمل', undefined],
  ['مؤامرة', undefined],
  ['ابن الأصول', undefined],
])('%s is looked for once more by %s', (title, expected) => {
  expect(hasOneSpelling(title)).toBe(false);
  expect(steadyOf(title)).toBe(expected);
});

it('a name that everybody writes alike is looked for once', () => {
  expect(['بيت القصيد', 'زعتر الجبل'].map(hasOneSpelling)).toEqual([true, true]);
});

it.each([
  ['Fog over Brumeval', true],
  ['منارة الضباب', true],
  ['اب وام', true],
  ['Brumeval', false],
  ['The Fog', false],
  ['Brumeval 2', false],
  ['1917 1918', false],
  ['Brumeval Brumeval', false],
  ['في البيت', false],
  ['It is', false],
])('whether “%s” says which film it is: %s', (title, expected) => {
  expect(saysEnough(foldWords(title))).toBe(expected);
});
