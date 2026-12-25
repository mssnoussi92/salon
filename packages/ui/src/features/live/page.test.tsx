// Live TV on the phone, the Fold and the laptop (UI-17; 05 §4.6, §2.16, §2.17, §5.4) in the real shell,
// focus engine and virtualiser: what stands on the laptop's wall by the keys and by the mouse, a channel's
// sheet and its evening, a row's words on touch, the chips of a household's 1,400 categories, and which
// layout shows what. What was there before the new look: ./live.test.tsx. Placeholders only.
import type { Programme } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { byClass, spokenText } from '../../components/test-support.tsx';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import styles from './page.module.css';
import {
  cached,
  categories,
  channels,
  programme,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
  type LiveOptions,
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
const FOLD = { width: 884, height: 1104 };
const SIDEWAYS = { width: 882, height: 344 };
/** 21:14 on the device's clock, whatever its zone. */
const EVENING = new Date(2026, 0, 5, 21, 14).getTime();

/** Three categories, five channels in each, a guide on all but the third. */
function guided(at: number) {
  return (catalogue: FakeCatalogue): void => {
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    catalogue.items.mockResolvedValue(cached(channels(5)));
    catalogue.nowNext.mockImplementation((asked) => {
      const id = asked[0]?.id ?? '';
      const on: Programme[] = Array.from({ length: 12 }, (_, i) =>
        programme(
          `epg-${id}`,
          i === 0 ? `Show ${id}` : `Later ${id}.${String(i)}`,
          at + (i * 40 - 10) * MINUTE,
          at + (i * 40 + 30) * MINUTE,
        ),
      );
      return Promise.resolve(id === '3' ? new Map() : new Map([[id, on]]));
    });
  };
}

/** Live TV with what is on already there, at this hour of the device. */
async function start(options: LiveOptions = {}, at = 0): Promise<Live> {
  const l = await startLive({ setup: guided(at), at, ...options });
  l.clock.advance(EPG_DELAY_MS);
  await settle();
  return l;
}

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '');
/** The laptop's wall: its title, then its line. */
const wall = (l: Live): string[] =>
  [...l.host.querySelectorAll('[data-focus-id$="/wall/says"] > *')].map((each) =>
    plain(each.textContent),
  );
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const slot = (l: Live): HTMLElement | null => l.host.querySelector('[data-focus-id$="/slot"]');
const mouseOver = (target: Element): void =>
  sync(
    () =>
      void target.dispatchEvent(
        new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }),
      ),
  );

describe('the laptop’s wall (05 §4.6)', () => {
  it('says what is on the channel under the keys, when it ends and what follows', async () => {
    const l = await start();
    expect(wall(l)[0]).toBe('Show 1');
    expect(wall(l)[1]).toMatch(/^Channel 1, ends at .+\. Next, Later 1\.1$/);
    l.press('down');
    expect(wall(l)[0]).toBe('Show 2');
  });

  it('without a guide: the channel and its category', async () => {
    const l = await start();
    l.press('down');
    l.press('down');
    expect(wall(l)).toEqual(['Channel 3', 'Category 1']);
  });

  it('with the keys on the categories: the open one, and how many channels', async () => {
    const l = await start();
    l.press('left');
    expect(wall(l)).toEqual(['Category 1', '5 channels']);
    l.press('down');
    l.clock.advance(SELECT_DELAY_MS);
    await settle();
    expect(wall(l)).toEqual(['Category 2', '5 channels']);
  });

  it('a category that takes a while says so, the last plate still there; an empty one has none', async () => {
    let answer = (): void => undefined;
    const l = await start({
      setup: (catalogue) => {
        guided(0)(catalogue);
        catalogue.items.mockImplementation((_, id) =>
          id === '101'
            ? new Promise((resolve) => {
                answer = () => resolve(cached([]));
              })
            : Promise.resolve(cached(channels(5))),
        );
      },
    });
    const plate = (): Element | null => l.host.querySelector('[data-window="plate"]');
    l.press('left');
    l.press('down');
    l.clock.advance(SELECT_DELAY_MS);
    await settle();
    expect(wall(l)).toEqual(['Category 2']);
    l.clock.advance(500);
    expect(wall(l)).toEqual(['Category 2', plain(liveEn['live.loading']('Category 2'))]);
    expect(plate()).not.toBeNull();
    answer();
    await settle();
    expect(wall(l)).toEqual(['Category 2', '0 channels']);
    expect(plate()).toBeNull();
  });

  it('follows the mouse once it rests on a row; a key gives it back to the focus', async () => {
    const l = await start();
    mouseOver(l.row('Channel 4'));
    expect(wall(l)[0]).toBe('Show 1');
    l.clock.advance(150);
    expect(wall(l)[0]).toBe('Show 4');
    // It passes over a row on its way: nothing.
    mouseOver(l.row('Channel 5'));
    l.clock.advance(100);
    mouseOver(l.row('Channel 2'));
    l.clock.advance(100);
    expect(wall(l)[0]).toBe('Show 4');
    l.clock.advance(50);
    expect(wall(l)[0]).toBe('Show 2');
    l.press('down');
    expect(wall(l)[0]).toBe('Show 2');
    l.press('up');
    expect(wall(l)[0]).toBe('Show 1');
  });
});

