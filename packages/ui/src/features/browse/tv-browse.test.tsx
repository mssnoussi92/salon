// Movies and Series as the TV draws them (UI-21; 05 §3.2, §4.7), in the real shell, header, focus engine
// and virtualiser: the stage, the painted posters and their names, the wall's words with the focus, a
// poster with no picture, how far a film is, and who gets it. Placeholders only: made-up IDs and names.
import type { BadgeIndex, LibraryBadge } from '@salon/core/app';
import { itemKeyOf, type ItemKey, type ItemSummary } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawing, installDom, type Dom } from '../../virtual/test-support.tsx';
import { loadRace } from '../../virtual/virtual-view.tsx';
import { SLOW_MS } from '../live/live-view.ts';
import { isolate } from '../../i18n/bidi.ts';
import { MOVIES, SERIES } from './index.ts';
import {
  ACCOUNT,
  cached,
  categories,
  deferred,
  fakeCatalogue,
  fakeLibrary,
  film,
  films,
  seriesList,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type BrowseOptions,
  type FakeCatalogue,
} from './test-support.tsx';
import { viewOf } from './views.ts';

const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

function lists(list: readonly ItemSummary[] = films(40)): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached([...list]));
  return catalogue;
}

const onTv = (options: BrowseOptions = {}): Promise<Browse> =>
  startBrowse({ uiMode: 'tv', catalogue: lists(), ...options });

const stage = (b: Browse, part: string): HTMLElement | null =>
  b.host.querySelector<HTMLElement>(`[data-stage='${part}']`);
const wall = (b: Browse): string[] =>
  [...(stage(b, 'words')?.querySelectorAll('p') ?? [])].map((p) => p.textContent ?? '');
const heading = (b: Browse): string | undefined => b.heading();
const name = (b: Browse, index: number): string | null | undefined =>
  b
    .posters()
    .find((poster) => poster.dataset['focusIndex'] === String(index))
    ?.getAttribute('aria-label');

describe('who gets it', () => {
  it('the TV’s layout chosen in Settings, and the desktop’s again: the category stays (US-15)', async () => {
    // The first test of the file: nothing has loaded the TV's look, so it is the screen that asks for it.
    expect(viewOf('tv').views.get()).toBeNull();
    const b = await startBrowse({ catalogue: lists(), uiMode: 'desktop' });
    b.press('left');
    b.press('down');
    b.press('ok');
    b.press('ok', 'up');
    await settle();
    expect(b.focused()).toContain('101');
    const choose = async (mode: 'tv' | 'desktop'): Promise<void> => {
      await b.open('/settings');
      sync(() => void b.shell.context.ui.choose(mode).catch(() => undefined));
      await settle();
      sync(() => b.shell.context.navigation.back());
      await settle();
    };
    await choose('tv');
    await vi.waitFor(() => expect(viewOf('tv').views.get()).not.toBeNull());
    await settle();
    expect(stage(b, 'words')).not.toBeNull();
    expect([heading(b), b.focused()]).toEqual(['Category 2 · 40 films', 'grid-101-provider']);
    await choose('desktop');
    expect(stage(b, 'words')).toBeNull();
    expect([heading(b), b.focused()]).toEqual(['Category 2 · 40 films', 'grid-101-provider']);
  });

  it('a TV: its words on the frame, and posters named by what they are', async () => {
    const b = await onTv();
    expect(stage(b, 'words')).not.toBeNull();
    expect(document.documentElement.dataset['light']).toBe('films');
    expect(b.posters().length).toBeGreaterThan(11);
    expect(name(b, 0)).toContain('Film 1');
  });

  it('Series have their own light', async () => {
    const catalogue = lists(seriesList(12));
    const b = await onTv({ catalogue, sections: [SERIES] });
    expect(document.documentElement.dataset['light']).toBe('series');
    expect(name(b, 0)).toContain('Series 1');
  });

  it.each(['desktop', 'touch'] as const)('not the %s layout', async (uiMode) => {
    const b = await startBrowse({ catalogue: lists(), uiMode });
    expect(stage(b, 'words')).toBeNull();
    expect(b.posters().length).toBeGreaterThan(0);
  });
});

