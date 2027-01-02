// The channel list and the categories over the live picture (US-21) in the real shell, focus
// engine, virtualiser, Live TV and player, over the real LibraryService: OK opens the list on the
// playing channel (▶), Up/Down browse, OK switches through the zap path and closes, Left the
// categories, another category's channels and a choice there (the next zaps walk that list), the
// star, Back one panel at a time, the 10-s count, CH± a page, Stop, the List button by click and
// tap, one panel at a time on touch, Back to Live TV on the category and channel chosen, the
// programme on now under each row's name (US-23b), French; from a failed channel's row (US-51c).
// Placeholders only: made-up IDs and names.
import type { Cached } from '@salon/core/app';
import {
  appError,
  itemKeyOf,
  type Category,
  type ItemSummary,
  type Programme,
} from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  deferred,
  programme,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
  type LiveOptions,
} from '../live/test-support.tsx';
import rowsCss from '../../components/rows.module.css?raw';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import { playerEn } from './messages.en.ts';
import { GUIDE_IDLE_MS } from './guide-model.ts';
import styles from './player.module.css';
import { ROUTE } from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

/** Category 100: channels 1 to `size`; 101: from 101; 102: from 201. */
const listOf = (categoryId: string, size = 5): ItemSummary[] =>
  channels(size, 1 + 100 * (Number(categoryId) - 100)).map((item) => ({
    ...item,
    categoryIds: [categoryId],
  }));

function provider(size = 5) {
  return (catalogue: FakeCatalogue): void => {
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    catalogue.items.mockImplementation((_kind, id) => Promise.resolve(cached(listOf(id, size))));
  };
}

/** Live TV, then OK on Channel 2 of Category 1: playing in the player. */
async function watching(options: LiveOptions & { readonly size?: number } = {}): Promise<Live> {
  const l = await startLive({ uiMode: 'tv', setup: provider(options.size), ...options });
  l.press('down');
  l.press('ok');
  await settle();
  sync(() => l.playback.playing());
  return l;
}

/** OK on the picture, and the categories' first answer (the CatalogueService's cache, at once). */
async function openList(l: Live): Promise<void> {
  l.press('ok');
  await settle();
}

const guideOpen = (l: Live): boolean => l.host.querySelector('[data-guide]') !== null;
const byId = (l: Live, id: string): HTMLElement => {
  const found = l.host.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (found === null) throw new Error(`no ${id}`);
  return found;
};
const rowsOf = (l: Live, list: string): HTMLElement[] =>
  [
    ...l.host.querySelectorAll<HTMLElement>(
      `[data-focus-id$="/${list}"] [data-focus-index]:not([data-focus-id])`,
    ),
  ].sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));
const rowText = (l: Live, list: string, index: number): string =>
  rowsOf(l, list).find((row) => row.dataset['focusIndex'] === String(index))?.textContent ?? '';
const banner = (l: Live): string | null =>
  l.host.querySelector('[data-part="said"]')?.textContent ?? null;
const lastPlayed = (l: Live) => l.playback.play.mock.lastCall?.[0];
const keyOf = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'live', id);

