// Live TV as the TV draws it (UI-21; 05 §3.2, §4.6), in the real shell, header, focus engine and
// virtualiser: the stage, the painted rows and their names, the wall's words with the focus, the plate in
// the window, the star, and who gets it. Placeholders only: made-up IDs and names.
import { writable } from '@salon/core/app';
import type { Programme } from '@salon/core/domain';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { componentsEn } from '../../components/messages.en.ts';
import { drawing, installDom, type Dom } from '../../virtual/test-support.tsx';
import { loadRace } from '../../virtual/virtual-view.tsx';
import {
  cached,
  categories,
  channels,
  deferred,
  fakeLanguages,
  fakeLibraryStore,
  favourite,
  programme,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
  type LiveOptions,
} from './test-support.tsx';
import { openChannelSheet, type SheetChannels } from './channel-sheet.tsx';
import { SLOW_MS } from './live-view.ts';
import { viewOf } from './views.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
  // A race writes it, and the input source, which isn't here, takes it back at the key-up.
  document.documentElement.removeAttribute(KEY_REPEAT_ATTRIBUTE);
});

const MINUTE = 60_000;

function standard(catalogue: FakeCatalogue): void {
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(40)));
}

function guide(catalogue: FakeCatalogue): void {
  standard(catalogue);
  catalogue.nowNext.mockImplementation((asked) => {
    const lists = asked.map(({ id }): [string, Programme[]] => [
      id,
      [
        programme(`epg-${id}`, `Show ${id}`, 0, 30 * MINUTE),
        programme(`epg-${id}`, `Later ${id}`, 30 * MINUTE, 60 * MINUTE),
      ],
    ]);
    return Promise.resolve(new Map(lists));
  });
}

const onTv = (options: LiveOptions = {}): Promise<Live> =>
  startLive({ uiMode: 'tv', setup: standard, ...options });

const stage = (l: Live, part: string): HTMLElement | null =>
  l.host.querySelector<HTMLElement>(`[data-stage='${part}']`);
const wall = (l: Live): string[] =>
  [...(stage(l, 'words')?.querySelectorAll('p') ?? [])].map((p) => p.textContent ?? '');
/** An arrow already pressed is held for `ms` more: a repeat every 50 ms, and a frame each. */
function held(l: Live, ms: number): void {
  for (let gone = 0; gone < ms; gone += 50) {
    sync(() => l.clock.advance(50));
    sync(() => dom.frames());
    l.press('down', 'repeat');
  }
}
const plain = (text = ''): string => text.replace(/[\u2066-\u2069]/g, '');
const focusedRow = (l: Live): Element | null => l.host.querySelector('main .is-focused');

describe('who gets it', () => {
  it('the TV’s layout chosen in Settings, and the desktop’s again: the category stays (US-15)', async () => {
    // The first test of the file: nothing has loaded the TV's look, so it is the screen that asks for it.
    expect(viewOf('tv').views.get()).toBeNull();
    const l = await startLive({ setup: standard, uiMode: 'desktop' });
    l.press('left');
    l.press('down');
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(l.focused()).toBe('channels-101');
    const choose = async (mode: 'tv' | 'desktop'): Promise<void> => {
      await l.open('/settings');
      sync(() => void l.shell.context.ui.choose(mode).catch(() => undefined));
      await settle();
      await l.open('/live');
    };
    await choose('tv');
    await vi.waitFor(() => expect(viewOf('tv').views.get()).not.toBeNull());
    await settle();
    expect(stage(l, 'words')).not.toBeNull();
    expect([l.heading(), l.focused()]).toEqual(['Category 2 · 40 channels', 'channels-101']);
    await choose('desktop');
    expect(stage(l, 'words')).toBeNull();
    expect([l.heading(), l.focused()]).toEqual(['Category 2 · 40 channels', 'channels-101']);
  });

  it('a TV: its words and its window on the frame, rows painted', async () => {
    const l = await onTv();
    expect(stage(l, 'words')).not.toBeNull();
    expect(stage(l, 'window')).not.toBeNull();
    expect(document.documentElement.dataset['light']).toBe('live');
    expect(l.rows()).toBeGreaterThan(6);
  });

  it('on the frame every TV has: one still layer, the table where the list says', async () => {
    const l = await onTv();
    expect(l.host.querySelectorAll('[data-stage="behind"]')).toHaveLength(1);
    expect(l.host.querySelector<HTMLElement>('[data-top]')?.dataset['top']).toBe('376');
  });

  it.each(['desktop', 'touch'] as const)('not the %s layout', async (uiMode) => {
    const l = await startLive({ setup: standard, uiMode });
    expect(stage(l, 'words')).toBeNull();
    expect(l.rows()).toBeGreaterThan(0);
  });
});

