// Home on the phone, the Fold and the laptop (UI-14; 05 §2.16, §2.17, §4.5, §5.4) in the real shell,
// frames, focus engine and kit: what stands on the page and in which order, the slot's keys, the wall,
// the window without a picture or with a channel, the evening's rows and what is asked for them, an
// empty Home, a library that is slow, and French. Its layout is page.browser.test.tsx's; its cards' menu
// is continue.test.tsx's. Placeholders only.
import type { Programme } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import { homeEn } from './messages.en.ts';
import {
  episode,
  favourite,
  inProgress,
  lastChannel,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  type HomeHarness,
  type HomeOptions,
} from './test-support.tsx';

afterEach(stopHome);

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
async function settle(): Promise<void> {
  sync(() => undefined);
  await tick();
  sync(() => undefined);
}

const MINUTE = 60_000;
/** The device's own hour, whatever its zone: 21:14 and 09:30 on the same day. */
const EVENING = new Date(2026, 0, 5, 21, 14).getTime();
const MORNING = new Date(2026, 0, 5, 9, 30).getTime();

const programme = (title: string, start: number, minutes: number): Programme => ({
  channelId: 'guide',
  title,
  start,
  end: start + minutes * MINUTE,
});

const channels = (count: number) =>
  Array.from({ length: count }, (_, i) => favourite('live', String(i + 1), {}, count - i));

const CONTINUE = [
  inProgress('movie', '1', { updatedAt: 9 }),
  inProgress('movie', '2', { updatedAt: 8 }),
  inProgress('movie', '3', { updatedAt: 7 }),
];
const FULL: HomeOptions = {
  continueWatching: CONTINUE,
  records: [played(episode('40', 1, 1), 2990, 5)],
  seriesDetails: [seriesDetail('40')],
  live: channels(3),
  movie: [favourite('movie', '10')],
  series: [favourite('series', '20')],
  lastChannel: lastChannel('7'),
  at: EVENING,
  programmes: {
    '1': [
      programme('The news', EVENING - 14 * MINUTE, 30),
      programme('The film', EVENING + 16 * MINUTE, 120),
    ],
    '2': [programme('The match', EVENING - 40 * MINUTE, 105)],
  },
};
const PHONE: HomeOptions = { ...FULL, mode: 'touch' };
const FOLD: HomeOptions = { ...FULL, mode: 'touch', screen: 'fold' };
const LAPTOP: HomeOptions = { ...FULL, mode: 'desktop' };

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');

/** A control by the end of its focus ID, on the page or in its frame. */
function control(s: HomeHarness, id: string): HTMLElement {
  const found = s.host.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (found === null) throw new Error(`no "${id}"`);
  return found;
}
const has = (s: HomeHarness, id: string): boolean =>
  s.host.querySelector(`[data-focus-id$="/${id}"]`) !== null;
const nameOf = (element: HTMLElement): string =>
  plain(element.getAttribute('aria-label') ?? element.textContent);
/** Every control of the page's frame and body, in the document's order. */
const names = (s: HomeHarness, selector: string): string[] =>
  [...s.host.querySelectorAll<HTMLElement>(selector)].map(nameOf);

/** The rows rest on the screen long enough for their programmes, which then arrive. */
async function rest(s: HomeHarness): Promise<void> {
  await settle();
  sync(() => s.clock.advance(EPG_DELAY_MS));
  await settle();
  await settle();
}

