// The films beside the one on screen (US-70 AC2, AC4, AC7, AC8; ./films.ts): the grid handed over,
// or the film's own category in the provider's order without what Movies hides, read once and in
// the background; the ends, which don't wrap; where each film starts. A stand-in catalogue, a
// manual Clock. Placeholders only.
import { listWith, type ContentLanguageService, type LibraryService } from '@salon/core/app';
import { appError, AppFailure, type Category, type ItemSummary } from '@salon/core/domain';
import { writable, type PlayContext } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { cached, categories, fakeCatalogue, fakeLanguages } from '../browse/test-support.tsx';
import { createFilms, EDGE_MS } from './films.ts';
import { contextOf, filmContextOf, filmList, manualClock } from './test-support.tsx';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

function setUp(
  start: PlayContext,
  options: {
    readonly categories?: readonly Category[];
    readonly items?: readonly ItemSummary[] | AppFailure;
    readonly languages?: ContentLanguageService;
    readonly resume?: Readonly<Record<string, number>>;
    readonly durations?: Readonly<Record<string, number>>;
  } = {},
) {
  const clock = manualClock();
  const film = writable(start);
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...(options.categories ?? categories(2))]));
  const { items } = options;
  if (items instanceof AppFailure) catalogue.items.mockRejectedValue(items);
  else catalogue.items.mockResolvedValue(cached([...(items ?? [])]));
  const idOf = (key: string): string => key.slice(key.lastIndexOf('|') + 1);
  const library = {
    resumeAt: (key: string) => options.resume?.[idOf(key)],
    progressOf: (key: string) => {
      const durationSec = options.durations?.[idOf(key)];
      return durationSec === undefined ? undefined : { durationSec };
    },
  } as unknown as LibraryService;
  const { languages } = options;
  const films = createFilms({
    clock,
    film,
    catalogue,
    languages,
    libraryOf: () => library,
    listWith,
  });
  const beside = (): (string | undefined)[] => {
    const { previous, next } = films.beside.get();
    return [previous?.item.id, next?.item.id];
  };
  return { films, film, clock, catalogue, beside };
}

describe('the list handed over with the film', () => {
  it('its neighbours in the grid’s order, each with the list, and nothing is read', async () => {
    const [one, two, three] = filmList(3);
    // As a grid sorted and filtered another way hands it over.
    const grid = [three, one, two].filter((item) => item !== undefined);
    const { films, film, catalogue, beside } = setUp(filmContextOf(grid, 1));
    expect(beside()).toEqual(['703', '702']);
    expect(films.listed()).toBe(true);
    const next = films.step(1);
    expect(next?.item.id).toBe('702');
    expect(next?.zapList?.index).toBe(2);
    if (next !== null) film.set(next);
    expect(beside()).toEqual(['701', undefined]);
    films.read();
    await settle();
    expect(catalogue.categories).not.toHaveBeenCalled();
  });

  it('one film alone, or a list the film isn’t in: none', () => {
    expect(setUp(filmContextOf(filmList(1), 0)).films.listed()).toBe(false);
    const wrong = filmContextOf(filmList(3), 0);
    const other = filmList(3)[2];
    if (other === undefined) throw new Error('no film');
    const zapList = wrong.zapList ?? { listId: '', entries: [], index: 0 };
    const { films, beside } = setUp({ ...contextOf(other), zapList });
    expect(films.listed()).toBe(false);
    expect(beside()).toEqual([undefined, undefined]);
  });
});

describe('the ends (AC7)', () => {
  it('no wrap: nothing to step to, and the edge is said for 2 s', () => {
    const { films, clock, beside } = setUp(filmContextOf(filmList(2), 0));
    expect(beside()).toEqual([undefined, '702']);
    expect(films.step(-1)).toBeNull();
    expect(films.edge.get()).toBe('first');
    clock.advance(EDGE_MS - 1);
    expect(films.edge.get()).toBe('first');
    // Pressed again: 2 s from there.
    films.step(-1);
    clock.advance(EDGE_MS - 1);
    expect(films.edge.get()).toBe('first');
    clock.advance(1);
    expect(films.edge.get()).toBeNull();
  });

  it('a step the other way takes the words away', () => {
    const { films, clock } = setUp(filmContextOf(filmList(2), 1));
    films.step(1);
    expect(films.edge.get()).toBe('last');
    expect(films.step(-1)?.item.id).toBe('701');
    expect(films.edge.get()).toBeNull();
    expect(clock.pending()).toBe(0);
  });
});