describe('a channel’s sheet (J6; 05 §4.6)', () => {
  it('Right, then OK: a favourite in two presses (US-25 AC1); Back comes back to the row', async () => {
    const l = await start();
    l.press('down');
    l.press('right');
    await settle();
    expect(plain(dialog()?.textContent)).toContain('Channel 2');
    expect(l.focused()).toBe('live-channel.favourite');
    l.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(l.store.stored.size).toBe(1);
    expect(l.focused()).toContain('channels-');
    l.press('right');
    await settle();
    expect(l.button(liveEn['live.sheet.remove'])).toBeDefined();
    l.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(l.store.stored.size).toBe(1);
  });

  it('its evening: eight lines with both hours, the one on now first; nothing to focus (US-23 AC2)', async () => {
    const l = await start({}, EVENING);
    l.press('right');
    await settle();
    expect(dialog()?.textContent).toContain(liveEn['live.sheet.tonight']);
    const lines = [...(dialog()?.querySelectorAll('li') ?? [])].map((each) =>
      plain(each.textContent),
    );
    expect(lines).toHaveLength(8);
    expect(lines[0]).toMatch(/^21:04 – 21:44Show 1$/);
    expect(lines[1]).toMatch(/^21:44 – 22:24Later 1\.1$/);
    expect(dialog()?.querySelectorAll('li button, li [tabindex]')).toHaveLength(0);
    l.press('down');
    expect(l.focused()).toBe('live-channel.favourite');
  });

  it('before 18:00 it is headed Today; without a guide there is none', async () => {
    const l = await start({ uiMode: 'touch' }, new Date(2026, 0, 5, 14, 0).getTime());
    const open = async (name: string): Promise<void> => {
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      sync(() => l.row(name).dispatchEvent(menu));
      await settle();
    };
    await open('Channel 1');
    expect(dialog()?.textContent).toContain(liveEn['live.sheet.today']);
    l.press('back');
    await settle();
    await open('Channel 3');
    expect(dialog()?.textContent).toContain(liveEn['live.sheet.add']);
    expect(dialog()?.textContent).not.toContain(liveEn['live.sheet.today']);
  });

  it('⋯ on a row opens it with the mouse', async () => {
    const l = await start();
    sync(() => l.button('Options for \u2068Channel 4\u2069').click());
    await settle();
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Channel 4');
    expect(l.playback.play).not.toHaveBeenCalled();
  });
});

describe('a row on touch (05 §2.16)', () => {
  it('says the channel first to a screen reader; without a guide the channel alone', async () => {
    const l = await start({ uiMode: 'touch' });
    expect(plain(spokenText(l.row('Channel 1')))).toMatch(/^1 Channel 1 ends at .+ Show 1$/);
    expect(plain(spokenText(l.row('Channel 3')))).toBe('3 Channel 3');
  });
});