describe('the phone (05 §4.5)', () => {
  it('the window on the latest thing begun, then Continue, Tonight and the favourites', async () => {
    const s = await startHome(PHONE);
    await rest(s);
    expect(nameOf(control(s, 'window'))).toBe('Resume Film 1');
    expect(s.titles()).toEqual(['Continue', 'Tonight', 'Favourite films', 'Favourite series']);
    expect(s.cards('continue')).toEqual(['Film 2', 'Film 3', 'Series 40']);
    expect(s.cards('now')).toEqual(['The news', 'The match', 'Channel 3']);
    expect(s.cards('movies')).toEqual(['Film 10']);
    expect(s.cards('series')).toEqual(['Series 20']);
    expect(s.tiles()).toEqual([]);
  });

  it('a page of its own name for screen readers, and the greeting of the hour', async () => {
    const s = await startHome(PHONE);
    expect(s.heading()).toBe('Home');
    expect(s.host.textContent).toContain('Good evening');
    stopHome();
    const morning = await startHome({ ...PHONE, at: MORNING });
    expect(morning.host.textContent).toContain('Good morning');
  });

  it('the slot: Resume, then the channel watched last; each plays its own', async () => {
    const s = await startHome(PHONE);
    expect(names(s, '[data-focus-id$="/resume"], [data-focus-id$="/last-channel"]')).toEqual([
      'Resume',
      'Watch Channel 7',
    ]);
    sync(() => control(s, 'resume').click());
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({
      itemKey: CONTINUE[0]?.itemKey,
      startAtSec: 600,
    });
    sync(() => control(s, 'last-channel').click());
    expect(s.player.play.mock.lastCall?.[1].item).toMatchObject({ kind: 'live', id: '7' });
  });

  it('the last channel among the favourites plays with them to zap through', async () => {
    const s = await startHome({ ...PHONE, lastChannel: lastChannel('2') });
    sync(() => control(s, 'last-channel').click());
    expect(s.player.play.mock.lastCall?.[1].zapList?.entries).toHaveLength(3);
  });

  it('a tap on the window or on a card plays; a favourite film opens its page', async () => {
    const s = await startHome(PHONE);
    sync(() => control(s, 'window').click());
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({ itemKey: CONTINUE[0]?.itemKey });
    sync(() => s.card('Series 40').click());
    expect(s.player.play.mock.lastCall?.[1].item).toMatchObject({ kind: 'episode', id: '40-1x2' });
    sync(() => s.card('Film 10').click());
    await vi.waitFor(() => expect(s.heading()).toBe('Film page'));
    expect(s.details.movie.open).toHaveBeenCalledOnce();
  });

  it('only a channel watched: the window and the key are the channel’s, with what it shows', async () => {
    const s = await startHome({
      mode: 'touch',
      at: EVENING,
      lastChannel: lastChannel('1'),
      live: channels(1),
      programmes: FULL.programmes ?? {},
    });
    await rest(s);
    expect(nameOf(control(s, 'window'))).toBe('Watch Channel 1');
    expect(nameOf(control(s, 'resume'))).toBe('Watch');
    expect(has(s, 'window.more')).toBe(false);
    expect(has(s, 'last-channel')).toBe(false);
    expect(s.titles()).toEqual(['Tonight']);
    sync(() => control(s, 'resume').click());
    expect(s.player.play.mock.lastCall?.[1].item).toMatchObject({ kind: 'live', id: '1' });
  });

  it('only a series’ next episode: the window names its place, and its key says Watch', async () => {
    const s = await startHome({
      mode: 'touch',
      records: [played(episode('40', 1, 1), 2990, 5)],
      seriesDetails: [seriesDetail('40')],
    });
    expect(nameOf(control(s, 'window'))).toBe('Watch Series 40');
    expect(s.host.querySelector('main')?.textContent).toContain('Season 1, episode 2');
    sync(() => control(s, 'resume').click());
    expect(s.player.play.mock.lastCall?.[1].item).toMatchObject({ id: '40-1x2' });
  });

  it('held sideways: no window; what it would show leads the row', async () => {
    const s = await startHome({ ...PHONE, screen: 'side' });
    expect(has(s, 'window')).toBe(false);
    expect(s.cards('continue')).toEqual(['Film 1', 'Film 2', 'Film 3', 'Series 40']);
    expect(nameOf(control(s, 'resume'))).toBe('Resume');
  });
});

