// Where a title was made, by what the film database says (US-74; ADR-0024 §1.1; docs/briefs/CMP-08.md
// K8).
import { describe, expect, it } from 'vitest';
import {
  ARAB_PLACES,
  arabFirst,
  arabPlaceOf,
  NO_ORIGIN,
  ORIGIN_GROUPS,
  originFrom,
  originOf,
  type Origin,
} from './origins.ts';

it('the Arab countries first, a Gulf one after the others, and the rest as it came', () => {
  expect(arabFirst(['US', 'AE', 'FR', 'TN', 'EG'])).toEqual(['TN', 'EG', 'AE', 'US', 'FR']);
  expect(arabFirst(['FR', 'US', 'FR'])).toEqual(['FR', 'US']);
  expect(arabFirst([])).toEqual([]);
});

it('the orders are those of the bits in an index file (ADR-0024 §6.1): a new one goes to the end', () => {
  expect(ORIGIN_GROUPS.join(' ')).toBe('ar fr en turkish asian indian spanish other');
  expect(ARAB_PLACES.join(' ')).toBe('egypt tunisia gulf levant elsewhere');
});

describe('the group of a language (K8)', () => {
  /** The table of ADR-0024 §1.1, written a second time. */
  const TABLE = {
    ar: 'ar',
    fr: 'fr',
    en: 'en',
    turkish: 'tr',
    asian: 'ja ko zh cn th vi id ms tl jv su km lo my mn bo',
    indian: 'hi ta te ml kn bn mr pa gu or as sa ks sd ur ne si',
    spanish: 'es ca gl eu',
    other: 'it de pt fa ku he ru fi',
  };
  it.each(Object.entries(TABLE))('%s', (group, languages) => {
    for (const language of languages.split(' ')) {
      expect(originOf(language, []), language).toEqual({ groups: [group], places: [] });
      // Never by the country.
      expect(originOf(language, ['FR', 'US', 'IN']).groups, language).toEqual([group]);
    }
  });

  it('without one, the first country that the table knows, else nothing', () => {
    for (const language of ['', 'xx']) {
      expect(originOf(language, ['JP', 'FR']).groups).toEqual(['asian']);
      expect(originOf(language, ['DK', 'GB']).groups).toEqual(['en']);
      expect(originOf(language, ['TN'])).toEqual({ groups: ['ar'], places: ['tunisia'] });
      expect(originOf(language, ['DK'])).toEqual(NO_ORIGIN);
      expect(originOf(language, [])).toEqual(NO_ORIGIN);
    }
  });
});

describe('the places inside Arabic (K8)', () => {
  const placesOf = (...countries: string[]) => originOf('ar', countries).places;

  it('each country has one, and one outside the Arab world has none', () => {
    const all = 'EG TN SA AE QA KW BH OM SY LB MA DZ LY MR SD SO DJ KM IQ JO PS YE'.split(' ');
    expect(all.map((country) => placesOf(country).join())).toEqual([
      ...['egypt', 'tunisia', ...Array<string>(6).fill('gulf'), 'levant', 'levant'],
      ...Array<string>(12).fill('elsewhere'),
    ]);
    expect(arabPlaceOf('FR')).toBeUndefined();
    expect(placesOf('FR')).toEqual([]);
  });

  it('two regions are both there, and a country outside changes nothing', () => {
    expect(placesOf('EG', 'LB')).toEqual(['egypt', 'levant']);
    expect(placesOf('TN', 'FR')).toEqual(['tunisia']);
    expect(placesOf('SA', 'AE')).toEqual(['gulf']);
  });

  it('the Gulf beside another Arab country doesn’t count', () => {
    expect(placesOf('EG', 'SA')).toEqual(['egypt']);
    expect(placesOf('MA', 'QA')).toEqual(['elsewhere']);
    expect(placesOf('AE', 'US')).toEqual(['gulf']);
  });

  it('only of a title in Arabic', () => {
    expect(originOf('fr', ['TN', 'FR'])).toEqual({ groups: ['fr'], places: [] });
  });
});

it('the lists say what the film database doesn’t: all of it, or the place alone', () => {
  const lists: Origin = { groups: ['ar', 'en'], places: ['egypt'] };
  expect(originFrom(NO_ORIGIN, lists)).toEqual(lists);
  expect(originFrom(originOf('ar', ['FR']), lists)).toEqual({ groups: ['ar'], places: ['egypt'] });
  expect(originFrom(originOf('ar', ['LB']), lists)).toEqual({ groups: ['ar'], places: ['levant'] });
  expect(originFrom(originOf('ko', []), lists)).toEqual({ groups: ['asian'], places: [] });
});