/** The categories whose channels were asked for since the last look. */
function opened({ catalogue }: Live): string[] {
  const ids = catalogue.items.mock.calls.map(([, id]) => id);
  catalogue.items.mockClear();
  return ids;
}

describe('the rail opens the category the remote rests on (05 §5.3 rule 5)', () => {
  const onRail = async (options: LiveOptions = {}): Promise<Live> => {
    await loadRace();
    const l = await onTv({
      setup: (catalogue) => {
        standard(catalogue);
        catalogue.categories.mockResolvedValue(cached(categories(300)));
      },
      ...options,
    });
    l.press('left');
    opened(l);
    return l;
  };

  it('an arrow held: nothing, then the one it stops on, 300 ms after the key is up', async () => {
    const l = await onRail();
    l.press('down');
    held(l, 3_000);
    await settle();
    expect(l.index()).toBeGreaterThan(40);
    expect(opened(l)).toEqual([]);
    l.press('down', 'up');
    sync(() => l.clock.advance(299));
    expect(opened(l)).toEqual([]);
    sync(() => l.clock.advance(1));
    expect(opened(l)).toEqual([String(100 + (l.index() ?? 0))]);
    sync(() => l.clock.advance(5_000));
    expect(opened(l)).toEqual([]);
  });

  it('two quick presses are one read; a press that is not up yet waits', async () => {
    const l = await onRail();
    l.press('down');
    sync(() => l.clock.advance(350));
    expect(opened(l)).toEqual([]);
    l.press('down', 'up');
    sync(() => l.clock.advance(200));
    l.press('down');
    l.press('down', 'up');
    // 550 ms after the one before: one and a half times that.
    sync(() => l.clock.advance(824));
    expect(opened(l)).toEqual([]);
    sync(() => l.clock.advance(1));
    expect(opened(l)).toEqual(['102']);
  });

  /** `count` presses, one every `pace` ms, each let go after 80. */
  const steps = (l: Live, count: number, pace: number): void => {
    for (let step = 0; step < count; step += 1) {
      l.press('down');
      sync(() => l.clock.advance(80));
      l.press('down', 'up');
      if (step < count - 1) sync(() => l.clock.advance(pace - 80));
    }
  };

  it.each([
    [150, 300],
    [400, 600],
    [600, 900],
    // A second at most, and that is from the press.
    [900, 920],
  ])('a press every %i ms: none opens under the next, the last after %i', async (pace, wait) => {
    const l = await onRail();
    // The first is a lone press until the second comes: it may open.
    steps(l, 2, pace);
    opened(l);
    sync(() => l.clock.advance(pace - 80));
    steps(l, 6, pace);
    expect(opened(l)).toEqual([]);
    sync(() => l.clock.advance(wait - 1));
    expect(opened(l)).toEqual([]);
    sync(() => l.clock.advance(1));
    expect(opened(l)).toEqual(['108']);
  });

  it('a second of rest, and a press is a lone one again: 300 ms', async () => {
    const l = await onRail();
    steps(l, 4, 600);
    sync(() => l.clock.advance(920));
    expect(opened(l)).toEqual(['101', '104']);
    steps(l, 1, 0);
    sync(() => l.clock.advance(300));
    expect(opened(l)).toEqual(['105']);
  });

  it('a remote that never says a key is up: 1 s after the last step', async () => {
    const l = await onRail();
    // Not one key-up so far, so each `down` is a press of its own (virtual DESIGN.md §17).
    l.press('down');
    sync(() => l.clock.advance(900));
    l.press('down');
    sync(() => l.clock.advance(999));
    expect(opened(l)).toEqual([]);
    sync(() => l.clock.advance(1));
    expect(opened(l)).toEqual(['102']);
  });

  it('Right before it has opened: it opens at once, and the focus goes into its list', async () => {
    const l = await onRail();
    l.press('down');
    l.press('down', 'up');
    l.press('right');
    l.press('right', 'up');
    expect(opened(l)).toEqual(['101']);
    expect(l.focused()).toBe('rail');
    await settle();
    expect(l.focused()).toBe('channels-101');
    // Open already: Right is an arrow like any other.
    l.press('left');
    l.press('right');
    expect(l.focused()).toBe('channels-101');
    expect(opened(l)).toEqual([]);
  });

  it('Right while it is still loading: into its list when it comes, held or not', async () => {
    const l = await onRail();
    const wait = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    l.catalogue.items.mockReturnValue(wait.promise);
    l.press('down');
    l.press('down', 'up');
    sync(() => l.clock.advance(300));
    expect(opened(l)).toEqual(['101']);
    l.press('right');
    l.press('right', 'repeat');
    l.press('right', 'up');
    expect(l.focused()).toBe('rail');
    wait.resolve(cached(channels(40)));
    await settle();
    expect(l.focused()).toBe('channels-101');
    expect(opened(l)).toEqual([]);
  });

  it('Right once it is slow: to its Cancel; Up from there is the top line', async () => {
    const l = await onRail({ languages: fakeLanguages().service });
    l.catalogue.items.mockReturnValue(deferred<never>().promise);
    l.press('down');
    l.press('down', 'up');
    sync(() => l.clock.advance(300));
    sync(() => l.clock.advance(SLOW_MS));
    l.press('right');
    expect(l.focused()).toBe('cancel');
    l.press('left');
    expect(l.focused()).toBe('rail');
    l.press('right');
    l.press('up');
    expect(l.engine.focused.get()?.id).toBe('header/tab.live');
  });
});