describe('an empty Home (05 §4.5 item 3)', () => {
  const EMPTY: readonly (readonly [string, HomeOptions])[] = [
    ['the phone', { mode: 'touch' }],
    ['the Fold', { mode: 'touch', screen: 'fold' }],
    ['the laptop', { mode: 'desktop' }],
  ];
  for (const [device, options] of EMPTY) {
    it(`${device}: the sentence and five tiles, and no key in the slot`, async () => {
      const s = await startHome(options);
      expect(s.host.textContent).toContain(homeEn['home.wait']);
      expect(s.tiles()).toEqual(['Live TV', 'Movies', 'Series', 'Accounts', 'Settings']);
      expect(s.titles()).toEqual([]);
      expect(has(s, 'resume')).toBe(false);
      expect(s.catalogue.nowNext).not.toHaveBeenCalled();
    });
  }

  it('Accounts opens /accounts', async () => {
    const s = await startHome({ mode: 'touch' });
    const navigate = vi.spyOn(s.shell.context.navigation, 'navigate');
    sync(() => control(s, 'tile.accounts').click());
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/accounts');
  });

  it('no tile as soon as Home has a row, and back when the last one goes', async () => {
    const s = await startHome({ mode: 'touch' });
    sync(() => s.library.movie.set([favourite('movie', '10')]));
    await settle();
    expect(s.tiles()).toEqual([]);
    expect(s.titles()).toEqual(['Favourite films']);
    sync(() => s.library.movie.set([]));
    await settle();
    expect(s.tiles()).toHaveLength(5);
  });
});

describe('the Fold, open and upright (05 §2.16, §4.5)', () => {
  it('Continue two by two on the second page; the arrow turns to the next four', async () => {
    const s = await startHome({
      ...FOLD,
      continueWatching: Array.from({ length: 7 }, (_, i) =>
        inProgress('movie', String(i + 1), { updatedAt: 20 - i }),
      ),
    });
    const quarters = control(s, 'row.continue');
    expect([...quarters.children].map((page) => page.children.length)).toEqual([4, 3]);
    const turn = control(s, 'continue.turn');
    expect(nameOf(turn)).toBe('More to continue');
    const scrollTo = vi.fn();
    Object.assign(quarters, { scrollTo });
    Object.defineProperties(quarters, {
      clientWidth: { value: 400 },
      scrollWidth: { value: 800 },
    });
    sync(() => turn.click());
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 400, behavior: 'smooth' });
    quarters.scrollLeft = 400;
    sync(() => turn.click());
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
  });

  it('no arrow with four or fewer', async () => {
    const s = await startHome(FOLD);
    expect(s.cards('continue')).toEqual(['Film 2', 'Film 3', 'Series 40']);
    expect(has(s, 'continue.turn')).toBe(false);
  });

  it('the evening’s grid: a row is one control that says its channel and its programmes', async () => {
    const s = await startHome(FOLD);
    await rest(s);
    expect(names(s, '[data-focus-id*="/evening."]')).toEqual([
      'Channel 1, The news, ends at 21:30, at 21:30, The film',
      'Channel 2, The match, ends at 22:19',
      'Channel 3',
    ]);
    sync(() => control(s, 'row.evening').querySelector('button')?.click());
    const sent = s.player.play.mock.lastCall?.[1];
    expect(sent?.item).toMatchObject({ kind: 'live', id: '1' });
    expect(sent?.zapList?.entries).toHaveLength(3);
  });

  it('five rows, then "All favourite channels" for the rest, up to 20', async () => {
    const s = await startHome({ ...FOLD, live: channels(24) });
    const rows = () => names(s, '[data-focus-id*="/evening."]');
    expect(rows()).toHaveLength(6);
    sync(() => control(s, 'evening.all').click());
    await settle();
    expect(rows()).toHaveLength(20);
    expect(has(s, 'evening.all')).toBe(false);
  });

  it('nothing but favourite channels: the pieces stand on the second page', async () => {
    const s = await startHome({
      ...FOLD,
      continueWatching: [],
      records: [],
      movie: [],
      series: [],
    });
    expect(s.titles()).toEqual(['Tonight']);
    expect(control(s, 'second').contains(control(s, 'row.now'))).toBe(true);
    expect(has(s, 'row.evening')).toBe(false);
  });

  it('one thing begun and nothing else: the second page says what will come', async () => {
    const s = await startHome({ mode: 'touch', screen: 'fold', continueWatching: [CONTINUE[0]!] });
    expect(s.titles()).toEqual(['Continue']);
    expect(control(s, 'second').textContent).toContain(homeEn['home.wait']);
  });
});