describe('TV: the list over the video (US-21 AC1, AC2; 05 §4.11.3)', () => {
  it('OK opens it on the playing channel, marked ▶; the picture plays on', async () => {
    const l = await watching();
    expect(l.press('ok')).toBe(true);
    await settle();
    expect(guideOpen(l)).toBe(true);
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(1);
    expect(rowText(l, 'guide-list', 1)).toContain('Channel 2');
    expect(rowText(l, 'guide-list', 1)).toContain('Playing');
    expect(rowText(l, 'guide-list', 0)).not.toContain('Playing');
    // Its name alone, and no ✕ (UI-18).
    expect(byId(l, 'guide-title').textContent).toContain('Category 1');
    expect(l.host.textContent).not.toContain('5 channels');
    expect(l.host.querySelector('[data-focus-id$="/guide-close"]')).toBeNull();
    // Nothing stopped or started: the one stream plays on under the list.
    expect(l.playback.stop).not.toHaveBeenCalled();
    expect(l.playback.play).toHaveBeenCalledTimes(1);
    expect(l.host.querySelector('[data-shown]')).toBeNull();
  });

  it('Up/Down browse without changing channel; OK switches, the banner at once, and closes', async () => {
    const l = await watching();
    await openList(l);
    l.press('down');
    l.press('down');
    expect(l.index()).toBe(3);
    l.press('up');
    expect(l.index()).toBe(2);
    expect(l.playback.play).toHaveBeenCalledTimes(1);
    expect(l.playback.zap).not.toHaveBeenCalled();
    l.press('ok');
    expect(l.playback.play).toHaveBeenCalledTimes(2);
    expect(lastPlayed(l)).toMatchObject({
      item: { id: '3' },
      itemKey: keyOf('3'),
      zapList: { listId: 'category:100', index: 2 },
    });
    expect(guideOpen(l)).toBe(false);
    expect(banner(l)).toContain('Channel 3');
    expect(l.focused()).toBe('picture');
  });

  it('OK on the playing channel closes the list and keeps the stream (DESIGN.md §8.5)', async () => {
    const l = await watching();
    await openList(l);
    l.press('ok');
    expect(guideOpen(l)).toBe(false);
    // The controller adopts the same channel's context with no new stream.
    expect(lastPlayed(l)).toMatchObject({ item: { id: '2' } });
  });

  it.each([
    ['paused by the platform, it plays', { paused: true, down: 0 }, 1],
    ['playing, it is left alone', { paused: false, down: 0 }, 0],
    ['another one: its own start, nothing to resume', { paused: true, down: 1 }, 0],
  ])('OK on the channel already there: %s (AND-04)', async (_name, now, resumed) => {
    const l = await watching();
    await openList(l);
    // As the controller: the channel already there takes the new context and stays as it is.
    l.playback.play.mockImplementation((ctx) => {
      const before = l.playback.state.get();
      const same = before.s === 'playing' && before.ctx.itemKey === ctx.itemKey;
      l.playback.state.set(
        same ? { ...before, ctx } : { s: 'starting', ctx, route: ROUTE, since: 0 },
      );
      return Promise.resolve();
    });
    // A call, or another app that takes the sound, while the list is open.
    sync(() => l.playback.playing({ paused: now.paused }));
    for (let i = 0; i < now.down; i += 1) l.press('down');
    l.press('ok');
    expect(guideOpen(l)).toBe(false);
    expect(l.playback.play).toHaveBeenCalledTimes(2);
    expect(l.playback.togglePause).toHaveBeenCalledTimes(resumed);
  });

  it('Right on a row opens that channel’s sheet on its favourite; OK toggles it (US-25 AC1; J6)', async () => {
    const l = await watching();
    await openList(l);
    l.press('down');
    l.press('right');
    await settle();
    expect(l.focused()).toBe('live-channel.favourite');
    l.press('ok');
    await settle();
    expect(l.store.stored.has(keyOf('3'))).toBe(true);
    expect(document.body.textContent).toContain('Channel added to Favourites');
    if (l.focused() !== 'guide-list') l.press('back');
    await settle();
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(2);
    expect(guideOpen(l)).toBe(true);
    expect(l.playback.play).toHaveBeenCalledTimes(1);
  });

  it('Back closes that sheet alone, then the list; after 10 s both are gone', async () => {
    const l = await watching();
    await openList(l);
    l.press('right');
    await settle();
    expect(l.focused()).toBe('live-channel.favourite');
    l.press('back');
    await settle();
    expect(l.focused()).toBe('guide-list');
    expect(guideOpen(l)).toBe(true);
    l.press('right');
    await settle();
    sync(() => l.clock.advance(GUIDE_IDLE_MS));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(guideOpen(l)).toBe(false);
    expect(l.focused()).toBe('picture');
  });

  it('closes after 10 s without input; each key starts the count again (US-21 AC4)', async () => {
    const l = await watching();
    await openList(l);
    l.clock.advance(GUIDE_IDLE_MS - 1);
    l.press('down');
    sync(() => l.clock.advance(GUIDE_IDLE_MS - 1));
    expect(guideOpen(l)).toBe(true);
    sync(() => l.clock.advance(1));
    expect(guideOpen(l)).toBe(false);
    expect(l.focused()).toBe('picture');
    expect(l.playback.play).toHaveBeenCalledTimes(1);
  });

  it('CH± move a page, never a channel (05 §6.2)', async () => {
    const l = await watching({ size: 40 });
    await openList(l);
    expect(l.index()).toBe(1);
    l.press('channelDown');
    const paged = l.index() ?? 0;
    expect(paged).toBeGreaterThan(2);
    l.press('channelUp');
    expect(l.index()).toBeLessThan(paged);
    expect(l.playback.zap).not.toHaveBeenCalled();
    expect(l.playback.play).toHaveBeenCalledTimes(1);
  });

  it('Stop leaves the player from the list (05 §6.2)', async () => {
    const l = await watching();
    await openList(l);
    l.press('stop');
    await settle();
    expect(l.heading()).toBe('Category 1 · 5 channels');
    expect(l.playback.stop).toHaveBeenCalled();
  });
});

