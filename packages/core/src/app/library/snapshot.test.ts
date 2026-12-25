// What a library record keeps of an item, and the adult category rule (CORE-11b). Placeholders
// only.
import { describe, expect, it } from 'vitest';
import { itemKeyOf, type Category, type ItemKey, type ItemSummary } from '../../domain/index.ts';
import { LIBRARY } from './library.test-support.ts';
import { itemOfRecord } from './record-item.ts';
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
  it('keeps the title, clean and raw, the picture, the year, the container and the categories', () => {
    expect(itemSnapshotOf(film)).toEqual({
      title: 'Example Film',
      name: 'FR | Example Film (2020)',
      image: 'http://img.example/42.jpg',
      year: 2020,
      container: 'mkv',
      categoryIds: ['10', '11'],
    });
  });

  it('keeps a raw name only where the title is another text, and only of a film or a series', () => {
    const { name, ...rest } = film;
    expect(itemSnapshotOf({ ...film, title: name })).not.toHaveProperty('name');
    expect(itemSnapshotOf({ ...film, title: '' })).toMatchObject({ title: name });
    expect(itemSnapshotOf({ ...film, title: '' })).not.toHaveProperty('name');
    expect(itemSnapshotOf({ ...rest, kind: 'series', name })).toHaveProperty('name', name);
    for (const kind of ['live', 'episode'] as const) {
      expect(itemSnapshotOf({ ...film, kind })).not.toHaveProperty('name');
    }
  });

  it('adds what the screen knows: tags, duration, series, a better picture, the wide one, adult', () => {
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
        backdrop: 'http://img.example/wide.jpg',
        adult: true,
      }),
    ).toEqual({
      title: 'Example',
      image: 'http://img.example/still.jpg',
      backdrop: 'http://img.example/wide.jpg',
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

describe('itemOfRecord (US-25 AC3)', () => {
  it('gives back what the snapshot keeps, the raw name too: what a row shows and plays', () => {
    expect(itemOfRecord(librarySnapshotOf(LIBRARY, film))).toEqual({
      kind: 'movie',
      id: '42',
      name: 'FR | Example Film (2020)',
      title: 'Example Film',
      year: 2020,
      image: 'http://img.example/42.jpg',
      categoryIds: ['10', '11'],
      container: 'mkv',
    });
    const channel: ItemSummary = {
      kind: 'live',
      id: 'a|b',
      name: 'FR: Example TV',
      title: 'FR: Example TV',
      num: 12,
      adult: true,
      categoryIds: ['1'],
    };
    expect(itemOfRecord(librarySnapshotOf(LIBRARY, channel))).toEqual(channel);
  });

  it('an old record without its details still shows; a damaged key gives none', () => {
    const itemKey = itemKeyOf(LIBRARY, 'live', '5');
    const record = {
      itemKey,
      libraryKey: LIBRARY,
      kind: 'live',
      snapshot: { title: 'Example' },
    } as const;
    expect(itemOfRecord(record)).toEqual({
      kind: 'live',
      id: '5',
      name: 'Example',
      title: 'Example',
      categoryIds: [],
    });
    expect(itemOfRecord({ ...record, itemKey: 'damaged' as ItemKey })).toBeNull();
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
