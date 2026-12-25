// The items of an opened category through the one visibility rule (US-49 AC1; CORE-18b), over the
// real ContentLanguageService in a page session (no library). Placeholders only.
import {
  adultCategoryRule,
  createContentLanguageService,
  type ContentLanguageService,
} from '@salon/core/app';
import { libraryKeyOf, sourceKeyOf, type Category, type ItemSummary } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { visibleItemsOf } from './visible-items.ts';

const HOST = {
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  ),
};

function languages(): ContentLanguageService {
  return createContentLanguageService({
    active: writable(HOST),
    catalogue: { categories: () => Promise.reject(new Error('not asked')) },
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    log: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
    isAdult: adultCategoryRule(),
  });
}

const category = (id: string, name: string, adult = false): Category => ({
  kind: 'movie',
  id,
  name,
  order: Number(id),
  adult,
  langTags: [],
});

const film = (id: string, categoryId: string, adult?: boolean): ItemSummary => ({
  kind: 'movie',
  id,
  name: `Example Film ${id}`,
  title: `Example Film ${id}`,
  categoryIds: [categoryId],
  ...(adult === undefined ? {} : { adult }),
});

const ACTION = category('100', 'Example Action');

describe('visibleItemsOf (US-49 AC1)', () => {
  it('gives the same list back when no item is adult and the category isn’t', () => {
    const visible = visibleItemsOf(languages(), 'movie');
    const items = [film('1', '100'), film('2', '100', false)];
    expect(visible(items, ACTION)).toBe(items);
  });

  it('hides an item marked adult in a plain category while adult categories are hidden', async () => {
    const service = languages();
    await service.ready();
    const visible = visibleItemsOf(service, 'movie');
    const items = [film('1', '100'), film('2', '100', true), film('3', '100')];
    const hidden = visible(items, ACTION);
    expect(hidden.map((item) => item.id)).toEqual(['1', '3']);
    // The same answer for the same list until the household's choices change: no new sort.
    expect(visible(items, ACTION)).toBe(hidden);
    await service.setShowAdult(true);
    expect(visible(items, ACTION)).toBe(items);
    // Off again: hidden again at once.
    await service.setShowAdult(false);
    expect(visible(items, ACTION).map((item) => item.id)).toEqual(['1', '3']);
  });

  it('leaves a favourite of another language beside one of those (US-16 AC5)', async () => {
    const service = languages();
    await service.ready();
    const foreign = { ...category('300', 'Example'), langTags: ['other'] as const };
    expect(service.visibleCategories('movie', [ACTION, foreign])).toEqual([ACTION]);
    const items = [film('1', '300'), film('2', '100', true), film('3', '100')];
    const shown = visibleItemsOf(service, 'movie')(items, category('favourites', ''));
    expect(shown.map((item) => item.id)).toEqual(['1', '3']);
  });

  it('marks the items of an adult category adult, by its flag or by a keyword in its name', async () => {
    const service = languages();
    await service.setShowAdult(true);
    const visible = visibleItemsOf(service, 'movie');
    for (const adult of [category('200', 'Example Adult'), category('201', 'Example Late', true)]) {
      const marked = film('5', adult.id, true);
      const items = [film('4', adult.id), marked];
      const shown = visible(items, adult);
      expect(shown.map((item) => [item.id, item.adult])).toEqual([
        ['4', true],
        ['5', true],
      ]);
      // An item already marked stays the same object; the list is kept for the same inputs.
      expect(shown[1]).toBe(marked);
      expect(visible(items, adult)).toBe(shown);
    }
  });

  it('without the rule (a test’s shell), shows every item, an adult category’s marked', () => {
    const visible = visibleItemsOf(undefined, 'movie');
    const items = [film('1', '100', true)];
    expect(visible(items, ACTION)).toBe(items);
    expect(visible([film('2', '200')], category('200', 'Example Adult'))[0]?.adult).toBe(true);
  });
});