describe('TV: the categories (US-21 AC3; 05 §5.4)', () => {
  it('Left opens them beside the list on the shown category; Right goes back', async () => {
    const l = await watching();
    await openList(l);
    l.press('left');
    expect(l.focused()).toBe('guide-rail');
    expect(l.index()).toBe(0);
    // Beside the list (TV): both panels.
    expect(l.host.textContent).toContain('Categories');
    expect(byId(l, 'guide-title').textContent).toContain('Category 1');
    l.press('right');
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(1);
    expect(l.host.textContent).not.toContain('Categories');
  });

  it('OK on another shows its channels; OK there tunes with that list; Up then zaps within it', async () => {
    const l = await watching();
    await openList(l);
    l.press('left');
    l.press('down');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(0);
    expect(byId(l, 'guide-title').textContent).toContain('Category 2');
    expect(rowText(l, 'guide-list', 0)).toContain('Channel 101');
    // Browsing another category changed no channel.
    expect(l.playback.play).toHaveBeenCalledTimes(1);
    l.press('down');
    l.press('ok');
    expect(lastPlayed(l)).toMatchObject({
      item: { id: '102' },
      zapList: { listId: 'category:101', index: 1 },
    });
    sync(() => l.playback.playing());
    l.press('up');
    l.clock.advance(400);
    expect(l.playback.tuned.map((ctx) => ctx.item.id)).toEqual(['103']);
  });

  it('Left while they load: the list keeps the focus, which moves to them once they come', async () => {
    const l = await watching();
    const answer = deferred<Cached<Category[]>>();
    l.catalogue.categories.mockReturnValueOnce(answer.promise);
    await openList(l);
    expect(byId(l, 'guide-title').textContent).toContain('Channels');
    l.press('left');
    expect(l.focused()).toBe('guide-list');
    expect(l.host.textContent).toContain('Loading the categories…');
    answer.resolve(cached(categories(3)));
    await settle();
    expect(l.focused()).toBe('guide-rail');
    expect(l.index()).toBe(0);
    expect(byId(l, 'guide-title').textContent).toContain('Category 1');
  });

  it('Back closes the topmost panel only, then the list, then leaves (05 §5.2 row 3)', async () => {
    const l = await watching();
    await openList(l);
    l.press('left');
    l.press('back');
    expect(guideOpen(l)).toBe(true);
    expect(l.focused()).toBe('guide-list');
    expect(l.host.textContent).not.toContain('Categories');
    l.press('back');
    expect(guideOpen(l)).toBe(false);
    expect(l.focused()).toBe('picture');
    expect(l.playback.stop).not.toHaveBeenCalled();
    l.press('back');
    await settle();
    expect(l.heading()).toBe('Category 1 · 5 channels');
  });

  it('Back to Live TV lands on the category and channel chosen over the video', async () => {
    const l = await watching();
    await openList(l);
    l.press('left');
    l.press('down');
    l.press('down');
    l.press('ok');
    await settle();
    l.press('down');
    l.press('ok');
    sync(() => l.playback.playing());
    l.press('back');
    await settle();
    expect(l.heading()).toBe('Category 3 · 5 channels');
    expect(l.focused()).toBe('channels-102');
    expect(l.index()).toBe(1);
  });
});

