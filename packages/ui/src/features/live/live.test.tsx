// Live TV (S10; US-19) in the real shell, header, focus engine and virtualiser: the rail and the
// channel rows, the focus map (05 §4.6, §5.4), the TV information column, the loading, empty and
// error states (05 §4.14, §4.15), the element budget with 2,000 channels, the phone's category
// sheet, keys, clicks and taps, and French. Placeholders only: made-up IDs and names.
import type { Cached } from '@salon/core/app';
import {
  appError,
  AppFailure,
  itemKeyOf,
  type Category,
  type ItemSummary,
  type Programme,
} from '@salon/core/domain';
import { FOCUS_CLASS } from '@salon/focus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byClass } from '../../components/test-support.tsx';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import { installDom, pageElements, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { SLOW_MS } from './live-model.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import { liveEn } from './messages.en.ts';
import styles from './live.module.css';
import { liveFr } from './messages.fr.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  deferred,
  fakeLanguages,
  programme,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

const MINUTE = 60_000;

/** Three categories, five channels in each. */
function standard(catalogue: FakeCatalogue): void {
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(5)));
}

const main = (l: Live): string => l.host.querySelector('main')?.textContent ?? '';
const railRows = (l: Live): HTMLElement[] => [
  ...l.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]'),
];
const channelRows = (l: Live): HTMLElement[] =>
  [...l.host.querySelectorAll<HTMLElement>('main [data-focus-index]:not([data-focus-id])')].filter(
    (row) => row.closest('nav') === null,
  );
const selectedCategory = (l: Live): string | undefined =>
  l.host.querySelector('main nav [aria-current="true"]')?.textContent ?? undefined;
const categoryButton = (l: Live): HTMLButtonElement | null =>
  l.host.querySelector<HTMLButtonElement>('main button[aria-haspopup="menu"]');
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');

