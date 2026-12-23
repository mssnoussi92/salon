// The ☆ Favourite switch's model (US-39 AC1; LIB-01), over the real LibraryService (CORE-11b) and
// a store in memory: the star from the badge index, a press that adds or removes at once with the
// item's saved details (its categories' language tags and adult flag, a film's duration), the
// toasts, a failed save put back, and nothing done before the item is known. The categories come
// from the page's own read (categories.ts). Placeholders only.
import { itemKeyOf, type Category, type ItemSummary } from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { describe, expect, it, vi, type Mock } from 'vitest';
import type { AppContext, Overlays } from '../../shell/types.ts';
import {
  ACCOUNT,
  cached,
  categories,
  fakeCatalogue,
  favouriteOf,
  testLibrary,
  type TestLibrary,
} from '../browse/test-support.tsx';
import { settle } from '../player/test-support.tsx';
import { readCategories } from './categories.ts';
import { categoryExtras, createFavourite, type FavouriteDeps } from './favourite.ts';
import type { DetailAccount } from './types.ts';
import { chosenFilm } from './test-support.tsx';

const tagged = (id: string, extra: Partial<Category> = {}): Category => ({
  ...categories(1)[0]!,
  id,
  name: `Category ${id}`,
  ...extra,
});

interface Setup {
  readonly library: TestLibrary | null;
  readonly toast: Mock<Overlays['showToast']>;
  readonly item: WritableStore<ItemSummary | null>;
  readonly active: WritableStore<DetailAccount | null>;
  readonly favourite: ReturnType<typeof createFavourite>;
}

function setUp(
  o: {
    readonly library?: TestLibrary | null;
    readonly item?: ItemSummary | null;
    readonly categories?: readonly Category[];
    readonly extras?: FavouriteDeps['extras'];
  } = {},
): Setup {
  const library = o.library === undefined ? testLibrary() : o.library;
  const catalogue = fakeCatalogue();
  if (o.categories !== undefined) catalogue.categories.mockResolvedValue(cached([...o.categories]));
  const toast = vi.fn<Overlays['showToast']>(() => () => undefined);
  const ctx = {
    services: {
      catalogue,
      ...(library === null ? {} : { library: library.service }),
    },
    overlays: { showToast: toast },
    i18n: { translator: writable({ t: (key: string) => key }) },
  } as unknown as AppContext;
  const item = writable<ItemSummary | null>(o.item === undefined ? chosenFilm('42') : o.item);
  const active = writable<DetailAccount | null>(ACCOUNT);
  const favourite = createFavourite(ctx, {
    kind: 'movie',
    id: '42',
    active,
    item,
    categories: readCategories(catalogue, 'movie').categories,
    ...(o.extras === undefined ? {} : { extras: o.extras }),
  });
  return { library, toast, item, active, favourite };
}

const KEY = itemKeyOf(ACCOUNT.libraryKey, 'movie', '42');

describe('categoryExtras', () => {
  it('joins the language tags of the item’s categories and marks an adult one', () => {
    const list = [
      tagged('100', { langTags: ['fr', 'sub'] }),
      tagged('101', { langTags: ['ar'] }),
      tagged('102', { langTags: ['sub', 'en'], adult: true }),
    ];
    expect(categoryExtras(list, chosenFilm('42', { categoryIds: ['100', '102'] }))).toEqual({
      langTags: ['fr', 'sub', 'en'],
      adult: true,
    });
    expect(categoryExtras(list, chosenFilm('42', { categoryIds: ['101'] }))).toEqual({
      langTags: ['ar'],
    });
  });

  it('gives nothing while the categories aren’t known, or for a category not in the list', () => {
    expect(categoryExtras(null, chosenFilm('42'))).toEqual({});
    expect(
      categoryExtras(
        [tagged('100', { langTags: ['fr'] })],
        chosenFilm('42', { categoryIds: ['9'] }),
      ),
    ).toEqual({});
  });
});