describe('a film from outside its grid: its own category (AC2)', () => {
  const [one, two, three] = filmList(3) as [ItemSummary, ItemSummary, ItemSummary];

  it('read once the film plays, one category in the background, in the provider’s order', async () => {
    const { films, catalogue, beside } = setUp(contextOf(two), { items: [three, two, one] });
    expect(films.listed()).toBe(false);
    expect(catalogue.categories).not.toHaveBeenCalled();
    films.read();
    films.read();
    await settle();
    expect(beside()).toEqual(['703', '701']);
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith(
      'movie',
      '100',
      expect.objectContaining({ priority: 'background' }),
    );
  });

  it('a film stepped to keeps that list: nothing is read again', async () => {
    const { films, film, catalogue, beside } = setUp(contextOf(one), { items: [one, two, three] });
    films.read();
    await settle();
    const next = films.step(1);
    if (next !== null) film.set(next);
    films.read();
    await settle();
    expect(beside()).toEqual(['701', '703']);
    expect(catalogue.items).toHaveBeenCalledOnce();
  });

  it('a copy of it that was chosen stands in its place, and each film names its account (CORE-20)', async () => {
    const { films, film, catalogue, beside } = setUp(contextOf(two), { items: [one, two, three] });
    const own = contextOf(two).accountId;
    const copy: PlayContext = {
      ...contextOf({ ...two, id: '9', categoryIds: ['555'] }),
      accountId: 'another' as typeof own,
    };
    // The film itself didn't start: the copy is the first to play.
    film.set(copy);
    films.read();
    await settle();
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('movie', '100', expect.anything());
    expect(beside()).toEqual(['701', '703']);
    const next = films.step(1);
    expect(next).toMatchObject({ accountId: own, item: three });
    if (next !== null) film.set(next);
    expect(films.step(-1)).toMatchObject({ accountId: copy.accountId, item: copy.item });
  });

  it('its first category that Movies shows', async () => {
    const both = { ...two, categoryIds: ['100', '101'] };
    const { films, catalogue } = setUp(contextOf(both), {
      items: [both, three],
      languages: fakeLanguages(['100']),
    });
    films.read();
    await settle();
    expect(catalogue.items).toHaveBeenCalledWith('movie', '101', expect.anything());
    expect(films.listed()).toBe(true);
  });

  it('a hidden category, or no category at all: none, and nothing is loaded', async () => {
    const hidden = setUp(contextOf(two), { items: [one, two], languages: fakeLanguages(['100']) });
    hidden.films.read();
    await settle();
    expect(hidden.catalogue.items).not.toHaveBeenCalled();
    expect(hidden.films.listed()).toBe(false);
    const nowhere = setUp(contextOf({ ...two, categoryIds: [] }), { items: [one, two] });
    nowhere.films.read();
    await settle();
    expect(nowhere.catalogue.categories).not.toHaveBeenCalled();
    expect(nowhere.films.listed()).toBe(false);
  });

  it('a film Movies hides isn’t in it, and one that is itself hidden has no list (US-49 AC1)', async () => {
    const adult = { ...three, adult: true };
    const languages = {
      ...fakeLanguages(),
      isRecordVisible: (_kind: unknown, item: { readonly adult?: boolean }) => item.adult !== true,
    } as unknown as ContentLanguageService;
    const shown = setUp(contextOf(one), { items: [one, adult, two], languages });
    shown.films.read();
    await settle();
    expect(shown.beside()).toEqual([undefined, '702']);
    const itself = setUp(contextOf(adult), { items: [one, adult, two], languages });
    itself.films.read();
    await settle();
    expect(itself.films.listed()).toBe(false);
  });

  it('too big for this device, or not loaded: none (AC8)', async () => {
    const { films, beside } = setUp(contextOf(two), {
      items: new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category')),
    });
    films.read();
    await settle();
    expect(films.listed()).toBe(false);
    expect(beside()).toEqual([undefined, undefined]);
  });

  it('closed while the category loads: the read stops, and nothing comes of it', async () => {
    const { films, catalogue, beside } = setUp(contextOf(two), { items: [one, two] });
    films.read();
    films.dispose();
    await settle();
    expect(catalogue.items).not.toHaveBeenCalled();
    expect(beside()).toEqual([undefined, undefined]);
  });
});

describe('where a film starts (AC4), and what the library knows of it', () => {
  it('where it was left, else its start, whatever place its context held', () => {
    const { films } = setUp(filmContextOf(filmList(2), 0), {
      resume: { '702': 750 },
      durations: { '702': 6420 },
    });
    const [first, second] = [0, 1].map((i) => filmContextOf(filmList(2), i));
    if (first === undefined || second === undefined) throw new Error('no film');
    expect(films.resumed(second).startAtSec).toBe(750);
    expect(films.resumed({ ...first, startAtSec: 90 })).not.toHaveProperty('startAtSec');
    expect(films.factsOf(second)).toEqual({ atSec: 750, durationSec: 6420 });
    expect(films.factsOf(first)).toEqual({});
  });

  it('without a library, from the start', () => {
    const start = filmContextOf(filmList(2), 0);
    const films = createFilms({
      clock: manualClock(),
      film: writable(start),
      catalogue: undefined,
      languages: undefined,
      libraryOf: () => undefined,
      listWith: undefined,
    });
    expect(films.resumed(start)).not.toHaveProperty('startAtSec');
    const read = vi.fn(() => films.read());
    expect(read).not.toThrow();
  });
});
