// What a library record keeps of an item, and the adult category rule (CORE-11b). Placeholders
// only.
import { describe, expect, it } from 'vitest';
import { itemKeyOf, type Category, type ItemSummary } from '../../domain/index.ts';
import { LIBRARY } from './library.test-support.ts';
import { adultCategoryRule, itemSnapshotOf, librarySnapshotOf } from './snapshot.ts';

const film: ItemSummary = {
  kind: 'movie',
  id: '42',
  name: 'FR | Example Film (2020)',
  title: 'Example Film',
  year: 2020,
  image: 'http://img.example/42.jpg',
  rating: 7,
  addedAt: 1,
  categoryIds: ['10', '11'],
  container: 'mkv',
};

describe('itemSnapshotOf (US-16 AC4, AC5)', () => {
  it('keeps the clean title, the picture, the year, the container and the categories', () => {
    expect(itemSnapshotOf(film)).toEqual({
      title: 'Example Film',
      image: 'http://img.example/42.jpg',
      year: 2020,
      container: 'mkv',
      categoryIds: ['10', '11'],
    });
  });

  it('adds what the screen knows: tags, duration, series, a better picture, adult', () => {
    const episode: ItemSummary = {
      kind: 'episode',
      id: '7',
      name: 'Example',
      title: '',
      categoryIds: [],
    };
    expect(
      itemSnapshotOf(episode, {
        langTags: ['ar', 'sub'],
        durationSec: 2400,
        seriesId: '3',
        categoryIds: ['20'],
        image: 'http://img.example/still.jpg',
        adult: true,
      }),
    ).toEqual({
      title: 'Example',
      image: 'http://img.example/still.jpg',
      seriesId: '3',
      durationSec: 2400,
      categoryIds: ['20'],
      langTags: ['ar', 'sub'],
      adult: true,
    });
  });

  it('a live channel keeps its number; an adult item stays adult', () => {
    const channel: ItemSummary = {
      kind: 'live',
      id: '5',
      name: 'Example TV',
      title: 'Example TV',
      num: 12,
      adult: true,
      categoryIds: ['1'],
    };
    expect(itemSnapshotOf(channel)).toEqual({
      title: 'Example TV',
      num: 12,
      categoryIds: ['1'],
      adult: true,
    });
  });
});

describe('librarySnapshotOf (LIB-05)', () => {
  it('keys the item by host, kind and ID', () => {
    const made = librarySnapshotOf(LIBRARY, film, { langTags: ['fr'] });
    expect(made).toEqual({
      itemKey: itemKeyOf(LIBRARY, 'movie', '42'),
      libraryKey: LIBRARY,
      kind: 'movie',
      snapshot: itemSnapshotOf(film, { langTags: ['fr'] }),
    });
    expect(made.snapshot.langTags).toEqual(['fr']);
  });
});

describe('adultCategoryRule (US-49 AC1; CORE-09a)', () => {
  const cat = (name: string, adult = false): Pick<Category, 'adult' | 'name'> => ({ name, adult });

  it('the panel’s flag, or a whole word of the keyword list', () => {
    const isAdult = adultCategoryRule();
    expect(isAdult(cat('Example', true))).toBe(true);
    expect(isAdult(cat('Example XXX'))).toBe(true);
    expect(isAdult(cat('Example 18+'))).toBe(true);
    expect(isAdult(cat('Example Films'))).toBe(false);
    expect(isAdult(cat('Example Adultery'))).toBe(false);
  });

  it('takes the household’s own list', () => {
    const isAdult = adultCategoryRule(['example night']);
    expect(isAdult(cat('Example Night | FR'))).toBe(true);
    expect(isAdult(cat('Example XXX'))).toBe(false);
  });
});