describe('the categories by layout (05 §3.5, §4.6)', () => {
  it('the phone: chips in the slot, a tap opens one, the last key the whole list', async () => {
    const l = await start({ uiMode: 'touch' });
    expect(l.host.querySelector('main nav')).toBeNull();
    const chips = [...(slot(l)?.querySelectorAll('button') ?? [])];
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'Category 1',
      'Category 2',
      'Category 3',
      '',
    ]);
    sync(() => l.button('Category 3').click());
    await settle();
    expect(l.heading()).toBe('Category 3 · 5 channels');
    expect(l.button('Category 3').getAttribute('aria-current')).toBe('true');
    expect(l.button('Category 1').getAttribute('aria-current')).toBeNull();
  });

  it('1,400 of them: a few chips are drawn, and the open one is among them', async () => {
    const l = await start({
      uiMode: 'touch',
      open: '/live/c/1099',
      setup: (catalogue) => {
        catalogue.categories.mockResolvedValue(cached(categories(1400)));
        catalogue.items.mockResolvedValue(cached(channels(5)));
      },
    });
    const strip = byClass(l.host, styles, 'strip');
    // happy-dom lays nothing out: it says where the finger has taken the line.
    sync(() => {
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 340 });
      // Without a canvas a letter is 9 px: "Category 1000" starts there.
      if (strip !== null) strip.scrollLeft = 150_800;
      strip?.dispatchEvent(new Event('scroll'));
    });
    const drawn = slot(l)?.querySelectorAll('button') ?? [];
    expect(drawn.length).toBeGreaterThan(3);
    expect(drawn.length).toBeLessThan(20);
    expect(l.button('Category 1000').getAttribute('aria-current')).toBe('true');
  });

  it('the phone held sideways: one page, and the slot’s key opens the list', async () => {
    const l = await start({ uiMode: 'touch', viewport: SIDEWAYS });
    expect(l.host.querySelector('main nav')).toBeNull();
    sync(() => l.button(liveEn['live.category.all']).click());
    await settle();
    sync(() => l.row('Category 2').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(l.heading()).toBe('Category 2 · 5 channels');
  });

  it('the Fold opened: the categories on the first page, no chips', async () => {
    const l = await start({ uiMode: 'touch', viewport: FOLD });
    expect(l.host.querySelectorAll('main nav [data-focus-index]')).toHaveLength(3);
    expect(slot(l)).toBeNull();
    sync(() => l.row('Category 2').click());
    await settle();
    expect(l.heading()).toBe('Category 2 · 5 channels');
  });

  it('another layout chosen in Settings keeps the category (US-15)', async () => {
    const l = await start({ uiMode: 'touch', viewport: FOLD, open: '/live/c/101' });
    // No library here to keep the choice: it holds for the page.
    sync(() => void l.shell.context.ui.choose('desktop').catch(() => undefined));
    await settle();
    expect(l.heading()).toBe('Category 2 · 5 channels');
    expect(l.host.querySelector('main nav [aria-current="true"]')?.textContent).toBe('Category 2');
    expect(l.catalogue.categories).toHaveBeenCalledOnce();
  });
});

describe('French', () => {
  it('the wall, a row and the sheet', async () => {
    const l = await start({ locale: 'fr-FR' }, EVENING);
    expect(wall(l)).toEqual(['Show 1', 'Channel 1, fin à 21:44. Ensuite, Later 1.1']);
    l.press('right');
    await settle();
    expect(dialog()?.textContent).toContain(liveFr['live.sheet.add']);
    expect(dialog()?.textContent).toContain(liveFr['live.sheet.tonight']);
  });
});

describe('Salon’s own categories (US-72 PR 7)', () => {
  it.todo('the rail: a heading over each language, a count, the countries under the open entry');
});
