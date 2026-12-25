// Favourite channels on the Live TV screen (US-25) in the real shell, focus engine and
// virtualiser, over the real LibraryService (CORE-11b): the star in 2 presses on TV (Right, OK)
// with the focus staying on it, the information column's favourite state and what OK does, a click
// on the star (desktop), a tap and a long press (touch), Favourites first in the rail and in the
// phone's sheet, Live opening on it, and French. Placeholders only: made-up IDs and names.
import { itemKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { LONG_PRESS_MS } from './live-screen.tsx';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  fakeLibraryStore,
  favourite,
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

/** Three categories, five channels in each. */
function standard(catalogue: FakeCatalogue): void {
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(5)));
}

const LIST = channels(5);
const FAVOURITES_LIST = 'channels-%3Afavourites';

const railRows = (l: Live): HTMLElement[] => [
  ...l.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]'),
];
/** The channel rows' stars, in row order. */
const stars = (l: Live): HTMLButtonElement[] =>
  [...l.host.querySelectorAll<HTMLButtonElement>('main button[aria-pressed]')].sort(
    (a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']),
  );
const starOf = (l: Live, index: number): HTMLButtonElement => {
  const found = stars(l).find((star) => star.dataset['focusIndex'] === String(index));
  if (found === undefined) throw new Error(`no star ${String(index)}`);
  return found;
};
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const played = (l: Live): boolean => l.writes.some((hash) => hash.startsWith('#/play/'));

/** A finger on `target` (touch), as the browser sends it. */
function touch(type: string, target: Element, x = 20, y = 20): void {
  sync(() =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerType: 'touch',
        isPrimary: true,
        pointerId: 7,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    ),
  );
}

describe('TV: the star in 2 presses (US-25 AC1, 05 §4.6, §5.9)', () => {
  it('Right focuses the star, OK toggles it; the focus stays; the column says so; a toast confirms', async () => {
    const l = await startLive({ uiMode: 'tv', setup: standard });
    expect(l.focused()).toBe('channels-100');
    expect(l.wall()).toContain(liveEn['live.watch']);
    expect(l.wall()).not.toContain(liveEn['live.favourite.in']);

    l.press('right');
    expect(l.focused()).toBe('channels-100-star');
    expect(l.index()).toBe(0);
    expect(l.wall()).toContain('Channel 1');
    expect(l.wall()).toContain(liveEn['live.favourite.ok.add']);
    expect(l.wall()).not.toContain(liveEn['live.watch']);

    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(starOf(l, 0).getAttribute('aria-pressed')).toBe('true');
    expect(starOf(l, 0).getAttribute('aria-label')).toBe('Favourite');
    expect(l.focused()).toBe('channels-100-star');
    expect(l.index()).toBe(0);
    expect(played(l)).toBe(false);
    expect(l.wall()).toContain(liveEn['live.favourite.in']);
    expect(l.wall()).toContain(liveEn['live.favourite.ok.remove']);
    expect(l.host.textContent).toContain(liveEn['live.favourite.added']);
    expect(l.library?.isFavourite(itemKeyOf(ACCOUNT.libraryKey, 'live', '1'))).toBe(true);
    // Favourites now heads the rail, with its ★; the selection stays.
    expect(railRows(l)[0]?.textContent).toBe(liveEn['live.favourites']);
    expect(railRows(l)[0]?.querySelector('svg')).not.toBeNull();
    expect(l.heading()).toBe('Category 1 · 5 channels');

    // Down moves along the stars; Left goes back to the row, which OK plays.
    l.press('down');
    expect(l.focused()).toBe('channels-100-star');
    expect(l.index()).toBe(1);
    expect(l.wall()).toContain('Channel 2');
    l.press('left');
    expect(l.focused()).toBe('channels-100');
    expect(l.index()).toBe(1);
    expect(l.wall()).toContain(liveEn['live.watch']);
  });

  it('Live opens on Favourites, its rows from the saved details; OK plays within Favourites', async () => {
    const library = fakeLibraryStore([favourite(LIST[2]!, 1), favourite(LIST[0]!, 2)]);
    const l = await startLive({ uiMode: 'tv', setup: standard, library });
    expect(l.heading()).toBe(`${liveEn['live.favourites']} · 2 channels`);
    expect(l.host.querySelector('main nav [aria-current="true"]')?.textContent).toBe(
      liveEn['live.favourites'],
    );
    expect(l.focused()).toBe(FAVOURITES_LIST);
    expect(l.index()).toBe(0);
    expect(l.wall()).toContain('Channel 3');
    expect(l.wall()).toContain(liveEn['live.favourite.in']);
    expect(l.catalogue.items).not.toHaveBeenCalled();
    l.press('down');
    l.press('ok');
    await settle();
    expect(l.playback.play).toHaveBeenCalledWith(
      expect.objectContaining({
        itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', '1'),
        zapList: expect.objectContaining({ listId: 'favourites', index: 1 }) as unknown,
      }),
    );
  });

  it('Left from Favourites reaches the rail; Right on another category and back keeps each place', async () => {
    const library = fakeLibraryStore([favourite(LIST[0]!, 1), favourite(LIST[1]!, 2)]);
    const l = await startLive({ uiMode: 'tv', setup: standard, library });
    l.press('down');
    l.press('left');
    expect(l.focused()).toBe('rail');
    expect(l.index()).toBe(0);
    l.press('down');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('channels-100');
    expect(l.heading()).toBe('Category 1 · 5 channels');
    l.press('left');
    l.press('up');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe(FAVOURITES_LIST);
    expect(l.index()).toBe(1);
  });
});

