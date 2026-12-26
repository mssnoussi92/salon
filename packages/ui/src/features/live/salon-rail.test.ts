// The rows of the rail over Salon's own categories (US-72 PR 3c; ADR-0024 §2) and their names. Pure.
import { describe, expect, it, vi } from 'vitest';
import { COUNTRY_IDS, SALON_GROUPS, salonCategoryOf, THEMES_OF } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { browseEn } from '../browse/messages.en.ts';
import { browseFr } from '../browse/messages.fr.ts';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import { entryIdOf, FAVOURITES_ROW, salonRows, TO_PROVIDER } from './salon-rail.ts';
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

describe('the names', () => {
  const t =
    (messages: Record<string, unknown>) =>
    (key: MessageKey): string =>
      String(messages[key]);
  const name = (id: string, country?: 'eg', inRail = false, messages: object = liveEn): string => {
    const category = salonCategoryOf(id);
    if (category === undefined) throw new Error(id);
    return salonName(category, country)(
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

  it('a year of films is said by its number', () => {
    const year = salonCategoryOf('movie/all/2026');
    const say = vi.fn(() => 'Films 2026');
    expect(year && salonName(year)(say, true)).toBe('Films 2026');
    expect(say).toHaveBeenCalledExactlyOnceWith('browse.salon.year', '2026');
  });
});