describe('the rail opens the category the remote rests on (05 §5.3 rule 5)', () => {
  /** The categories whose titles were asked for since the last look. */
  const opened = ({ catalogue }: Browse): string[] => {
    const ids = catalogue.items.mock.calls.map(([, id]) => id);
    catalogue.items.mockClear();
    return ids;
  };

  const inRail = async (options?: BrowseOptions): Promise<Browse> => {
    const b = await onTv(options);
    b.press('left');
    expect(b.focused()).toBe('rail');
    return b;
  };

  it.each([
    ['Movies', MOVIES],
    ['Series', SERIES],
  ])('%s: 300 ms after the key is up, 1 s after a step without one', async (_name, section) => {
    const b = await inRail({ sections: [section] });
    opened(b);
    b.press('down');
    sync(() => b.clock.advance(999));
    expect(opened(b)).toEqual([]);
    b.press('down', 'up');
    sync(() => b.clock.advance(299));
    expect(opened(b)).toEqual([]);
    sync(() => b.clock.advance(1));
    expect(opened(b)).toEqual(['101']);
    b.press('down');
    sync(() => b.clock.advance(1_000));
    expect(opened(b)).toEqual(['102']);
    b.press('down', 'up');
    sync(() => b.clock.advance(1_000));
    expect(opened(b)).toEqual([]);
  });

  it('stepping at the remote’s pace: one and a half times that, from the key-up', async () => {
    const b = await inRail();
    opened(b);
    b.press('down');
    b.press('down', 'up');
    sync(() => b.clock.advance(280));
    b.press('down');
    b.press('down', 'up');
    sync(() => b.clock.advance(419));
    expect(opened(b)).toEqual([]);
    sync(() => b.clock.advance(1));
    expect(opened(b)).toEqual(['102']);
  });

  it('Right before it has opened: it opens at once, and the focus goes into its wall', async () => {
    const b = await inRail();
    b.press('down');
    b.press('down', 'up');
    opened(b);
    b.press('right');
    b.press('right', 'up');
    expect(opened(b)).toEqual(['101']);
    await settle();
    expect(b.focused()).toContain('101');
    expect(b.index()).toBe(0);
  });

  it('Right while it is still loading: into its wall when it comes', async () => {
    const b = await inRail();
    const wait = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    b.catalogue.items.mockReturnValue(wait.promise);
    b.press('down');
    b.press('down', 'up');
    sync(() => b.clock.advance(300));
    b.press('right');
    b.press('right', 'repeat');
    expect(b.focused()).toBe('rail');
    wait.resolve(cached(films(40)));
    await settle();
    expect(b.focused()).toContain('101');
    expect(b.index()).toBe(0);
  });

  it('Right once it is slow: to its Cancel; Up from there is the top line', async () => {
    const b = await inRail();
    b.catalogue.items.mockReturnValue(deferred<never>().promise);
    b.press('down');
    b.press('down', 'up');
    sync(() => b.clock.advance(300));
    sync(() => b.clock.advance(SLOW_MS));
    b.press('right');
    expect(b.focused()).toBe('cancel');
    b.press('up');
    expect(b.engine.focused.get()?.id).toBe('header/tab.movies');
  });
});