/** Types into the sheet's filter field. */
function type(text: string): void {
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input');
  if (input === null) throw new Error('no filter field');
  sync(() => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The answer of `nowNext` for one channel: a programme on now and the next one. */
function guide(catalogue: FakeCatalogue): void {
  catalogue.nowNext.mockImplementation((asked) => {
    const id = asked[0]?.id ?? '';
    const list: Programme[] = [
      programme(`epg-${id}`, `Show ${id}`, 0, 30 * MINUTE),
      programme(`epg-${id}`, `Later ${id}`, 30 * MINUTE, 60 * MINUTE),
    ];
    return Promise.resolve(new Map([[id, list]]));
  });
}

describe('the screen (05 §4.6)', () => {
  it('opens on the first category: the rail, the title with the count, the focus on the first row', async () => {
    const l = await startLive({ setup: standard });
    expect(l.writes[l.writes.length - 1]).toBe('#/live');
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(railRows(l)).toHaveLength(3);
    expect(selectedCategory(l)).toBe('Category 1');
    expect(channelRows(l)).toHaveLength(5);
    expect(channelRows(l)[0]?.textContent).toContain('Channel 1');
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(0);
    expect(l.host.querySelector('main nav')?.getAttribute('aria-label')).toBe(
      liveEn['live.categories'],
    );
    // Desktop has no information column (a click plays at once).
    expect(l.info()).toBeUndefined();
  });

  it('the route’s category opens it: /live/c/:catId', async () => {
    const l = await startLive({ setup: standard, open: '/live/c/101' });
    expect(l.heading()).toBe('Category 2 · 5 channels');
    expect(l.catalogue.items).toHaveBeenCalledWith('live', '101', expect.anything());
    expect(l.writes[l.writes.length - 1]).toBe('#/live/c/101');
  });

  it('the header’s Live TV tab opens it', async () => {
    const l = await startLive({ setup: standard, open: null });
    const tab = [...l.host.querySelectorAll('header button')].find(
      (button) => button.textContent === 'Live TV',
    );
    expect(tab).toBeDefined();
    sync(() => (tab as HTMLButtonElement).click());
    await settle();
    expect(l.heading()).toBe('Category 1 · 5 channels');
  });
});

describe('keys (05 §5.4)', () => {
  it('Left to the rail, which selects after 350 ms; Right and OK into the list; Up to the tabs', async () => {
    const l = await startLive({ setup: standard });
    l.press('left');
    expect(l.focused()).toBe('rail');
    expect(l.index()).toBe(0);
    l.press('down');
    expect(l.index()).toBe(1);
    l.clock.advance(SELECT_DELAY_MS - 1);
    expect(selectedCategory(l)).toBe('Category 1');
    l.clock.advance(1);
    expect(selectedCategory(l)).toBe('Category 2');
    // The row re-renders as selected and keeps the ring (the engine's class).
    expect(l.row('Category 2').classList.contains(FOCUS_CLASS)).toBe(true);
    expect(l.catalogue.items).toHaveBeenLastCalledWith('live', '101', expect.anything());
    await settle();
    expect(l.heading()).toBe('Category 2 · 5 channels');
    expect(l.focused()).toBe('rail'); // the list doesn't take the focus from the rail

    l.press('right');
    expect(l.focused()).toBe('channels-101');
    expect(l.index()).toBe(0);
    l.press('down');
    l.press('down');
    l.press('left');
    expect(l.focused()).toBe('rail');
    expect(l.index()).toBe(1); // on the selected category
    l.press('ok');
    expect(l.focused()).toBe('channels-101');
    expect(l.index()).toBe(2); // where the list was left

    l.press('up');
    l.press('up');
    l.press('up');
    expect(l.engine.focused.get()?.id).toBe('header/tab.live');
    l.press('down');
    expect(l.focused()).toBe('channels-101');
  });

  it('each category keeps its own place in the list', async () => {
    const l = await startLive({ setup: standard });
    l.press('down');
    l.press('down');
    l.press('down');
    l.press('left');
    l.press('down');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('channels-101');
    expect(l.index()).toBe(0);
    l.press('left');
    l.press('up');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(3);
  });

  it('Back after zapping in the player lands on the channel it was on (US-20; 05 §4.11.3)', async () => {
    const l = await startLive({ uiMode: 'tv', setup: standard });
    l.press('down');
    l.press('ok');
    await settle();
    sync(() => l.playback.playing());
    // In the player: Up twice, from Channel 2 to Channel 4, tuned 400 ms later.
    l.press('up');
    l.press('up');
    l.clock.advance(400);
    sync(() => l.playback.playing());
    expect(l.playback.tuned.map((ctx) => ctx.item.id)).toEqual(['4']);
    l.press('back');
    await settle();
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(3);
  });

  it('OK on a row plays it (US-42); Back comes back to the same row', async () => {
    const l = await startLive({ setup: standard });
    l.press('down');
    l.press('down');
    l.press('ok');
    await settle();
    const list = channels(5);
    expect(l.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: list[2],
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', '3'),
      // US-20: the category's channels, so Up/Down in the player walk them.
      zapList: expect.objectContaining({ listId: 'category:100', index: 2 }) as unknown,
    });
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/3');
    l.press('back');
    await settle();
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(2);
  });

  it('the accounts’ view changed: Live TV opens as on a first visit (US-69 AC10)', async () => {
    const l = await startLive({ setup: standard, open: '/live/c/102' });
    l.press('down');
    sync(() => {
      l.shell.context.navigation.reopen();
    });
    await settle();
    expect(l.writes[l.writes.length - 1]).toBe('#/live');
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(0);
  });

  it('a tab switch and back: the same category and row (05 §5.5)', async () => {
    const l = await startLive({ setup: standard, open: '/live/c/102' });
    l.press('down');
    await l.open('/home');
    expect(l.heading()).toBe('Home');
    await l.open('/live');
    expect(l.heading()).toBe('Category 3 · 5 channels');
    expect(l.focused()).toBe('channels-102');
    expect(l.index()).toBe(1);
  });

  it('moving on the rail while the first list loads keeps the focus on the rail', async () => {
    const first = deferred<Cached<ItemSummary[]>>();
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(3)));
        catalogue.items.mockReturnValueOnce(first.promise);
        catalogue.items.mockResolvedValue(cached(channels(4)));
      },
    });
    expect(l.focused()).toBe('rail');
    l.press('down');
    l.clock.advance(SELECT_DELAY_MS);
    await settle();
    first.resolve(cached(channels(5)));
    await settle();
    expect(l.heading()).toBe('Category 2 · 4 channels');
    expect(l.focused()).toBe('rail');
    expect(l.index()).toBe(1);
  });
});

