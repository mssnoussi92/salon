// The rows of the rail over Salon's own categories (US-72 PR 3c; ADR-0024 §2) and their names. Pure.
import { describe, expect, it, vi } from 'vitest';
import { COUNTRY_IDS, SALON_GROUPS, salonCategoryOf, THEMES_OF } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { browseEn } from '../browse/messages.en.ts';
import { browseFr } from '../browse/messages.fr.ts';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import { group, MONDAY } from './grouped.test-support.ts';
import {
  entryIdOf,
  FAVOURITES_ROW,
  genreNamed,
  isInRest,
  LISTS_AT_ONCE,
  salonRows,
  TO_PROVIDER,
} from './salon-rail.ts';
import { entry, railOf } from './salon.test-support.ts';
import { salonName } from './salon-words.ts';

const RAIL = railOf([
  entry('live/ar/general', 1, undefined, ['eg', 'ma']),
  entry('live/ar/sport', 2),
  entry('live/fr/news', 3),
  entry('live/all/adult', 4),
]);
const rail = () => {
  if (RAIL.s !== 'ready') throw new Error('not ready');
  return RAIL.rail;
};
const ids = (open: string | null, withFavourites = false): string[] =>
  salonRows(rail(), open, withFavourites).map(({ id }) => id);

describe('the rows', () => {
  it('the entries, the adult one after the languages, and last the way to the providers’ list', () => {
    expect(ids(null)).toEqual([
      'live/ar/general',
      'live/ar/sport',
      'live/fr/news',
      'live/all/adult',
      TO_PROVIDER.id,
    ]);
    expect(ids(null, true)[0]).toBe(FAVOURITES_ROW.id);
  });

  it('the countries stand under the entry that is open, by itself or by one of them', () => {
    const open = ids('live/ar/general');
    expect(open.slice(0, 4)).toEqual([
      'live/ar/general',
      'live/ar/general/eg',
      'live/ar/general/ma',
      'live/ar/sport',
    ]);
    expect(ids('live/ar/general/ma')).toEqual(open);
    expect(entryIdOf('live/ar/general/ma')).toBe('live/ar/general');
  });

  it('the genres counted under a year, while it or one of them is open', () => {
    const state = railOf([entry('movie/all/2026', 1), entry('movie/fr/comedy', 2)]);
    if (state.s !== 'ready') throw new Error('not ready');
    const { rail: films } = state;
    const known = new Map([
      [
        'movie/all/2026',
        [
          { by: { by: 'theme', id: 'action' }, lists: null },
          { by: { by: 'theme', id: 'drama' }, lists: null },
        ] as const,
      ],
    ]);
    const rows = (open: string) => salonRows(films, open, false, known);
    const open = rows('movie/all/2026');
    expect(open.map(({ id }) => id)).toEqual([
      'movie/all/2026',
      'movie/all/2026/action',
      'movie/all/2026/drama',
      'movie/fr/comedy',
      TO_PROVIDER.id,
    ]);
    expect(rows('movie/all/2026/drama')).toEqual(open);
    expect(rows('movie/all/2026/drama')[1]).toBe(open[1]);
    expect(rows('movie/fr/comedy')).toHaveLength(3);
  });

  it('a genre is known by its row’s ID, under a year alone', () => {
    expect(genreNamed('movie/all/2026/action')?.by).toEqual({ by: 'theme', id: 'action' });
    expect(genreNamed('movie/all/2026/news')).toBeUndefined();
    expect(genreNamed('movie/all/2026')).toBeUndefined();
    expect(genreNamed('movie/ar/action/eg')).toBeUndefined();
  });

  it('a row that didn’t change is the same object: nothing is drawn again', () => {
    const open = salonRows(rail(), 'live/ar/general', true);
    expect(salonRows(rail(), 'live/ar/general/eg', true).every((row, i) => row === open[i])).toBe(
      true,
    );
  });

  it('without an entry there is no row at all, not even the last one', () => {
    const empty = railOf([]);
    expect(empty.s === 'ready' && salonRows(empty.rail, null, false)).toEqual([]);
  });
});

