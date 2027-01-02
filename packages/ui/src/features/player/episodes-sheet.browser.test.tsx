// The sheet of the seasons and the episodes on the TV, the phone, the Fold on its side and the laptop
// (US-34b; 05 §4.11.1, §4.11.4), in a real Chromium with the real stylesheets, in French: it opens on the
// episode that plays, in sight; every row and every season whole and apart; a long title on one line; a
// season of 400 a window of a few rows; another season doesn't move it. The same list on the upright Fold's
// second page, where there is no key. Invented titles only.
import type { CatalogueService } from '@salon/core/app';
import type { Episode, ItemSummary, SeriesDetail } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import overlays from '../../components/overlays.module.css';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerFr } from './messages.fr.ts';
import { contextOf, startPlayer, stopPlayers, type Player } from './test-support.tsx';

beforeAll(async () => {
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
});

const SCREENS = [
  ['tv', 960, 540],
  ['tv', 1920, 1080],
  ['touch', 344, 882],
  ['touch', 412, 915],
  ['touch', 915, 412],
  ['touch', 1104, 884],
  ['desktop', 1366, 768],
] as const;

const SERIES: ItemSummary = {
  kind: 'series',
  id: '70',
  name: 'Lanterns of Harrowmere',
  title: 'Lanterns of Harrowmere',
  categoryIds: ['300'],
};
const ep = (season: number, number: number): Episode => ({
  id: `70${String(season * 1000 + number)}`,
  seriesId: SERIES.id,
  season,
  number,
  container: 'mkv',
  title:
    number % 2 === 0
      ? `Chapitre ${String(number)}`
      : 'Un titre d’épisode bien trop long pour la ligne qui est la sienne',
  durationSec: 2700,
});

/** S`season`E`number` plays, its controls shown. */
async function watch(
  [mode, width, height]: readonly [UiMode, number, number],
  counts: readonly number[],
  season: number,
  number: number,
): Promise<Player> {
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', mode);
  const detail: SeriesDetail = {
    id: SERIES.id,
    seasons: counts.map((_, index) => ({ number: index + 1 })),
    episodes: counts.flatMap((count, index) =>
      Array.from({ length: count }, (_, at) => ep(index + 1, at + 1)),
    ),
    fetchedAt: 1,
  };
  const catalogue = {
    seriesDetail: () =>
      Promise.resolve({ data: detail, fetchedAt: 1, stale: false, origin: 'cache' as const }),
    onRevalidated: () => () => undefined,
  } as unknown as CatalogueService; // only what the player reads
  const p = await startPlayer({ uiMode: mode, locale: 'fr-FR', services: { catalogue } });
  await p.openContext({
    ...contextOf(episodeItem(SERIES, ep(season, number))),
    seriesId: SERIES.id,
  });
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 2700 });
    p.playback.playing();
  });
  await atRest();
  if (!p.shown()) p.act(() => p.picture().click());
  await atRest();
  return p;
}

/** The same, and the sheet is open. */
async function open(...scene: Parameters<typeof watch>): Promise<Player> {
  const p = await watch(...scene);
  p.act(() => p.button(playerFr['player.table.episodes']).click());
  await atRest();
  return p;
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();
const sheet = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`.${overlays['sheet'] ?? 'none'}`);
  if (found === null) throw new Error('no sheet');
  return found;
};
const rowsOf = (): HTMLButtonElement[] =>
  [...sheet().querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => /^\d+\. /.test(button.textContent ?? '') && box(button).width > 0,
  );
const tabsOf = (): HTMLElement[] => [...sheet().querySelectorAll<HTMLElement>('[role="tab"]')];
const playing = (): HTMLElement => {
  const on = rowsOf().filter((row) => row.hasAttribute('aria-current'));
  if (on.length !== 1 || on[0] === undefined) throw new Error(`${String(on.length)} play`);
  return on[0];
};
/** What is in sight of `element`: inside the window, and inside everything that cuts it. */
function inSight(element: Element): boolean {
  const at = box(element);
  if (at.top < -0.5 || at.bottom > window.innerHeight + 0.5) return false;
  for (let up = element.parentElement; up !== null; up = up.parentElement) {
    const cut = box(up);
    if (getComputedStyle(up).overflowY === 'visible' || up === document.body) continue;
    if (at.top < cut.top - 0.5 || at.bottom > cut.bottom + 0.5) return false;
  }
  return true;
}