describe('the rows and the wall', () => {
  it('Down on the last row stays on it; Up from the first reaches the top line, with no toolbar', async () => {
    const l = await onTv({ languages: fakeLanguages().service });
    const list = l.engine.focused.get()?.id ?? '';
    sync(() => l.engine.focus(list, { index: 39 }));
    l.press('down');
    expect([l.focused(), l.index()]).toEqual(['channels-100', 39]);
    sync(() => l.engine.focus(list, { index: 0 }));
    l.press('up');
    expect(l.engine.focused.get()?.id).toBe('header/tab.live');
  });

  it('the focus is on a real row, and the wall says its channel in the same frame', async () => {
    const l = await onTv();
    expect(l.focused()).toBe('channels-100');
    expect(wall(l)).toEqual(['Channel 1', expect.stringContaining('Category 1')]);
    // Nothing known of what is on: the name has the programme's room.
    expect(focusedRow(l)?.hasAttribute('data-bare')).toBe(true);
    l.press('down');
    expect(l.index()).toBe(1);
    expect(focusedRow(l)?.textContent).toContain('Channel 2');
    expect(document.activeElement).toBe(focusedRow(l));
    expect(wall(l)[0]).toBe('Channel 2');
    expect(l.host.querySelectorAll('main .is-focused')).toHaveLength(1);
    // The row again, on the focus's layer: no Tab stop in what a screen reader isn't told of.
    const copies = [...l.host.querySelectorAll('main [aria-hidden="true"] button')];
    expect(copies.map((copy) => copy.getAttribute('tabindex'))).toEqual(['-1']);
  });

  it('what is on: in the row and on the wall, with when it ends and what comes next', async () => {
    const l = await onTv({ setup: guide });
    sync(() => l.clock.advance(1_000));
    await settle();
    // What the rows show changed: they are written in the next frame, all together.
    sync(() => dom.frames());
    expect(wall(l)[0]).toBe('Show 1');
    expect(wall(l)[1]).toContain('Channel 1');
    expect(wall(l)[1]).toContain('Later 1');
    expect(focusedRow(l)?.textContent).toContain('Show 1');
    expect(focusedRow(l)?.hasAttribute('data-bare')).toBe(false);
  });

  it('on the categories the wall says the open one, and how many channels', async () => {
    const l = await onTv();
    l.press('left');
    expect(l.focused()).toBe('rail');
    expect(wall(l)).toEqual(['Category 1', '40 channels']);
  });

  it('an arrow held crosses a long rail as it crosses a long list, and says where it is', async () => {
    await loadRace();
    const many = (catalogue: FakeCatalogue): void => {
      standard(catalogue);
      catalogue.categories.mockResolvedValue(cached(categories(1_800)));
    };
    const l = await onTv({ setup: many });
    l.press('left');
    l.press('down');
    for (let n = 0; n < 9; n += 1) l.press('down', 'repeat');
    expect(l.index()).toBe(1);
    held(l, 6_000);
    expect(l.focused()).toBe('rail');
    expect(l.index()).toBeGreaterThan(400);
    expect(l.host.querySelector('main nav')?.textContent).toContain('of 1,800');
    l.press('down', 'up');
  });

  it('nothing is loaded for a row that goes by: what is on, at rest', async () => {
    await loadRace();
    const l = await onTv({
      setup: (catalogue) => {
        guide(catalogue);
        catalogue.categories.mockResolvedValue(cached(categories(300)));
        catalogue.items.mockResolvedValue(cached(channels(300)));
      },
    });
    sync(() => l.clock.advance(1_000));
    await settle();
    const { nowNext } = l.catalogue;
    nowNext.mockClear();
    l.press('down');
    held(l, 3_000);
    await settle();
    expect(l.index()).toBeGreaterThan(40);
    expect(nowNext).not.toHaveBeenCalled();
    expect(l.playback.play).not.toHaveBeenCalled();
    l.press('down', 'up');
    const rest = l.index();
    sync(() => l.clock.advance(1_000));
    await settle();
    expect(l.index()).toBe(rest);
    // Of the 40 and more that went by, only the rows around it are asked for.
    const asked = nowNext.mock.calls.flatMap(([rows]) => rows.map(({ id }) => Number(id)));
    expect(asked).toContain(Number(rest) + 1);
    expect(asked.every((id) => Math.abs(id - Number(rest) - 1) < 16)).toBe(true);
  });

  it('a favourite has its star, and its name says so; the row has no control but itself', async () => {
    const l = await onTv({
      library: fakeLibraryStore([favourite(channels(1)[0]!, 1)]),
      open: '/live/c/100',
    });
    expect(l.row('Channel 1').hasAttribute('data-favourite')).toBe(true);
    expect(l.row('Channel 1').textContent).toContain(`, ${componentsEn['components.favourite']}`);
    expect(l.row('Channel 2').hasAttribute('data-favourite')).toBe(false);
    expect(l.row('Channel 2').textContent).not.toContain(componentsEn['components.favourite']);
    expect(l.row('Channel 1').closest('li')?.querySelectorAll('button')).toHaveLength(1);
  });

  it('while a category loads the wall says which, after half a second, and keeps the last plate', async () => {
    const l = await onTv();
    const wait = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    l.catalogue.items.mockReturnValue(wait.promise);
    const plate = stage(l, 'window')?.textContent;
    l.press('left');
    l.press('down');
    l.press('ok');
    l.press('ok', 'up');
    expect(wall(l)).toEqual(['Category 2', '']);
    sync(() => l.clock.advance(499));
    expect(wall(l)[1]).toBe('');
    sync(() => l.clock.advance(1));
    expect(plain(wall(l)[1])).toBe('Loading Category 2…');
    expect(stage(l, 'window')?.textContent).toBe(plate);
    wait.resolve(cached([]));
    await settle();
    expect(wall(l)).toEqual(['Category 2', '0 channels']);
    // Nothing to show there: no window.
    sync(() => l.clock.advance(300));
    expect(stage(l, 'window')).toBeNull();
  });

  it('the next category’s rows, made of the last one’s, are what they would be made new', async () => {
    const image = (n: string): string => `http://provider.example:8080/${n}.png`;
    // The last one's channels are all in Favourites, on air, numbered, with a logo; of the next, every other
    // has a logo, and no number.
    const last = channels(40).map((row) => ({ ...row, image: image(row.id) }));
    const next = channels(30, 201).map((row, i) => {
      if (i % 2 === 1) return row;
      const { kind, id, name, title, categoryIds } = row;
      return { kind, id, name, title, categoryIds, image: image(id) };
    });
    const drawn = async (before: typeof last): Promise<readonly unknown[]> => {
      const l = await onTv({
        library: fakeLibraryStore(before.map((row, i) => favourite(row, i))),
        setup(catalogue) {
          guide(catalogue);
          const programmes = catalogue.nowNext.getMockImplementation();
          catalogue.nowNext.mockImplementation((asked, ...rest) =>
            (programmes ?? catalogue.nowNext)(
              asked.filter(({ id }) => Number(id.replace(/\D/g, '')) <= 40),
              ...rest,
            ),
          );
          catalogue.items.mockImplementation((_kind, id) =>
            Promise.resolve(cached(id === '100' ? before : next)),
          );
        },
      });
      const look = async (): Promise<void> => {
        sync(() => l.clock.advance(1_000));
        await settle();
        l.host
          .querySelectorAll('main img[src]')
          .forEach((img) => img.dispatchEvent(new Event('load')));
        sync(() => dom.frames());
      };
      await look();
      const old = [...l.host.querySelectorAll('main li')].filter(
        (li) => li.querySelector('[data-favourite]') !== null,
      );
      const rail = `${(l.engine.focused.get()?.id ?? '').split('/')[0] ?? ''}/rail`;
      for (let at = 0; at < 4; at += 1) {
        if (document.activeElement?.textContent?.includes('Category 2') === true) break;
        sync(() => l.engine.focus(rail, { index: at }));
      }
      l.press('right');
      await look();
      expect([l.focused(), l.index()]).toEqual(['channels-101', 0]);
      const list = focusedRow(l)?.closest('ul');
      const rows = [...(list?.querySelectorAll('li:not([hidden])') ?? [])];
      const place = (li: Element): number => Number(li.getAttribute('aria-posinset'));
      return [
        old.length > 5 && rows.every((row) => old.includes(row)),
        rows.sort((a, b) => place(a) - place(b)).map(drawing),
        drawing(list?.lastElementChild),
      ];
    };
    const [had, ...again] = await drawn(last);
    stopLive();
    const [none, ...fresh] = await drawn([]);
    expect([had, none]).toEqual([true, false]);
    expect(again).toEqual(fresh);
    expect(fresh[0]).toHaveLength(14);
  });

  it('OK on a row plays it', async () => {
    const l = await onTv();
    l.press('down');
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(l.writes[l.writes.length - 1]).toContain('/play');
  });

  it('the plate comes into the window once the focus rests', async () => {
    const l = await onTv();
    const letters = (): string => stage(l, 'window')?.textContent ?? '';
    expect(letters()).not.toBe('');
    l.press('down');
    l.press('down');
    const before = letters();
    sync(() => l.clock.advance(299));
    expect(letters()).toBe(before);
    sync(() => l.clock.advance(1));
    expect(letters()).not.toBe('');
  });

  it('leaving takes the light with it', async () => {
    const l = await onTv();
    await l.open('/settings');
    expect(document.documentElement.dataset['light']).not.toBe('live');
    expect(stage(l, 'words')).toBeNull();
  });
});