describe('the lists under “Others”', () => {
  const others = (count: number, countries: readonly ('eg' | 'ma')[] = []) => {
    const base = entry('live/ar/other', 1, [MONDAY], []);
    const lists = Array.from({ length: count }, (_, i) => ({
      by: { by: 'list', key: `ar|${String(i)}` } as const,
      lists: { ...group(`List ${String(i)}`, i + 1, [MONDAY]), key: `ar|${String(i)}` },
    }));
    // The first lists name a country each: a row for it, with that list.
    const named = countries.map((id, i) => ({
      by: { by: 'country', id } as const,
      lists: { ...group(`List ${String(i)}`, i + 1, [MONDAY]), key: `live/ar/other/${id}` },
    }));
    const state = railOf([{ ...base, narrowBy: [...named, ...lists] }]);
    if (state.s !== 'ready') throw new Error('not ready');
    return (open: string, allOf?: string) =>
      salonRows(state.rail, open, false, undefined, allOf)
        .slice(1, -1)
        .map(({ id }) => id.replace('live/ar/other/', ''));
  };

  it('a country’s list isn’t there twice', () => {
    expect(others(4, ['eg', 'ma'])('live/ar/other')).toEqual(['eg', 'ma', 'ar|2', 'ar|3']);
    expect(others(2, ['eg', 'ma'])('live/ar/other')).toEqual(['eg', 'ma']);
  });

  it('a few, then one row for the rest: all of them once asked, or with one of the rest open', () => {
    const rows = others(30, ['eg', 'ma']);
    const few = rows('live/ar/other');
    expect(few).toHaveLength(2 + LISTS_AT_ONCE + 1);
    expect(few[few.length - 1]).toBe(':all');
    expect(rows('live/ar/other/ar|3')).toEqual(few);
    const all = rows('live/ar/other', 'live/ar/other');
    expect(all).toHaveLength(30);
    expect(all).not.toContain(':all');
    expect(rows('live/ar/other/ar|29')).toEqual(all);
  });

  it('one more than a few is that one, not a row for it', () => {
    expect(others(LISTS_AT_ONCE + 1)('live/ar/other')).toHaveLength(LISTS_AT_ONCE + 1);
    expect(others(LISTS_AT_ONCE + 2)('live/ar/other')).toHaveLength(LISTS_AT_ONCE + 1);
    expect(isInRest(FAVOURITES_ROW)).toBe(false);
  });
});

describe('the names', () => {
  const t =
    (messages: Record<string, unknown>) =>
    (key: MessageKey): string =>
      String(messages[key]);
  const name = (id: string, country?: 'eg', inRail = false, messages: object = liveEn): string => {
    const category = salonCategoryOf(id);
    if (category === undefined) throw new Error(id);
    return salonName(category, country && { by: 'country', id: country })(
      t(messages as Record<string, unknown>) as Translator['t'],
      inRail,
    );
  };

  it('a language and a theme; a country alone under its entry, whole over the channels', () => {
    expect(name('live/ar/sport')).toBe('Arabic · Sport');
    expect(name('live/ar/sport', undefined, false, liveFr)).toBe('Arabe · Sport');
    expect(name('live/all/adult')).toBe('Adult');
    expect(name('live/ar/general', 'eg', true)).toBe('Egypt');
    expect(name('live/ar/general', 'eg')).toBe('Arabic · General · Egypt');
  });

  it('a language that is not said is short in the rail, so that the theme stays in sight', () => {
    expect(name('live/unsaid/sport', undefined, true, liveFr)).toBe('Sans langue · Sport');
    expect(name('live/unsaid/sport', undefined, false, liveFr)).toBe('Langue non indiquée · Sport');
  });

  it('every language, theme and country that Live TV can have has its words', () => {
    const themes = [
      ...['general', 'news', 'sport', 'cinema', 'kids', 'documentary', 'music', 'religion'],
      ...['events', 'other'],
    ];
    for (const messages of [liveEn, liveFr] as Record<string, unknown>[]) {
      for (const group of SALON_GROUPS.filter((each) => each !== 'all')) {
        expect(messages[`live.salon.group.${group}`], group).toBeTypeOf('string');
      }
      for (const theme of themes) {
        expect(messages[`live.salon.theme.${theme}`], theme).toBeTypeOf('string');
      }
      for (const country of COUNTRY_IDS) {
        expect(messages[`live.salon.country.${country}`], country).toBeTypeOf('string');
      }
    }
  });

  it.each(['movie', 'series'] as const)('every theme of %s has its words', (kind) => {
    const both: readonly object[] = [
      { ...liveEn, ...browseEn },
      { ...liveFr, ...browseFr },
    ];
    for (const messages of both) {
      for (const theme of THEMES_OF[kind]) {
        expect(name(`${kind}/ar/${theme}`, undefined, false, messages)).not.toContain('undefined');
      }
    }
  });

  it('“all kinds” of a language’s films is short in the rail, where the whole name is cut', () => {
    const general = (messages: object, inRail: boolean): string =>
      name('movie/fr/general', undefined, inRail, {
        ...messages,
        ...(messages === liveFr ? browseFr : browseEn),
      });
    expect(general(liveFr, true)).toBe('Français · Tout');
    expect(general(liveEn, true)).toBe('French · All');
    expect(general(liveFr, false)).toBe('Français · Tous genres');
  });

  it('a genre under a year: alone in the rail, whole over the films', () => {
    const year = salonCategoryOf('movie/all/2026');
    if (year === undefined) throw new Error('no year');
    const said = salonName(year, { by: 'theme', id: 'action' });
    const words = ((key: MessageKey, arg?: string) => {
      const message = (browseFr as Record<string, unknown>)[key];
      return typeof message === 'function'
        ? (message as (of?: string) => string)(arg)
        : String(message);
    }) as Translator['t'];
    expect(said(words, true)).toBe('Action');
    expect(said(words, false)).toBe('Films 2026 · Action');
  });

  it('a year of films is said by its number', () => {
    const year = salonCategoryOf('movie/all/2026');
    const say = vi.fn(() => 'Films 2026');
    expect(year && salonName(year)(say, true)).toBe('Films 2026');
    expect(say).toHaveBeenCalledExactlyOnceWith('browse.salon.year', '2026');
  });
});