describe('the information column (TV)', () => {
  it('mirrors the focused row: logo, number, name, now/next, time left, Press OK to watch', async () => {
    const l = await startLive({
      uiMode: 'tv',
      setup: (catalogue) => {
        standard(catalogue);
        guide(catalogue);
      },
    });
    expect(l.info()).toContain('Channel 1');
    l.clock.advance(EPG_DELAY_MS);
    await settle();
    const info = l.info() ?? '';
    expect(info).toContain(liveEn['live.now']);
    expect(info).toContain('Show 1');
    expect(info).toContain(liveEn['live.next']);
    expect(info).toContain('Later 1');
    expect(info).toMatch(/30\smin left/);
    expect(info).toContain(liveEn['live.watch']);
    expect(l.host.querySelector('main aside')?.getAttribute('aria-hidden')).toBe('true');
    // The rows show the programme on now too.
    expect(channelRows(l)[1]?.textContent).toContain('Show 2');

    l.press('down');
    expect(l.info()).toContain('Show 2');
    l.clock.advance(10 * MINUTE);
    expect(l.info()).toMatch(/20\smin left/);
    l.press('left');
    expect(l.info()).toContain('Channel 2');
    expect(l.info()).not.toContain(liveEn['live.watch']);
  });

  it('a channel without guide data shows no programme lines', async () => {
    const l = await startLive({ uiMode: 'tv', setup: standard });
    l.clock.advance(EPG_DELAY_MS);
    await settle();
    expect(l.info()).toContain('Channel 1');
    expect(l.info()).not.toContain(liveEn['live.now']);
  });
});