describe('the channel’s sheet (J6; 05 §4.6)', () => {
  const sheet = (): HTMLElement | null => document.querySelector('[role="dialog"]');

  it('Right opens it, the favourite first; OK adds it, and the focus is back on the row', async () => {
    const l = await onTv();
    l.press('down');
    const row = focusedRow(l);
    l.press('right');
    await settle();
    expect(l.focused()).toBe('live-channel.favourite');
    expect(sheet()?.querySelector('h2')?.textContent).toContain('Channel 2');
    // The row it is about, while the sheet has the focus.
    expect(row?.hasAttribute('data-open')).toBe(true);
    expect(wall(l)[0]).toBe('Channel 2');
    l.press('right', 'up');
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    sync(() => dom.frames());
    expect(sheet()).toBeNull();
    expect([l.focused(), l.index()]).toEqual(['channels-100', 1]);
    expect(row?.hasAttribute('data-open')).toBe(false);
    expect(row?.hasAttribute('data-favourite')).toBe(true);
    expect(l.store.stored.size).toBe(1);
  });

  it('Back closes it and changes nothing', async () => {
    const l = await onTv();
    l.press('right');
    await settle();
    l.press('back');
    await settle();
    expect(sheet()).toBeNull();
    expect([l.focused(), l.index()]).toEqual(['channels-100', 0]);
    expect(l.store.stored.size).toBe(0);
  });

  it('Right held from the categories stops in the list: it opens nothing', async () => {
    const l = await onTv();
    l.press('left');
    l.press('right');
    expect(l.focused()).toBe('channels-100');
    l.press('right', 'repeat');
    l.press('right', 'repeat');
    await settle();
    expect(sheet()).toBeNull();
  });

  it('a right click opens it too, not the browser’s menu', async () => {
    const l = await onTv();
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => l.row('Channel 3').dispatchEvent(menu));
    await settle();
    expect(menu.defaultPrevented).toBe(true);
    expect(sheet()?.querySelector('h2')?.textContent).toContain('Channel 3');
  });

  it('another screen opens it with its own channels, without Live TV’s model', async () => {
    const l = await onTv();
    const [channel] = channels(1, 9);
    if (channel === undefined) throw new Error('no channel');
    const own: SheetChannels<string> = {
      programmes: writable(new Map([['nine', [programme('epg-9', 'A show', 0, 30 * MINUTE)]]])),
      now: writable(MINUTE),
      starred: writable(() => false),
      stars: false,
      itemOf: () => channel,
      epgKeyOf: (key) => key,
      toggleFavourite: vi.fn(),
      play: vi.fn(),
    };
    sync(() => openChannelSheet(l.shell.context.overlays, own, 'nine'));
    await settle();
    expect(sheet()?.querySelector('h2')?.textContent).toContain('Channel 9');
    expect(sheet()?.querySelector('li')?.textContent).toContain('A show');
    l.press('back');
    await settle();
    expect(sheet()).toBeNull();
    expect([l.focused(), l.index()]).toEqual(['channels-100', 0]);
  });

  it('its evening is six lines, what is on first with its thread', async () => {
    const l = await onTv({
      setup(catalogue) {
        standard(catalogue);
        catalogue.nowNext.mockImplementation((asked) =>
          Promise.resolve(
            new Map(
              asked.map(({ id }): [string, Programme[]] => [
                id,
                Array.from({ length: 9 }, (_, n) =>
                  programme(
                    `epg-${id}`,
                    `Show ${String(n)}`,
                    n * 30 * MINUTE,
                    (n + 1) * 30 * MINUTE,
                  ),
                ),
              ]),
            ),
          ),
        );
      },
    });
    sync(() => l.clock.advance(1_000));
    await settle();
    l.press('right');
    await settle();
    const lines = [...(sheet()?.querySelectorAll('li') ?? [])];
    expect(lines).toHaveLength(6);
    expect(lines[0]?.textContent).toContain('Show 0');
    expect(lines.map((line) => line.querySelector('[dir="ltr"][aria-hidden]') !== null)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

it.todo('the rail: a heading over each language, a count, the countries under the open entry');