describe('the posters and the wall', () => {
  it('the focus opens on the first poster; Up from there is the top line, Down comes back', async () => {
    const b = await onTv();
    expect([b.focused(), b.index()]).toEqual(['grid-100-provider', 0]);
    b.press('right');
    b.press('up');
    expect(b.engine.focused.get()?.id).toBe('header/tab.movies');
    b.press('down');
    expect([b.focused(), b.index()]).toEqual(['grid-100-provider', 1]);
  });

  it('coming back to the screen: on the poster left there', async () => {
    const b = await onTv({ root: '/home' });
    await b.open('/movies');
    for (const key of ['down', 'down', 'right'] as const) b.press(key);
    expect(b.index()).toBe(13);
    await b.open('/home');
    await b.open('/movies');
    expect([b.focused(), b.index()]).toEqual(['grid-100-provider', 13]);
    expect(wall(b)[0]).toBe('Film 14');
  });

  it('with the remote on the categories: the open one and how many films; before them, what loads', async () => {
    const wait = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    const catalogue = lists();
    catalogue.items.mockReturnValue(wait.promise);
    const b = await onTv({ catalogue });
    expect(b.focused()).toBe('rail');
    expect(wall(b)).toEqual(['Category 1', '']);
    sync(() => b.clock.advance(500));
    expect(wall(b)).toEqual(['Category 1', `Loading ${isolate('Category 1')}…`]);
    wait.resolve(cached(films(40)));
    await settle();
    expect(b.focused()).toBe('grid-100-provider');
    b.press('left');
    expect(wall(b)).toEqual(['Category 1', '40 films']);
  });

  it('in the grid the wall says the focused film, its year and its rating, with the key', async () => {
    const list = [film('1', { year: 2024, rating: 7.66 }), ...films(20, 2)];
    const b = await onTv({ catalogue: lists(list) });
    expect(b.index()).toBe(0);
    expect(wall(b)[0]).toBe('Film 1');
    expect(wall(b)[1]).toContain('2024');
    expect(wall(b)[1]).toContain('7.7');
    b.press('right');
    expect(wall(b)).toEqual(['Film 2', '']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(name(b, 1));
    expect(name(b, 0)).toContain('2024');
  });

  it('a film with no picture has its title on the ornament; the frame’s copy too, unread', async () => {
    const b = await onTv();
    const poster = b.posters().find((p) => p.dataset['focusIndex'] === '0');
    expect(poster?.textContent).toContain('Film 1');
    const copies = [...b.host.querySelectorAll('main [aria-hidden="true"] [data-part="poster"]')];
    expect(copies).toHaveLength(1);
    expect(copies[0]?.textContent).toContain('Film 1');
    // No Tab stop in what a screen reader isn't told of.
    expect(
      b.host.querySelectorAll('main [aria-hidden="true"] button:not([tabindex="-1"])'),
    ).toHaveLength(0);
  });

  it('films with no picture: a poster used again has the title of its own film', async () => {
    const b = await onTv({ catalogue: lists(films(90)) });
    for (let row = 1; row < 15; row += 1) {
      b.press('down');
      expect(b.index()).toBe(row * 6);
      // Those in a line that waits to be used again are hidden, and empty.
      const drawn = b.posters().filter((poster) => poster.closest('[hidden]') === null);
      expect(drawn.length).toBeGreaterThan(11);
      for (const poster of drawn) {
        const own = `Film ${String(Number(poster.dataset['focusIndex']) + 1)}`;
        expect([own, poster.textContent]).toEqual([own, own]);
      }
      expect(b.host.querySelector('[data-part="grown"]')?.textContent).toBe(
        `Film ${String(row * 6 + 1)}`,
      );
    }
  });

  it('the next category’s posters, made of the last one’s, are what they would be made new', async () => {
    const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'movie', id);
    const badges = new Map(
      films(40).map((item, i): [ReturnType<typeof key>, LibraryBadge] => [
        key(item.id),
        i % 2 === 0
          ? { fav: true, progress: 'watched' }
          : { fav: false, progress: 'inProgress', pct: 0.4 },
      ]),
    );
    const image = (n: string): string => `http://provider.example:8080/${n}.png`;
    const last = films(40).map((item, i) => ({
      ...item,
      year: 2020,
      name: `|FR| ${item.name}`,
      ...(i % 3 === 0 ? {} : { image: image(item.id) }),
    }));
    const next = films(30, 201).map((item, i) =>
      i % 2 === 0 ? { ...item, image: image(item.id) } : item,
    );
    const drawn = async (before: typeof last): Promise<readonly unknown[]> => {
      const catalogue = lists();
      catalogue.items.mockImplementation((_kind, id) =>
        Promise.resolve(cached(id === '100' ? before : next)),
      );
      const b = await onTv({ catalogue, library: fakeLibrary(badges) });
      const look = async (): Promise<void> => {
        sync(() => b.clock.advance(1_000));
        await settle();
        b.host
          .querySelectorAll('main img[src]')
          .forEach((img) => img.dispatchEvent(new Event('load')));
        sync(() => dom.frames());
      };
      await look();
      const old = b.posters();
      const rail = `${(b.engine.focused.get()?.id ?? '').split('/')[0] ?? ''}/rail`;
      sync(() => b.engine.focus(rail, { index: 1 }));
      b.press('right');
      await look();
      expect([b.focused(), b.index()]).toEqual([expect.stringContaining('101'), 0]);
      const wall = document.activeElement?.closest('ul');
      const posters = [...(wall?.querySelectorAll('li:not([hidden])') ?? [])];
      const place = (li: Element): number => Number(li.getAttribute('aria-posinset'));
      return [
        old.length > 11 && posters.some((li) => old.some((poster) => li.contains(poster))),
        posters
          .sort((x, y) => place(x) - place(y))
          .map((li) => [drawing(li), li.parentElement?.getAttribute('style')]),
        [drawing(wall?.firstElementChild), drawing(wall?.lastElementChild)],
      ];
    };
    const [had, ...again] = await drawn(last);
    stopBrowses();
    const [none, ...fresh] = await drawn([]);
    expect([had, none]).toEqual([true, false]);
    expect(again).toEqual(fresh);
    expect((fresh[0] as unknown[]).length).toBeGreaterThan(11);
  });

  it('a watched film and one in progress say so in their names', async () => {
    const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'movie', id);
    const library = fakeLibrary(
      new Map([
        [key('1'), { fav: false, progress: 'watched' as const }],
        [key('2'), { fav: false, progress: 'inProgress' as const, pct: 0.4 }],
      ]),
    );
    const b = await onTv({ library });
    expect(name(b, 0)).toMatch(/watched/i);
    expect(name(b, 1)).toMatch(/progress/i);
    expect(name(b, 2)).not.toMatch(/watched|progress/i);
  });

  /** The posters on screen, by index, with what stands on each: its chips, its tick, its thread. */
  const marksOf = (b: Browse): Map<number, string> =>
    new Map(
      b
        .posters()
        .filter((poster) => poster.closest('[hidden]') === null)
        .map((poster) => [
          Number(poster.dataset['focusIndex']),
          poster.querySelector('[data-part="marks"]')?.innerHTML ?? '',
        ]),
    );

  it('a film watched while the wall is there: its tick and its name come at once', async () => {
    const badges = writable<BadgeIndex>({ get: () => NO_BADGE, size: 0 });
    const b = await onTv({ library: { ...fakeLibrary(new Map()), badges } });
    expect([marksOf(b).get(0), marksOf(b).get(1)]).toEqual(['', '']);
    const watched = itemKeyOf(ACCOUNT.libraryKey, 'movie', '1');
    sync(() =>
      badges.set({
        get: (key) => (key === watched ? { fav: false, progress: 'watched' } : NO_BADGE),
        size: 1,
      }),
    );
    sync(() => dom.frames());
    expect(marksOf(b).get(0)).not.toBe('');
    expect(marksOf(b).get(1)).toBe('');
    expect(name(b, 0)).toMatch(/watched/i);
  });

  it('a held key races past: no chip nor tick on a film it brings, all of them at rest (05 §4.7)', async () => {
    await loadRace();
    const list = films(600).map((item) => ({ ...item, name: `|FR| ${item.name}` }));
    const library = fakeLibrary(
      new Map(
        list.map(({ id }): [ItemKey, LibraryBadge] => [
          itemKeyOf(ACCOUNT.libraryKey, 'movie', id),
          { fav: false, progress: 'watched' },
        ]),
      ),
    );
    const b = await onTv({ catalogue: lists(list), library });
    expect([...marksOf(b).values()]).not.toContain('');
    b.press('down');
    for (let gone = 0; gone < 2_000; gone += 50) {
      sync(() => b.clock.advance(50));
      sync(() => dom.frames());
      b.press('down', 'repeat');
    }
    expect(b.index()).toBeGreaterThan(60);
    expect(marksOf(b).get(b.index() ?? -1)).toBe('');
    b.press('down', 'up');
    // At rest the lines get the rest one by one (virtual DESIGN.md §17).
    for (let i = 0; i < 20; i += 1) {
      sync(() => b.clock.advance(100));
      sync(() => dom.frames());
    }
    expect([...marksOf(b).values()]).not.toContain('');
  });

  it('OK opens the film', async () => {
    const b = await onTv();
    b.press('ok');
    b.press('ok', 'up');
    expect(b.writes[b.writes.length - 1]).toContain('1');
  });
});