describe('loading, empty and error states (05 §4.14, §4.15)', () => {
  it('loading lines; after 8 s the provider is slow, with Cancel; Try again loads again', async () => {
    const rail = deferred<Cached<Category[]>>();
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockReturnValue(rail.promise);
      },
    });
    expect(main(l)).toContain(liveEn['live.loading.categories']);
    rail.resolve(cached(categories(2)));
    await settle();
    expect(main(l)).toContain(liveEn['live.loading']('Category 1'));
    l.clock.advance(SLOW_MS);
    expect(main(l)).toContain(liveEn['live.slow']);
    sync(() => l.button(liveEn['live.cancel']).click());
    expect(main(l)).toContain(liveEn['live.failed']('Category 1'));
    expect(main(l)).toContain(liveEn['live.failed.cancelled']);
    l.catalogue.items.mockResolvedValue(cached(channels(2)));
    sync(() => l.button(liveEn['live.retry']).click());
    await settle();
    expect(channelRows(l)).toHaveLength(2);
  });

  it('a failed category: its words, Try again focused, Details; OK on the rail lands on the panel', async () => {
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(2)));
        catalogue.items.mockRejectedValue(
          new AppFailure(appError('PROVIDER_DOWN', 'load-category', { httpStatus: 521 })),
        );
      },
    });
    expect(main(l)).toContain(liveEn['live.failed']('Category 1'));
    // The error table's words (US-51a), the status in the sentence.
    expect(main(l)).toContain(
      wordsFor(appError('PROVIDER_DOWN', 'load-category', { httpStatus: 521 }), { live: true })
        .sentence,
    );
    expect(l.focused()).toBe('retry');
    expect(main(l)).not.toContain('HTTP 521');
    sync(() => l.button('Details').click());
    expect(main(l)).toContain('PROVIDER_DOWN · load-category · HTTP 521');
    l.press('left');
    expect(l.focused()).toBe('rail');
    l.press('right');
    expect(l.focused()).toBe('retry');
    l.press('left');
    l.press('down');
    l.press('ok');
    await settle();
    expect(main(l)).toContain(liveEn['live.failed']('Category 2'));
    expect(l.focused()).toBe('retry');
    l.catalogue.items.mockResolvedValue(cached(channels(3)));
    l.press('ok');
    await settle();
    expect(channelRows(l)).toHaveLength(3);
  });

  it('an empty category says so; the rail stays usable', async () => {
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(2)));
        catalogue.items.mockResolvedValue(cached([]));
      },
    });
    expect(main(l)).toContain(liveEn['live.empty']);
    expect(l.heading()).toBe('Category 1 · 0 channels');
    expect(l.focused()).toBe('rail');
  });

  it('CATEGORY_TOO_LARGE on TV: the TV’s words, Back only, to the rail', async () => {
    const l = await startLive({
      uiMode: 'tv',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(2)));
        catalogue.items.mockRejectedValue(
          new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 6e6 })),
        );
      },
    });
    const words = wordsFor(appError('CATEGORY_TOO_LARGE', 'load-category'), {
      live: true,
      tv: true,
    });
    expect(words.sentence).toContain('more channels than this TV');
    expect(main(l)).toContain(words.title);
    expect(main(l)).toContain(words.sentence);
    expect(() => l.button(liveEn['live.retry'])).toThrow();
    expect(l.focused()).toBe('back');
    l.press('ok');
    expect(l.focused()).toBe('rail');
    l.press('right');
    expect(l.focused()).toBe('back');
  });

  it('CATEGORY_TOO_LARGE on the phone: the device’s words; Back is the screen’s', async () => {
    const l = await startLive({
      uiMode: 'touch',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(2)));
        catalogue.items.mockRejectedValue(
          new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 6e6 })),
        );
      },
    });
    expect(main(l)).toContain(
      wordsFor(appError('CATEGORY_TOO_LARGE', 'load-category'), { live: true }).title,
    );
    sync(() => l.button(labelFor('back')).click());
    await settle();
    expect(l.heading()).toBe('Home');
  });

  it('the categories didn’t load: the panel in place of the screen; Try again', async () => {
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockRejectedValue(
          new AppFailure(appError('DEVICE_OFFLINE', 'load-categories')),
        );
      },
    });
    expect(main(l)).toContain(liveEn['live.failed.categories']);
    expect(main(l)).toContain(wordsFor(appError('DEVICE_OFFLINE', 'load-categories')).sentence);
    expect(l.host.querySelector('main nav')).toBeNull();
    standard(l.catalogue);
    sync(() => l.button(liveEn['live.retry']).click());
    await settle();
    expect(railRows(l)).toHaveLength(3);
  });

  it('no live category at all says so', async () => {
    const l = await startLive({
      setup: (catalogue) => catalogue.categories.mockResolvedValue(cached([])),
    });
    expect(main(l)).toContain(liveEn['live.none']);
  });

  it('every category hidden: one action, Content languages (05 §4.15.2)', async () => {
    const languages = fakeLanguages();
    languages.hide(['100', '101', '102']);
    const l = await startLive({ setup: standard, languages: languages.service });
    expect(main(l)).toContain(liveEn['live.hidden']);
    expect(l.catalogue.items).not.toHaveBeenCalled();
    sync(() => l.button(liveEn['live.hidden.action']).click());
    await settle();
    expect(l.heading()).toBe('Content languages');
  });

  it('without the Content languages page yet, the action opens Settings', async () => {
    const languages = fakeLanguages();
    languages.hide(['100', '101', '102']);
    const l = await startLive({
      setup: standard,
      languages: languages.service,
      languagesPage: false,
    });
    sync(() => l.button(liveEn['live.hidden.action']).click());
    await settle();
    expect(l.heading()).toBe('Settings');
  });

  it('a hidden category leaves the rail when the household’s choice changes', async () => {
    const languages = fakeLanguages();
    const l = await startLive({ setup: standard, languages: languages.service });
    languages.hide(['100']);
    await settle();
    expect(railRows(l)).toHaveLength(2);
    expect(selectedCategory(l)).toBe('Category 2');
  });
});

