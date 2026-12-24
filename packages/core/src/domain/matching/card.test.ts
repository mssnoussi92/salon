// What a copy is joined by, on the clean-title names (CORE-20; ADR-0020 §13; DESIGN.md §2 of
// core/app/sources/cards, whose join.test.ts has the cards themselves).
import { describe, expect, it } from 'vitest';
import type { LangTag } from '../catalogue.ts';
import { NAME_CASES } from '../text/clean-title.names.ts';
import { cleanTitle } from '../text/clean-title.ts';
import { itemTitleOf } from '../text/item-title.ts';
import {
  cardMatchOf,
  copyLanguagesOf,
  nameLanguagesOf,
  titleFactsOf,
  type CardItem,
} from './card.ts';
import { compareItems } from './compare.ts';
import { itemFactsOf } from './item-facts.ts';

const film = (name: string, year?: number): CardItem => ({
  kind: 'movie',
  name,
  ...itemTitleOf(name, year),
});

describe('cardMatchOf', () => {
  it('is the kind, the clean title and the year', () => {
    expect(cardMatchOf(film('FR: Larkhollow [4K] 2021'), [])).toEqual({
      key: 'movie|larkhollow|2021',
      dated: true,
      title: 'larkhollow',
    });
    expect(cardMatchOf({ ...film('Larkhollow (2021) HDR10'), kind: 'series' }, [])?.key).toBe(
      'series|larkhollow|2021',
    );
  });

  it('is one for all the names that are shown alike, with a year', () => {
    const keys = new Map<string, string | undefined>();
    for (const { raw, given } of NAME_CASES) {
      const { title, year } = film(raw, given);
      if (year === undefined) continue;
      const shown = `${title} ${String(year)}`;
      const key = cardMatchOf(film(raw, given), [])?.key;
      expect(key, raw).toBeDefined();
      expect(key, raw).toBe(keys.get(shown) ?? key);
      keys.set(shown, key);
    }
    expect(keys.size).toBeGreaterThan(50);
  });

  it('holds the languages when nobody says the year', () => {
    expect(cardMatchOf(film('Larkhollow 4K'), ['fr'])).toEqual({
      key: 'movie|larkhollow||fr',
      dated: false,
      title: 'larkhollow',
    });
    expect(cardMatchOf(film('Larkhollow (English)'), ['fr'])?.key).toBe('movie|larkhollow||en');
  });

  it('is nothing for a name of tags, unless the list gives it a year', () => {
    expect(cardMatchOf(film('FHD'), [])).toBeNull();
    expect(cardMatchOf(film('Backup (2021)'), [])?.key).toBe('movie|backup|2021');
  });
});

describe('titleFactsOf', () => {
  const PLAIN = film('Larkhollow (2021)');
  it('reads a name as its list shows it, for the levels of a source', () => {
    const facts = titleFactsOf(film('Larkhollow [FR] (2021)'), []);
    expect(facts).toMatchObject({ key: 'larkhollow', year: 2021, langFacts: ['fr'] });
    const [here, there] = [titleFactsOf(PLAIN, ['fr']), titleFactsOf(PLAIN, ['en'])];
    if (facts === null || here === null || there === null) throw new Error('no facts');
    expect(compareItems(here, facts)).toBe('exact');
    expect(compareItems(there, facts)).toBe('differs');
    // By its raw name it is another film.
    expect(itemFactsOf(film('Larkhollow [FR] (2021)'), [])?.key).not.toBe('larkhollow');
  });

  it('is nothing for a name of tags', () => {
    expect(titleFactsOf(film('FHD'), [])).toBeNull();
  });
});

describe('the languages of a name', () => {
  it('are all those its clean title lost: the chips of one account’s grid (US-29 AC2)', () => {
    for (const { raw, given } of NAME_CASES) {
      const lost = cleanTitle(raw, given).langTags;
      expect(nameLanguagesOf(film(raw, given)), raw).toEqual(expect.arrayContaining([...lost]));
    }
  });

  it('go before its category’s; a marker joins them', () => {
    const of = (name: string, tags: readonly LangTag[]) => copyLanguagesOf(film(name), tags);
    expect(of('Larkhollow [EN] (2021)', ['fr'])).toEqual(['en']);
    expect(of('Larkhollow VOSTFR (2021)', ['fr'])).toEqual(['fr', 'sub']);
    expect(of('Larkhollow (2021)', ['ar'])).toEqual(['ar']);
  });
});