describe('the sheet of the seasons and the episodes', () => {
  for (const screen of SCREENS) {
    const [mode, width, height] = screen;
    it(`${mode} ${String(width)}×${String(height)}: whole, on the one that plays, its rows apart`, async () => {
      await open(screen, [8, 12, 6, 6, 6, 6], 2, 9);
      // The open season is in sight, whole, and has room for a finger.
      const tabs = tabsOf();
      expect(tabs).toHaveLength(6);
      const open2 = tabs[1] as HTMLElement;
      expect(open2.getAttribute('aria-selected')).toBe('true');
      expect(inSight(open2)).toBe(true);
      expect(box(open2).left).toBeGreaterThanOrEqual(box(sheet()).left);
      expect(box(open2).right).toBeLessThanOrEqual(width + 0.5);
      expect(box(open2).height).toBeGreaterThanOrEqual(mode === 'touch' ? 43.5 : 0);

      expect(playing().textContent).toContain('9. ');
      expect(playing().textContent).toContain(playerFr['player.sources.playing']);
      expect(inSight(playing())).toBe(true);
      const rows = rowsOf();
      for (const [index, row] of rows.entries()) {
        const at = box(row);
        expect(at.left).toBeGreaterThanOrEqual(box(sheet()).left - 0.5);
        expect(at.right).toBeLessThanOrEqual(width + 0.5);
        expect(at.height).toBeGreaterThanOrEqual(mode === 'desktop' ? 39.5 : 43.5);
        const next = rows[index + 1];
        expect(next === undefined ? at.bottom : box(next).top).toBeGreaterThanOrEqual(
          at.bottom - 0.5,
        );
        // A title is cut at its end, on one line; the line under it is whole.
        const [title, facts] = [...(row.querySelector('span')?.children ?? [])] as HTMLElement[];
        expect(title?.scrollHeight ?? 0).toBeLessThanOrEqual((title?.clientHeight ?? 0) + 8);
        expect(facts?.scrollWidth ?? 0).toBeLessThanOrEqual((facts?.clientWidth ?? 0) + 1);
        expect(box(facts as Element).bottom).toBeLessThanOrEqual(at.bottom + 0.5);
      }
    });
  }

  it('the TV: a season of 400, a few rows in the page; the one that plays, then the next, in sight', async () => {
    const p = await open(['tv', 960, 540], [400, 10], 1, 300);
    expect(playing().textContent).toContain('300. ');
    expect(inSight(playing())).toBe(true);
    expect(document.activeElement).toBe(playing());
    for (let step = 1; step <= 12; step += 1) {
      p.press('down');
      await atRest();
      expect(document.activeElement?.textContent).toContain(`${String(300 + step)}. `);
      expect(inSight(document.activeElement as Element)).toBe(true);
    }
    expect(rowsOf().length).toBeLessThan(40);
    // The last one of all stands whole too, in the safe area.
    p.press('right');
    await atRest();
    for (let step = 0; step < 10; step += 1) p.press('down');
    await atRest();
    expect(document.activeElement?.textContent).toContain('10. ');
    expect(box(document.activeElement as Element).bottom).toBeLessThanOrEqual(540 - 54 / 2 + 1);
  });

  it('the TV: more seasons than the line holds, the open one stands in the safe area (05 §2.16)', async () => {
    const counts = Array.from({ length: 16 }, () => 3);
    for (const season of [14, 16]) {
      const p = await open(['tv', 1920, 1080], counts, season, 1);
      const tab = tabsOf()[season - 1] as HTMLElement;
      expect(tab.getAttribute('aria-selected')).toBe('true');
      expect(box(tab).left).toBeGreaterThanOrEqual(box(sheet()).left);
      expect(box(tab).right).toBeLessThanOrEqual(1824 + 0.5);
      // And the one that the focus goes to, back along the line.
      p.press('up');
      p.press('left');
      await atRest();
      const at = box(document.activeElement as Element);
      expect(document.activeElement).toBe(tabsOf()[season - 2]);
      expect(at.left).toBeGreaterThanOrEqual(box(sheet()).left);
      expect(at.right).toBeLessThanOrEqual(1824 + 0.5);
      stopPlayers();
    }
  });

  it('a phone: another season doesn’t move the sheet', async () => {
    await open(['touch', 412, 915], [3, 12], 1, 2);
    const before = box(sheet().querySelector('h2') as Element).top;
    (tabsOf()[1] as HTMLElement).click();
    await atRest();
    expect(tabsOf()[1]?.getAttribute('aria-selected')).toBe('true');
    expect(rowsOf().length).toBeGreaterThan(3);
    expect(box(sheet().querySelector('h2') as Element).top).toBeCloseTo(before, 0);
  });
});

describe('the upright Fold: the same list on its second page (J17)', () => {
  it('the seasons over the episodes, no key; a tap on a season, then on an episode, plays it', async () => {
    const p = await watch(['touch', 884, 1104], [8, 12], 1, 2);
    const keys = [...p.host.querySelectorAll('button')].map((key) => key.textContent);
    expect(keys).not.toContain(playerFr['player.table.episodes']);
    const tabs = [...p.host.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Saison 1', 'Saison 2']);
    p.act(() => tabs[1]?.click());
    await atRest();
    const rows = [...p.host.querySelectorAll<HTMLElement>('[data-focus-index]')];
    const row = rows.find((each) => each.textContent?.includes('4. Chapitre 4'));
    expect(row === undefined ? false : inSight(row)).toBe(true);
    p.act(() => row?.click());
    await atRest();
    expect(p.playback.last().item.id).toBe(ep(2, 4).id);
    expect(p.playback.play).toHaveBeenCalledTimes(2);
  });
});