describe('2,000 channels', () => {
  it('in TV mode: at most 1,500 elements, and the position pill while Down is held', async () => {
    const l = await startLive({
      uiMode: 'tv',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(1)));
        catalogue.items.mockResolvedValue(cached(channels(2000)));
      },
    });
    expect(channelRows(l).length).toBeGreaterThan(0);
    expect(channelRows(l).length).toBeLessThan(100);
    expect(pageElements()).toBeLessThanOrEqual(1500);
    l.press('down');
    l.press('down', 'repeat');
    l.press('down', 'repeat');
    l.press('down', 'repeat');
    const at = l.index() ?? 0;
    expect(at).toBeGreaterThanOrEqual(4);
    expect(main(l)).toContain(liveEn['live.position'](String(at + 1), '2,000'));
    expect(pageElements()).toBeLessThanOrEqual(1500);
  });

  it('no pill outside TV mode', async () => {
    const l = await startLive({
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(1)));
        catalogue.items.mockResolvedValue(cached(channels(2000)));
      },
    });
    l.press('down', 'repeat');
    l.press('down', 'repeat');
    expect(main(l)).not.toContain('of 2,000');
  });
});

describe('mouse and touch', () => {
  it('desktop: a click on a category selects it at once; a click on a row plays it', async () => {
    const l = await startLive({ setup: standard });
    sync(() => l.row('Category 3').click());
    expect(selectedCategory(l)).toBe('Category 3');
    await settle();
    expect(l.heading()).toBe('Category 3 · 5 channels');
    sync(() => l.row('Channel 4').click());
    await settle();
    expect(l.playback.play).toHaveBeenCalledOnce();
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/4');
  });

  it('touch: Category ▾ and the count; the sheet filters, a tap chooses and closes it', async () => {
    const list = categories(12).map((category) =>
      category.id === '104' ? { ...category, name: 'Catégorie spéciale' } : category,
    );
    const l = await startLive({
      uiMode: 'touch',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(list));
        catalogue.items.mockResolvedValue(cached(channels(5)));
      },
    });
    expect(l.host.querySelector('main nav')).toBeNull();
    expect(categoryButton(l)?.textContent).toContain('Category 1');
    expect(main(l)).toContain('5 channels');
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(channelRows(l)).toHaveLength(5);

    sync(() => categoryButton(l)?.click());
    await settle();
    expect(dialog()).not.toBeNull();
    expect(categoryButton(l)?.getAttribute('aria-expanded')).toBe('true');
    expect(dialog()?.querySelectorAll('[data-focus-index]')).toHaveLength(12);
    type('1');
    expect(
      [...(dialog()?.querySelectorAll('[data-focus-index]') ?? [])].map((row) => row.textContent),
    ).toEqual(['Category 1', 'Category 10', 'Category 11', 'Category 12']);
    type('CATEGORIE');
    expect(dialog()?.querySelectorAll('[data-focus-index]')).toHaveLength(1);
    type('zz');
    expect(dialog()?.textContent).toContain(liveEn['live.filter.none']('zz'));
    type('category 3');
    const row = dialog()?.querySelector<HTMLButtonElement>('[data-focus-index]');
    sync(() => row?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(categoryButton(l)?.textContent).toContain('Category 3');
    expect(categoryButton(l)?.getAttribute('aria-expanded')).toBe('false');
    expect(l.catalogue.items).toHaveBeenLastCalledWith('live', '102', expect.anything());
  });

  it('touch: the sheet is full height, and its list box keeps its size while the filter narrows', async () => {
    // The layout happy-dom doesn't do: the sheet is 200 px without its list box, the window 915.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement): number {
        return this.getAttribute('data-focus-id')?.endsWith('live-categories') === true ? 200 : 0;
      },
    });
    vi.stubGlobal('innerHeight', 915);
    const l = await startLive({
      uiMode: 'touch',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(12)));
        catalogue.items.mockResolvedValue(cached(channels(5)));
      },
    });
    sync(() => categoryButton(l)?.click());
    await settle();
    const box = (): HTMLElement | null => byClass(dialog() ?? document, styles, 'sheetList');
    // 90% of the window, less the handle, the header and the filter field.
    expect(box()?.style.blockSize).toBe('623px');
    type('1');
    expect(dialog()?.querySelectorAll('[data-focus-index]')).toHaveLength(4);
    expect(box()?.style.blockSize).toBe('623px');
    type('category 12');
    expect(dialog()?.querySelectorAll('[data-focus-index]')).toHaveLength(1);
    expect(box()?.style.blockSize).toBe('623px');
    // "No category matches" takes the same box.
    type('zz');
    expect(box()?.textContent).toBe(liveEn['live.filter.none']('zz'));
    expect(box()?.style.blockSize).toBe('623px');
    // A rotation or the Fold opened: measured again for the new window.
    vi.stubGlobal('innerHeight', 600);
    sync(() => window.dispatchEvent(new Event('resize')));
    expect(box()?.style.blockSize).toBe('340px');
  });

  // 89 presses through a 150-row sheet and six filter changes, each rendered in happy-dom: up to
  // 4.5 s with the laptop loaded (load average 10 to 12), near Vitest's 5 s (CHORE-FLAKE-9). Same
  // steps, more time allowed.
  it('touch: clearing the filter brings the full list back on the selected category; a new filter starts at the top', async () => {
    const l = await startLive({
      uiMode: 'touch',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(150)));
        catalogue.items.mockResolvedValue(cached(channels(5)));
      },
    });
    const rendered = (): number[] =>
      [...(dialog()?.querySelectorAll('[data-focus-index]') ?? [])]
        .map((row) => Number(row.getAttribute('data-focus-index')))
        .sort((a, b) => a - b);
    const open = async (): Promise<void> => {
      sync(() => categoryButton(l)?.click());
      await settle();
    };
    // The sheet opens on the selected category (Category 1); Category 90 is chosen by keys.
    await open();
    expect(l.focused()).toBe('live-categories.list');
    expect(l.index()).toBe(0);
    for (let i = 0; i < 89; i += 1) l.press('down');
    l.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(categoryButton(l)?.textContent).toContain('Category 90');

    // The sheet opens again on it, below the first screen.
    await open();
    expect(l.index()).toBe(89);
    const before = rendered();
    expect(before).toContain(89);
    expect(before).not.toContain(0);
    // "Category 1" matches 1, 10 to 19 and 100 to 150, not 90, from the top. Cleared: the full
    // list is back where it was, not on a match.
    type('category 1');
    expect(dialog()?.querySelector('[data-focus-index="0"]')?.textContent).toBe('Category 1');
    expect(rendered()).not.toEqual(before);
    type('');
    expect(rendered()).toEqual(before);

    // The matches of a new filter start at the top, wherever the last filter's focus was.
    type('ategory');
    expect(rendered()).toContain(0);
    sync(() => l.engine.focus('live-categories.found'));
    expect(l.index()).toBe(89);
    expect(rendered()).not.toContain(0);
    type('');
    expect(rendered()).toEqual(before);
    type('ategory');
    expect(rendered()).toContain(0);

    // A choice among the matches: the sheet opens on it next time.
    type('category 14');
    const match = [...(dialog()?.querySelectorAll<HTMLElement>('[data-focus-index]') ?? [])].find(
      (row) => row.textContent === 'Category 145',
    );
    sync(() => match?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(categoryButton(l)?.textContent).toContain('Category 145');
    await open();
    expect(l.focused()).toBe('live-categories.list');
    expect(l.index()).toBe(144);
    expect(rendered()).toContain(144);
  }, 30_000);

  it('touch: a tap on a row plays it', async () => {
    const l = await startLive({ uiMode: 'touch', setup: standard });
    sync(() => l.row('Channel 2').click());
    await settle();
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/2');
  });

  it('a desktop window too narrow for the rail gets Category ▾', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const l = await startLive({ setup: standard });
    expect(l.host.querySelector('main nav')).toBeNull();
    expect(categoryButton(l)?.textContent).toContain('Category 1');
  });
});

describe('French', () => {
  it('the count, the rail’s name and the TV column in French', async () => {
    const l = await startLive({
      uiMode: 'tv',
      locale: 'fr-FR',
      setup: (catalogue) => {
        standard(catalogue);
        guide(catalogue);
      },
    });
    expect(l.heading()).toBe('Category 1 · 5 chaînes');
    expect(l.host.querySelector('main nav')?.getAttribute('aria-label')).toBe(
      liveFr['live.categories'],
    );
    l.clock.advance(EPG_DELAY_MS);
    await settle();
    expect(l.info()).toContain(liveFr['live.now']);
    expect(l.info()).toContain(liveFr['live.watch']);
  });
});
