// A detail page's categories (US-29a, US-39): read once in the background and stopped when the page
// closes; the item's tags and every chip from them, once both are known, and from its own name at
// once (US-29b). Placeholders only.
import type { Cached } from '@salon/core/app';
import type { Category, ItemSummary } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { cached, categories, deferred, fakeCatalogue } from '../browse/test-support.tsx';
import { settle } from '../player/test-support.tsx';
import { itemLanguages, readCategories } from './categories.ts';
import { chosenFilm } from './test-support.tsx';

const tagged = (id: string, langTags: Category['langTags']): Category => ({
  ...categories(1)[0]!,
  id,
  name: `Category ${id}`,
  langTags,
});

describe('readCategories', () => {
  it('reads the section’s categories in the background, once, and stops when the page closes', () => {
    const catalogue = fakeCatalogue();
    const read = readCategories(catalogue, 'series');
    expect(catalogue.categories).toHaveBeenCalledExactlyOnceWith('series', {
      priority: 'background',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    const signal = catalogue.categories.mock.calls[0]?.[1]?.signal;
    read.stop();
    expect(signal?.aborted).toBe(true);
  });

  it('holds them once read; an answer after the page closed, or a failure, leaves null', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValueOnce(cached([tagged('100', ['fr'])]));
    const read = readCategories(catalogue, 'movie');
    expect(read.categories.get()).toBeNull();
    await settle();
    expect(read.categories.get()?.map((c) => c.id)).toEqual(['100']);

    const late = deferred<Cached<Category[]>>();
    catalogue.categories.mockReturnValueOnce(late.promise);
    const closed = readCategories(catalogue, 'movie');
    closed.stop();
    late.resolve(cached([tagged('100', ['fr'])]));
    await settle();
    expect(closed.categories.get()).toBeNull();

    catalogue.categories.mockRejectedValueOnce(new Error('offline'));
    const failed = readCategories(catalogue, 'movie');
    await settle();
    expect(failed.categories.get()).toBeNull();
    expect(readCategories(undefined, 'movie').categories.get()).toBeNull();
  });
});

describe('itemLanguages', () => {
  it('the union of the item’s categories’ tags, and every chip, once both are known', () => {
    const list = writable<readonly Category[] | null>(null);
    const item = writable<ItemSummary | null>(null);
    const languages = itemLanguages(list, item);
    expect(languages.tags.get()).toEqual([]);
    expect(languages.chips.get()).toEqual([]);
    item.set(chosenFilm('42', { categoryIds: ['100', '101'] }));
    expect(languages.chips.get()).toEqual([]);
    list.set([
      tagged('100', ['sub', 'fr']),
      tagged('101', ['ar', 'dub-ar']),
      tagged('102', ['en']),
    ]);
    expect(languages.tags.get()).toEqual(['sub', 'fr', 'ar', 'dub-ar']);
    // Every chip on the page (05 §4.18), Dub AR over AR.
    expect(languages.chips.get()).toEqual(['FR', 'SUB', 'DUB_AR']);
  });

  it('with the marks of its own name, which don’t wait for the categories (US-29b)', () => {
    const list = writable<readonly Category[] | null>(null);
    const item = writable<ItemSummary | null>(
      chosenFilm('42', { name: 'Film 42 [مترجم] 4K', categoryIds: ['100'] }),
    );
    const languages = itemLanguages(list, item);
    expect(languages.chips.get()).toEqual(['SUB']);
    list.set([tagged('100', ['fr', 'sub'])]);
    expect(languages.tags.get()).toEqual(['fr', 'sub']);
    expect(languages.chips.get()).toEqual(['FR', 'SUB']);
  });
});