describe('desktop: a click on the star', () => {
  it('toggles the favourite without playing; Favourites opens from the rail', async () => {
    const l = await startLive({ setup: standard });
    sync(() => starOf(l, 1).click());
    await settle();
    expect(starOf(l, 1).getAttribute('aria-pressed')).toBe('true');
    expect(played(l)).toBe(false);
    expect(l.focused()).toBe('channels-100-star');
    expect(l.index()).toBe(1);
    const first = railRows(l)[0];
    expect(first?.textContent).toBe(liveEn['live.favourites']);
    sync(() => first?.click());
    await settle();
    expect(l.heading()).toBe(`${liveEn['live.favourites']} · 1 channel`);
    expect(l.row('Channel 2')).toBeDefined();
    // Removed inside Favourites: the row stays (☆) until the category is left.
    sync(() => starOf(l, 0).click());
    await settle();
    expect(starOf(l, 0).getAttribute('aria-pressed')).toBe('false');
    expect(l.heading()).toBe(`${liveEn['live.favourites']} · 1 channel`);
    expect(l.host.textContent).toContain(liveEn['live.favourite.removed']);
    sync(() => railRows(l)[1]?.click());
    await settle();
    expect(railRows(l)[0]?.textContent).toBe('Category 1');
  });

  it('a save that fails: the star goes back and a toast says so', async () => {
    const library = fakeLibraryStore();
    library.failWrites = true;
    const l = await startLive({ setup: standard, library });
    sync(() => starOf(l, 0).click());
    await settle();
    expect(starOf(l, 0).getAttribute('aria-pressed')).toBe('false');
    expect(l.host.textContent).toContain(liveEn['live.favourite.unsaved']);
    expect(railRows(l)[0]?.textContent).toBe('Category 1');
  });

  it('without a library, the rows have no star', async () => {
    const l = await startLive({ setup: standard, library: false });
    expect(stars(l)).toHaveLength(0);
    expect(l.row('Channel 1')).toBeDefined();
  });
});