describe('the marks of the item’s own name (US-29b)', () => {
  const subtitled = (name: string) => chosenFilm('42', { name, categoryIds: ['100'] });

  it('join the tags of its categories', () => {
    const list = [tagged('100', { langTags: ['fr'] })];
    expect(categoryExtras(list, subtitled('Film 42 [مترجم] 4K'))).toEqual({
      langTags: ['fr', 'sub'],
    });
    expect(categoryExtras(list, subtitled('FR - Film 42'))).toEqual({ langTags: ['fr'] });
  });

  it('aren’t saved alone: the visibility rule would read them as the category’s', async () => {
    const list = [tagged('100')];
    // "TR - ": another language, in a category the classifier isn't sure of, which is shown.
    expect(categoryExtras(list, subtitled('TR - Film 42'))).toEqual({});
    const { favourite, library } = setUp({ categories: list, item: subtitled('TR - Film 42') });
    await settle();
    favourite.toggle();
    await settle();
    const saved = library?.stored.get(KEY)?.snapshot;
    expect(saved).toMatchObject({ title: 'Film 42', name: 'TR - Film 42' });
    expect(saved).not.toHaveProperty('langTags');
  });
});

describe('the switch', () => {
  it('reads the star from the badge index, for the active host', async () => {
    const library = testLibrary({ favourites: [favouriteOf(chosenFilm('42'), 1)] });
    const { favourite, active } = setUp({ library });
    await library.service.ready();
    expect(favourite.available).toBe(true);
    expect(favourite.on.get()).toBe(true);
    active.set(null);
    expect(favourite.on.get()).toBe(false);
  });

  it('adds the film with its saved details, then removes it; each press says so', async () => {
    const { favourite, library, toast } = setUp({
      categories: [tagged('100', { langTags: ['fr'] })],
      extras: () => ({ durationSec: 6120 }),
    });
    await settle(); // the categories, read in the background
    expect(favourite.on.get()).toBe(false);
    expect(favourite.toggle()).toBe(true);
    await settle();
    expect(favourite.on.get()).toBe(true);
    expect(library?.service.favourites.movie.get().map((f) => f.itemKey)).toEqual([KEY]);
    expect(library?.stored.get(KEY)?.snapshot).toEqual({
      title: 'Film 42',
      image: 'http://images.example/poster/42.jpg',
      year: 2021,
      durationSec: 6120,
      container: 'mp4',
      categoryIds: ['100'],
      langTags: ['fr'],
    });
    expect(toast).toHaveBeenLastCalledWith({ text: 'movie.favourite.added' });
    expect(favourite.toggle()).toBe(true);
    await settle();
    expect(favourite.on.get()).toBe(false);
    expect(library?.stored.has(KEY)).toBe(false);
    expect(toast).toHaveBeenLastCalledWith({ text: 'movie.favourite.removed' });
  });

  it('shows one toast at a time: a second press takes the first one away', async () => {
    const { favourite, toast } = setUp();
    const first = vi.fn();
    toast.mockReturnValueOnce(first);
    favourite.toggle();
    await settle();
    expect(first).not.toHaveBeenCalled();
    favourite.toggle();
    await settle();
    expect(first).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('marks a film of an adult category, so the rows hide it with adult categories (PAR-02)', async () => {
    const { favourite, library } = setUp({ categories: [tagged('100', { adult: true })] });
    await settle();
    favourite.toggle();
    await settle();
    expect(library?.stored.get(KEY)?.snapshot.adult).toBe(true);
  });

  it('saves without the tags while the categories are still being read', async () => {
    // The stand-in catalogue never answers unless told to.
    const { favourite, library } = setUp();
    favourite.toggle();
    await settle();
    expect(library?.stored.get(KEY)?.snapshot).not.toHaveProperty('langTags');
  });

  it('puts the star back and says so when the device couldn’t save it', async () => {
    const { favourite, library, toast } = setUp();
    library?.failWrites(true);
    favourite.toggle();
    await settle();
    expect(favourite.on.get()).toBe(false);
    expect(library?.service.favourites.movie.get()).toEqual([]);
    expect(toast).toHaveBeenLastCalledWith({ text: 'movie.favourite.failed' });
  });

  it('does nothing before the film is known, or with no account', async () => {
    const { favourite, item, active, library, toast } = setUp({ item: null });
    expect(favourite.toggle()).toBe(false);
    item.set(chosenFilm('42'));
    active.set(null);
    expect(favourite.toggle()).toBe(false);
    await settle();
    expect(library?.stored.size).toBe(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it('is not offered without a library', () => {
    const { favourite } = setUp({ library: null });
    expect(favourite.available).toBe(false);
    expect(favourite.on.get()).toBe(false);
    expect(favourite.toggle()).toBe(false);
  });
});