describe('the mouse and the finger (US-21 AC1; 05 §4.11.4, §5.6)', () => {
  it('desktop: the List button opens it; a click on a row switches; ✕ and a click beside it close it', async () => {
    const l = await watching({ uiMode: 'desktop' });
    sync(() => l.button('Channel list').click());
    expect(guideOpen(l)).toBe(true);
    sync(() => (rowsOf(l, 'guide-list')[3] as HTMLElement).click());
    expect(lastPlayed(l)).toMatchObject({ item: { id: '4' } });
    expect(guideOpen(l)).toBe(false);
    sync(() => l.button('Channel list').click());
    sync(() => byId(l, 'guide-close').click());
    expect(guideOpen(l)).toBe(false);
    sync(() => l.button('Channel list').click());
    sync(() => l.host.querySelector<HTMLButtonElement>(`.${styles.picture ?? 'none'}`)?.click());
    expect(guideOpen(l)).toBe(false);
    expect(l.playback.play).toHaveBeenCalledTimes(2);
  });

  it('touch: one panel at a time; the title shows the categories, a category its channels', async () => {
    const l = await watching({ uiMode: 'touch' });
    sync(() => l.button('Channel list').click());
    await settle();
    expect(guideOpen(l)).toBe(true);
    sync(() => byId(l, 'guide-title').click());
    expect(l.host.querySelector('[data-focus-id$="/guide-list"]')).toBeNull();
    expect(l.host.textContent).toContain('Categories');
    sync(() => (rowsOf(l, 'guide-rail')[2] as HTMLElement).click());
    await settle();
    expect(l.host.querySelector('[data-focus-id$="/guide-rail"]')).toBeNull();
    expect(rowText(l, 'guide-list', 0)).toContain('Channel 201');
    sync(() => (rowsOf(l, 'guide-list')[0] as HTMLElement).click());
    expect(lastPlayed(l)).toMatchObject({ item: { id: '201' } });
    expect(guideOpen(l)).toBe(false);
  });
});

describe('now and next on the rows (US-23b; 05 §4.11.3)', () => {
  const MINUTE = 60_000;
  /** Every channel with an EPG ID answers "Show <id>" on now; channel 3 has no guide. */
  function guided(catalogue: FakeCatalogue): void {
    provider()(catalogue);
    catalogue.nowNext.mockImplementation(([item]) => {
      const id = item?.id ?? '';
      const list: Programme[] =
        id === '3' ? [] : [programme(`epg-${id}`, `Show ${id}`, 0, 30 * MINUTE)];
      return Promise.resolve(new Map([[id, list]]));
    });
  }

  it.each(['tv', 'touch'] as const)(
    '%s: the programme on now under the name once the rows stay; none without a guide',
    async (uiMode) => {
      const l = await watching({ uiMode, setup: guided });
      const before = l.catalogue.nowNext.mock.calls.length;
      if (uiMode === 'tv') await openList(l);
      else {
        sync(() => l.button('Channel list').click());
        await settle();
      }
      // The TV's table asked for the channel's own already.
      expect(rowText(l, 'guide-list', 0)).not.toContain('Show 1');
      l.clock.advance(EPG_DELAY_MS);
      await settle();
      // The TV paints its rows once a frame.
      sync(() => dom.frames());
      expect(l.catalogue.nowNext.mock.calls.length).toBeGreaterThan(before);
      expect(rowText(l, 'guide-list', 0)).toContain('Show 1');
      expect(rowText(l, 'guide-list', 1)).toContain('Show 2');
      expect(rowText(l, 'guide-list', 2)).toContain('Channel 3');
      expect(rowText(l, 'guide-list', 2)).not.toContain('Show');
      // The TV's line says so once its guide has answered nothing, as for a channel without one.
      const unknown = rowText(l, 'guide-list', 2).includes(playerEn['player.guide.unknown']);
      expect(unknown).toBe(uiMode === 'tv');
    },
  );

  it('the panels closed: their requests stop', async () => {
    const l = await watching({
      setup: (catalogue) => {
        provider()(catalogue);
        catalogue.nowNext.mockReturnValue(new Promise(() => undefined));
      },
    });
    await openList(l);
    l.clock.advance(EPG_DELAY_MS);
    const asked = l.catalogue.nowNext.mock.calls.length;
    const last = l.catalogue.nowNext.mock.lastCall?.[1]?.signal;
    expect(last?.aborted).toBe(false);
    l.press('back');
    await settle();
    expect(guideOpen(l)).toBe(false);
    expect(last?.aborted).toBe(true);
    // The table over the picture asks for the two channels beside this one alone.
    l.clock.advance(EPG_DELAY_MS);
    expect(l.catalogue.nowNext.mock.calls.length).toBeLessThanOrEqual(asked + 2);
  });

  it('TV: the focused row’s number and programme read on the linen fill (05 §2.8)', () => {
    // The focus opens on the playing row, so its programme is the first one seen. happy-dom
    // computes no colour: both take the soft colour, which the focus turns to ink on its control
    // (components/focus-fill.browser.test.tsx measures it).
    const soft = (part: string): RegExp =>
      new RegExp(`\\n\\.${part} \\{[^}]*\\scolor: var\\(--color-text-secondary\\);`);
    expect(rowsCss).toMatch(soft('number'));
    // The programme wears the shared class (UTILITY_CLASSES.secondary), the number the row's own.
    expect(baseCss).toMatch(soft('secondaryText'));
    expect(focusRingCss).toMatch(
      /\.focusFill\.is-focused \{[^}]*--color-text-secondary: var\(--color-text-inverse-soft\);/,
    );
  });
});

