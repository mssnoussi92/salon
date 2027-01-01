// Where the titles of a list were made, by its name (US-74; ADR-0024 §1.1, "The fallback";
// docs/briefs/CMP-08.md K9). Names of languages, countries and themes only, never a real list's.
import { describe, expect, it } from 'vitest';
import type { LangTag } from '../catalogue.ts';
import { classifyCategory, CONTENT_LANGUAGE_RULES } from '../language/index.ts';
import { LIST_PLACES, originAmong, originOfList } from './list-origin.ts';

/** `ar: egypt`; empty when the name says nothing. */
const said = (name: string, kind: 'movie' | 'series' = 'movie'): string => {
  const { groups, places } = originOfList(name, kind);
  return [groups.join(' '), places.join(' ')].filter((text) => text !== '').join(': ');
};
/** The same names, each with what it says: to compare with what it should. */
const read = (names: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.keys(names).map((name) => [name, said(name)]));

describe('a list (K9)', () => {
  it('says Arabic, French and English as its language tags do', () => {
    const names = {
      'AR | ACTION': 'ar',
      'FR | ACTION': 'fr',
      'EN | ACTION': 'en',
      'MULTI | FR | EN': 'fr en',
      'DE | ACTION': 'other',
      ACTION: '',
    };
    expect(read(names)).toEqual(names);
    expect(said('Ramadan 2026', 'series')).toBe('ar');
  });

  it('says Turkish, Asian, Indian and Spanish, whatever language one watches it in', () => {
    const names = {
      'TR | ACTION': 'turkish',
      'AR | Turkish': 'turkish',
      'FR | Turkish': 'turkish',
      'مسلسلات تركية': 'turkish',
      'مسلسلات كورية': 'asian',
      'AS | Drama': 'asian',
      'EN | Anime': 'asian',
      'AR | Bollywood': 'indian',
      'أفلام هندية': 'indian',
      'FR | Latino': 'spanish',
      'FR | Italian': 'other',
      'AR | هوليوود': 'en',
    };
    expect(read(names)).toEqual(names);
  });

  it('says by a country where its films are from, and which Arab one', () => {
    const names = {
      'Films Egypt': 'ar: egypt',
      'AR | أفلام مصرية': 'ar: egypt',
      'TN | ACTION': 'ar: tunisia',
      'أفلام خليجية': 'ar: gulf',
      'KSA | ACTION': 'ar: gulf',
      'مسلسلات سورية ولبنانية': 'ar: levant',
      'MA | ACTION': 'ar: elsewhere',
      'Films USA': 'en',
      'Films France': 'fr',
      'AR | Korea': 'asian',
    };
    expect(read(names)).toEqual(names);
  });

  it('is never Arabic when it is subtitled, dubbed or foreign (OD-34), nor French with subtitles', () => {
    const names = {
      'AR | Subtitled': '',
      'أفلام مترجمة': '',
      'أفلام مدبلجة': '',
      'AR | DUB AR': '',
      'AR | Foreign': '',
      'أفلام أجنبية': '',
      'FR | VOSTFR': '',
      'EN | Arabic Sub': 'en',
      'مسلسلات تركية مدبلجة': 'turkish',
    };
    expect(read(names)).toEqual(names);
  });
});

describe('the lists of a title, and its own name (K9)', () => {
  const among = (names: readonly string[], ...tags: LangTag[]) => {
    const { groups, places } = originAmong(
      names.map((name) => originOfList(name, 'movie')),
      tags,
    );
    return [...groups, ...places].join(' ');
  };

  it('two lists that say two groups: in both, each once and in the one order', () => {
    expect(among(['EN | ACTION', 'AR | Egyptian', 'AR | ACTION'], 'ar', 'en')).toBe('ar en egypt');
  });

  it('its name counts when no list says a group', () => {
    expect(among(['ACTION'], 'fr')).toBe('fr');
    expect(among([], 'ar')).toBe('ar');
    expect(among(['EN | ACTION'], 'fr', 'en')).toBe('en');
    expect(among(['ACTION'], 'other')).toBe('');
    expect(among([])).toBe('');
  });

  it('one list that says subtitled, dubbed or foreign, or its name, keeps it out of Arabic', () => {
    expect(among(['AR | Egyptian', 'AR | Subtitled'], 'ar', 'sub')).toBe('');
    expect(among(['AR | ACTION'], 'ar', 'dub-ar')).toBe('');
    expect(among(['AR | ACTION', 'أفلام أجنبية'], 'ar')).toBe('');
    expect(among(['أفلام أجنبية'], 'ar')).toBe('');
    expect(among(['FR | ACTION', 'EN | ACTION'], 'fr', 'en', 'sub')).toBe('en');
  });
});

it('every place of its tables is one that the language rules give', () => {
  const known = new Set(
    Object.values(CONTENT_LANGUAGE_RULES.categories.places)
      .flat()
      .concat('AS')
      .flatMap((line) => line.split(/[;,] ?/))
      .flatMap((text) => [...text.split(' '), text])
      .flatMap((text) => classifyCategory(`${text} | X`, 'live', CONTENT_LANGUAGE_RULES).places),
  );
  expect(
    Object.values(LIST_PLACES)
      .flat()
      .filter((place) => !known.has(place)),
  ).toEqual([]);
});