describe('the laptop (05 §4.5)', () => {
  /** The wall's title names the page: the page has no heading of its own. */
  const wall = (s: HomeHarness): string =>
    [...s.host.querySelectorAll('h1')].map((h) => plain(h.textContent)).join(' | ');

  it('the wall names the lead, with its facts and its keys', async () => {
    const s = await startHome({
      ...LAPTOP,
      continueWatching: [
        inProgress('movie', '1', { updatedAt: 9, snapshot: { title: 'Film 1', year: 2019 } }),
        ...CONTINUE.slice(1),
      ],
    });
    expect(wall(s)).toBe('Film 1');
    expect(plain(s.host.textContent)).toContain('2019, 50 min, ends at 21:54');
    expect(nameOf(control(s, 'resume'))).toBe('Resume');
    expect(nameOf(control(s, 'wall.more'))).toBe('More actions: Film 1');
    sync(() => control(s, 'wall.more').click());
    await settle();
    expect([...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual([
      'Resume from 10:00',
      'From the start',
      'Remove from Continue',
    ]);
  });

  it('the table: the last channel first, then the rest by date, Tonight and the favourites', async () => {
    const s = await startHome(LAPTOP);
    expect(s.titles()).toEqual(['Continue', 'Tonight', 'Favourite films', 'Favourite series']);
    expect(s.cards('continue')).toEqual(['Channel 7', 'Film 2', 'Film 3', 'Series 40']);
    expect(has(s, 'window')).toBe(false);
    expect(has(s, 'last-channel')).toBe(false);
    sync(() => s.card('Channel 7').click());
    expect(s.player.play.mock.lastCall?.[1].item).toMatchObject({ kind: 'live', id: '7' });
  });

  it('nothing begun: the greeting on the wall, with no key', async () => {
    const s = await startHome({ mode: 'desktop', at: EVENING, movie: [favourite('movie', '10')] });
    expect(wall(s)).toBe('Good evening');
    expect(s.host.textContent).toContain(homeEn['home.wait']);
    expect(has(s, 'resume')).toBe(false);
  });

  it('the keys go from the wall to the table and back (05 §5.4)', async () => {
    const s = await startHome(LAPTOP);
    sync(() => control(s, 'resume').focus());
    expect(s.focused()).toBe('s/wall/resume');
    s.press('down');
    expect(s.focused()).toMatch(/\/last\./);
    s.press('right');
    expect(s.focused()).toMatch(/\/continue\./);
    s.press('down');
    expect(s.focused()).toMatch(/\/more\./);
    s.press('down');
    expect(s.focused()).toMatch(/\/evening\./);
    s.press('up');
    expect(s.focused()).toMatch(/\/continue\./);
    s.press('up');
    expect(s.focused()).toBe('s/wall/resume');
  });
});

/** Rows come into sight when the test says so. */
function watched() {
  const callbacks = new Map<Element, IntersectionObserverCallback>();
  class Observer {
    private readonly callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback) {
      this.callback = callback;
    }
    observe(element: Element): void {
      callbacks.set(element, this.callback);
    }
    unobserve(element: Element): void {
      callbacks.delete(element);
    }
    disconnect(): void {
      callbacks.clear();
    }
  }
  return {
    observer: Observer as unknown as typeof IntersectionObserver,
    show(elements: readonly Element[], isIntersecting = true): void {
      for (const target of elements) {
        const entry = { target, isIntersecting } as IntersectionObserverEntry;
        callbacks.get(target)?.([entry], undefined as unknown as IntersectionObserver);
      }
    },
  };
}

describe('what the evening asks (05 §2.17)', () => {
  const askedOf = (s: HomeHarness): string[] =>
    s.catalogue.nowNext.mock.calls.flatMap(([items]) => items.map(({ id }) => id));

  it('one short request a channel in sight, once it has rested; nothing for the others', async () => {
    const eyes = watched();
    const s = await startHome({ ...PHONE, live: channels(12), observer: eyes.observer });
    await rest(s);
    expect(s.catalogue.nowNext).not.toHaveBeenCalled();
    const pieces = [...control(s, 'row.now').children];
    expect(pieces).toHaveLength(12);
    sync(() => eyes.show(pieces.slice(0, 2)));
    await settle();
    expect(s.catalogue.nowNext).not.toHaveBeenCalled();
    await rest(s);
    expect(askedOf(s)).toEqual(['1', '2']);
    // A row that only passes by asks nothing.
    sync(() => eyes.show([pieces[5]!]));
    sync(() => eyes.show([pieces[5]!], false));
    await rest(s);
    expect(askedOf(s)).toEqual(['1', '2']);
  });

  it('no channel says anything: one row of plates, under its own title', async () => {
    const s = await startHome({ ...LAPTOP, programmes: {} });
    await rest(s);
    await vi.waitFor(() => expect(s.titles()).toContain('Favourite channels'));
    expect(s.titles()).not.toContain('Tonight');
    expect(has(s, 'row.evening')).toBe(false);
    expect(s.cards('channels')).toEqual(['Channel 1', 'Channel 2', 'Channel 3']);
  });

  it('the page’s rows have their place before any programme comes', async () => {
    const s = await startHome(FOLD);
    expect(names(s, '[data-focus-id*="/evening."]')).toEqual([
      'Channel 1',
      'Channel 2',
      'Channel 3',
    ]);
    const before = control(s, 'row.evening').children.length;
    await rest(s);
    expect(control(s, 'row.evening').children).toHaveLength(before);
  });
});

describe('while the library is read (05 §4.15.1)', () => {
  it('nothing at first, then the page’s places and the loading line, then Home', async () => {
    const s = await startHome({ ...PHONE, loaded: false });
    expect(s.host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(has(s, 'resume')).toBe(false);
    sync(() => s.clock.advance(1000));
    expect(s.host.querySelector('[aria-busy="true"]')?.textContent).toContain(
      homeEn['home.loading'],
    );
    sync(() => s.library.state.set({ ...s.library.state.get(), loaded: true }));
    await settle();
    expect(s.host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(nameOf(control(s, 'resume'))).toBe('Resume');
  });

  it('a library that never opened: Home with its tiles, no error', async () => {
    const s = await startHome({ mode: 'touch', noLibrary: true });
    expect(s.tiles()).toHaveLength(5);
  });
});

describe('French', () => {
  it('the phone', async () => {
    const s = await startHome({ ...PHONE, locale: 'fr-FR' });
    await rest(s);
    expect(s.host.textContent).toContain('Bonsoir');
    expect(s.titles()).toEqual(['Continuer', 'Ce soir', 'Films favoris', 'Séries favorites']);
    expect(nameOf(control(s, 'resume'))).toBe('Reprendre');
    expect(nameOf(control(s, 'window'))).toBe('Reprendre Film 1');
  });

  it('the grid’s rows', async () => {
    const s = await startHome({ ...FOLD, locale: 'fr-FR' });
    await rest(s);
    expect(names(s, '[data-focus-id*="/evening."]')[0]).toBe(
      'Channel 1, The news, fin à 21:30, à 21:30, The film',
    );
  });
});