describe('touch: a tap on the star, or a long press (05 §5.8)', () => {
  it('a tap on the star toggles it (1 press); a tap on the row still plays', async () => {
    const l = await startLive({ uiMode: 'touch', setup: standard });
    sync(() => starOf(l, 2).click());
    await settle();
    expect(starOf(l, 2).getAttribute('aria-pressed')).toBe('true');
    expect(played(l)).toBe(false);
    sync(() => l.row('Channel 3').click());
    await settle();
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/3');
  });

  it('a long press opens the channel’s menu; its own click is swallowed; Add to Favourites', async () => {
    const l = await startLive({ uiMode: 'touch', setup: standard });
    const row = l.row('Channel 2');
    touch('pointerdown', row);
    l.clock.advance(LONG_PRESS_MS - 1);
    expect(dialog()).toBeNull();
    l.clock.advance(1);
    await settle();
    expect(dialog()?.textContent).toContain('Channel 2');
    expect(dialog()?.textContent).toContain(liveEn['live.menu.watch']);
    expect(dialog()?.textContent).toContain(liveEn['live.menu.add']);
    // The finger lifts: the press's click doesn't play the row or close the menu.
    touch('pointerup', row);
    sync(() => row.click());
    await settle();
    expect(played(l)).toBe(false);
    expect(dialog()).not.toBeNull();

    sync(() => l.button(liveEn['live.menu.add']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(starOf(l, 1).getAttribute('aria-pressed')).toBe('true');
    expect(l.host.textContent).toContain(liveEn['live.favourite.added']);

    // Again: the menu now offers Remove; Watch plays.
    touch('pointerdown', row);
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(dialog()?.textContent).toContain(liveEn['live.menu.remove']);
    touch('pointerup', row);
    touch('pointerdown', dialog() ?? row);
    sync(() => l.button(liveEn['live.menu.watch']).click());
    await settle();
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/2');
  });

  it('a finger that moves (a scroll), a mouse, or a quick tap opens nothing', async () => {
    const l = await startLive({ uiMode: 'touch', setup: standard });
    const row = l.row('Channel 2');
    touch('pointerdown', row, 20, 20);
    touch('pointermove', row, 20, 40);
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(dialog()).toBeNull();
    touch('pointerdown', row);
    touch('pointerup', row);
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(dialog()).toBeNull();
    sync(() =>
      row.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', isPrimary: true }),
      ),
    );
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(dialog()).toBeNull();
  });

  it('Android’s own long press (contextmenu) opens the menu at once, never the browser’s', async () => {
    const l = await startLive({ uiMode: 'touch', setup: standard });
    const row = l.row('Channel 4');
    touch('pointerdown', row);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    sync(() => row.dispatchEvent(menu));
    await settle();
    expect(menu.defaultPrevented).toBe(true);
    expect(dialog()?.textContent).toContain('Channel 4');
    // No click comes after the lift (Chrome): the watch ends soon, and Back closes the menu.
    touch('pointerup', row);
    l.clock.advance(400);
    l.press('back');
    await settle();
    expect(dialog()).toBeNull();
    // A later click goes through; a right click (no touch press) keeps the browser's own menu.
    sync(() => l.row('Channel 4').click());
    await settle();
    expect(l.writes[l.writes.length - 1]).toBe('#/play/live/4');
  });

  it('a right click keeps the browser’s own menu', async () => {
    const l = await startLive({ setup: standard });
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    sync(() => l.row('Channel 1').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('Category ▾ reads Favourites; the sheet lists it first, and its filter finds it', async () => {
    const library = fakeLibraryStore([favourite(LIST[3]!, 1)]);
    const l = await startLive({ uiMode: 'touch', setup: standard, library });
    const select = l.host.querySelector<HTMLButtonElement>('main button[aria-haspopup="menu"]');
    expect(select?.textContent).toContain(liveEn['live.favourites']);
    expect(l.host.querySelector('main h1')?.textContent).toBe(
      `${liveEn['live.favourites']} · 1 channel`,
    );
    sync(() => select?.click());
    await settle();
    const rows = (): string[] =>
      [...(dialog()?.querySelectorAll('[data-focus-index]') ?? [])].map((r) => r.textContent ?? '');
    expect(rows()[0]).toBe(liveEn['live.favourites']);
    const input = dialog()?.querySelector('input');
    sync(() => {
      if (input === null || input === undefined) throw new Error('no filter field');
      input.value = 'fav';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rows()).toEqual([liveEn['live.favourites']]);
  });
});

describe('French', () => {
  it('Favoris in the rail, the column and the toast', async () => {
    const l = await startLive({ uiMode: 'tv', locale: 'fr-FR', setup: standard });
    l.press('right');
    expect(l.wall()).toContain(liveFr['live.favourite.ok.add']);
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(railRows(l)[0]?.textContent).toBe(liveFr['live.favourites']);
    expect(l.wall()).toContain(liveFr['live.favourite.in']);
    expect(l.host.textContent).toContain(liveFr['live.favourite.added']);
  });
});