describe('a failed channel (US-51c; OD-14 item 3): the list from its row, with no Back first', () => {
  /** The channel on screen fails: its panel in the controls, over the row. */
  function fails(l: Live): void {
    const ctx = lastPlayed(l);
    if (ctx === undefined) throw new Error('nothing played');
    sync(() => l.playback.state.set({ s: 'releasing', reason: 'error' }));
    sync(() =>
      l.playback.state.set({
        s: 'failed',
        ctx,
        error: appError('STREAM_FAILED', 'play'),
        external: [],
      }),
    );
  }

  it('TV: Right reaches List; OK opens the list over the video; Back gives the focus to the panel', async () => {
    const l = await watching();
    fails(l);
    expect(l.focused()).toBe('retry');
    l.press('right');
    expect(l.focused()).toBe('guide-open');
    l.press('ok');
    await settle();
    expect(guideOpen(l)).toBe(true);
    expect(l.focused()).toBe('guide-list');
    // The controls and the panel make way for it.
    expect(l.host.querySelector('[data-shown]')).toBeNull();
    l.press('back');
    expect(guideOpen(l)).toBe(false);
    expect(l.focused()).toBe('retry');
    expect(l.playback.stop).not.toHaveBeenCalled();
  });

  it('open over the failure, a tap on the picture closes it and the picture says so; closed, it has no name again (CHORE-PLAYER-12)', async () => {
    const l = await watching({ uiMode: 'touch' });
    const picture = l.host.querySelector<HTMLButtonElement>(`.${styles.picture ?? 'none'}`);
    if (picture === null) throw new Error('no picture');
    fails(l);
    expect(picture.getAttribute('aria-hidden')).toBe('true');
    sync(() => l.button('Channel list').click());
    await settle();
    expect(picture.getAttribute('aria-hidden')).toBeNull();
    expect(picture.getAttribute('aria-label')).toBe('Close the channel list');
    sync(() => picture.click());
    expect(guideOpen(l)).toBe(false);
    expect(picture.getAttribute('aria-hidden')).toBe('true');
    expect(picture.hasAttribute('aria-label')).toBe(false);
    expect(l.host.textContent).toContain('stopped');
  });

  it('a channel chosen there plays through the zap path; the panel goes', async () => {
    const l = await watching({ uiMode: 'touch' });
    fails(l);
    expect(l.host.textContent).toContain('stopped');
    sync(() => l.button('Channel list').click());
    await settle();
    expect(guideOpen(l)).toBe(true);
    sync(() => (rowsOf(l, 'guide-list')[3] as HTMLElement).click());
    expect(lastPlayed(l)).toMatchObject({ item: { id: '4' } });
    expect(guideOpen(l)).toBe(false);
    expect(banner(l)).toContain('Channel 4');
    expect(l.host.textContent).not.toContain('stopped');
  });
});

describe('French', () => {
  it('names the title’s action and the unknown programme in French', async () => {
    const l = await watching({
      locale: 'fr-FR',
      setup: (catalogue) => {
        provider()(catalogue);
        // Channels that the provider's guide doesn't have.
        catalogue.items.mockImplementation((_kind, id) =>
          Promise.resolve(cached(listOf(id).map((item) => ({ ...item, epgChannelId: '' })))),
        );
      },
    });
    await openList(l);
    expect(byId(l, 'guide-title').textContent).toContain('Afficher les catégories');
    expect(rowText(l, 'guide-list', 0)).toContain('Programme inconnu');
  });
});
