// The actions of "Continue" on Home (US-40 AC3, AC4; 05 §4.5, §5.8) in the real shell, focus engine and
// kit: OK or a tap resumes (US-16); on touch the window and each card carry a ⋯, and a long press opens
// the same sheet: Resume from 10:00, From the start, See the series for an episode (US-34b) and Remove from
// Continue, or for a next episode Play and See the series; a removal takes the card out, the last one the
// row; a failed one keeps it; the TV shows no ⋯, and has the same actions by OK held (J13); French.
// Placeholders only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import overlayStyles from '../../components/overlays.module.css';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { LONG_PRESS_MS } from './long-press.ts';
import { homeEn } from './messages.en.ts';
import { homeFr } from './messages.fr.ts';
import {
  ACCOUNT,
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

const FILM = inProgress('movie', '1', { positionSec: 600, durationSec: 3000 });
const EPISODE = inProgress('episode', '5', {
  positionSec: 2280,
  durationSec: 3000,
  season: 2,
  episode: 4,
  seriesId: '40',
});
/** Series 41's last episode is finished: its next one is a card of its own. */
const LAST = played(episode('41', 1, 1), 2990, 0);
const CHANNELS = [favourite('live', '7'), favourite('live', '8')];
const ALL = { continueWatching: [FILM, EPISODE], live: CHANNELS };
const PHONE: HomeOptions = {
  ...ALL,
  records: [LAST],
  seriesDetails: [seriesDetail('41')],
  mode: 'touch',
};

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
async function settle(): Promise<void> {
  sync(() => undefined);
  await tick();
  sync(() => undefined);
}

const sheet = (): Element | null => document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`);
const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? '');
const menuItem = (text: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === text,
  );
  if (found === undefined) throw new Error(`no "${text}" in the menu`);
  return found;
};
const toast = (): string | null | undefined =>
  document.querySelector('[role="status"]')?.textContent;
/** The ⋯ buttons on the cards, by their names. */
const mores = (s: HomeHarness): string[] =>
  [...s.host.querySelectorAll('main button[aria-haspopup="menu"]')].map(
    (b) => b.getAttribute('aria-label') ?? '',
  );
function more(s: HomeHarness, title: string, words = homeEn): HTMLButtonElement {
  const name = words['home.card.actions'](title);
  const found = [...s.host.querySelectorAll<HTMLButtonElement>('main button')].find(
    (b) => b.getAttribute('aria-label') === name,
  );
  if (found === undefined) throw new Error(`no ⋯ on "${title}"`);
  return found;
}

/** A finger on `target`, as the browser sends it. */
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

describe('the TV: OK held on a card, a shortcut (US-34b; J13, 05 §6.3)', () => {
  const TV: HomeOptions = { ...ALL, records: [LAST], seriesDetails: [seriesDetail('41')] };
  const sideSheet = (): Element | null => document.querySelector('[role="dialog"]');
  const sheetRows = (): string[] =>
    [...(sideSheet()?.querySelectorAll('button') ?? [])].map((row) => row.textContent ?? '');

  it('a begun episode: the actions of its ⋯ elsewhere, on Resume; its series’ page is two Downs away', async () => {
    const s = await startHome(TV);
    expect(s.cards('continue')).toEqual(['Film 1', 'Episode 5', 'Series 41']);
    s.press('right');
    s.hold('ok', 600);
    await settle();
    expect(sideSheet()?.querySelector('h2')?.textContent).toBe('Episode 5');
    expect(sheetRows()).toEqual([
      'Resume from 38:00',
      homeEn['home.card.startover'],
      homeEn['home.card.series'],
      homeEn['home.card.remove'],
    ]);
    expect(s.focused()).toBe('home-continue.resume');
    // The key let go plays nothing.
    expect(s.player.play).not.toHaveBeenCalled();
    s.press('down');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.heading()).toBe('Series page'));
    expect(s.path()).toBe('/show/40');
    expect(sideSheet()).toBeNull();
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('See the series: the focus is on the episode, each time the page is opened', async () => {
    const begun = played(episode('41', 1, 2), 600, 0);
    const s = await startHome({
      continueWatching: [begun],
      seriesDetails: [seriesDetail('41')],
      seriesPage: true,
    });
    // The second time its code is there already: the page opens in the turn of the press.
    for (const time of ['first', 'second']) {
      s.hold('ok', 600);
      await settle();
      s.press('down');
      s.press('down');
      s.press('ok');
      await vi.waitFor(() => expect(s.path()).toBe('/show/41'));
      await vi.waitFor(() => expect(s.focused()).toMatch(/^s\//));
      await settle();
      expect(document.activeElement?.textContent, time).toMatch(/^Episode 2,/);
      s.press('ok');
      expect(s.player.play.mock.lastCall?.[1].itemKey).toBe(begun.itemKey);
      s.press('back');
      await vi.waitFor(() => expect(document.activeElement).toBe(s.painted('continue')[0]?.button));
    }
    expect(s.player.play).toHaveBeenCalledTimes(2);
  });

  it('Resume and From the start play the episode, the sheet closed', async () => {
    const s = await startHome(TV);
    s.press('right');
    for (const [down, startAtSec] of [
      [0, 2280],
      [1, undefined],
    ] as const) {
      s.hold('ok', 600);
      await settle();
      for (let i = 0; i < down; i++) s.press('down');
      s.press('ok');
      await settle();
      expect(sideSheet()).toBeNull();
      const asked = s.player.play.mock.lastCall?.[1];
      expect([asked?.itemKey, asked?.startAtSec]).toEqual([EPISODE.itemKey, startAtSec]);
    }
    expect(s.player.play).toHaveBeenCalledTimes(2);
  });

  it('Back closes it, on the same card; a short OK goes on with the card as before', async () => {
    const s = await startHome(TV);
    s.press('right');
    s.hold('ok', 600);
    await settle();
    s.press('back');
    await settle();
    expect(sideSheet()).toBeNull();
    expect(document.activeElement).toBe(s.card('Episode 5'));
    s.press('ok');
    expect(sideSheet()).toBeNull();
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      itemKey: EPISODE.itemKey,
      startAtSec: 2280,
    });
  });

  it('a film has no series; a next episode plays or shows its series; Remove takes the card out', async () => {
    const s = await startHome(TV);
    s.hold('ok', 600);
    await settle();
    expect(sheetRows()).toEqual([
      'Resume from 10:00',
      homeEn['home.card.startover'],
      homeEn['home.card.remove'],
    ]);
    s.press('down');
    s.press('down');
    s.press('ok');
    await settle();
    expect(s.library.removeProgress).toHaveBeenCalledWith(FILM.itemKey);
    expect(s.cards('continue')).toEqual(['Episode 5', 'Series 41']);
    expect(document.activeElement).toBe(s.card('Episode 5'));
    s.press('right');
    s.hold('ok', 600);
    await settle();
    expect(sheetRows()).toEqual([movieEn['movie.play'], homeEn['home.card.series']]);
  });

  it('the last channel’s card has nothing more: held, it plays as the key comes up', async () => {
    const s = await startHome({ ...ALL, lastChannel: lastChannel('9') });
    expect(s.cards('continue')[0]).toBe('Channel 9');
    s.hold('ok', 600);
    await settle();
    expect(sideSheet()).toBeNull();
    expect(s.player.play).toHaveBeenCalledOnce();
  });
});

describe('the TV (05 §4.5: removed from the detail page’s ⋯ More)', () => {
  it('no ⋯ on the cards; OK resumes', async () => {
    const s = await startHome(ALL);
    expect(mores(s)).toEqual([]);
    sync(() => s.card('Film 1').click());
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      itemKey: FILM.itemKey,
      startAtSec: 600,
    });
  });
});

describe('touch: the ⋯ of the window and of each card (05 §5.8)', () => {
  it('named after its card; opens the Sheet: Resume from 10:00, From the start, Remove', async () => {
    const s = await startHome(PHONE);
    expect(mores(s)).toEqual([
      homeEn['home.card.actions']('Film 1'),
      homeEn['home.card.actions']('Episode 5'),
      homeEn['home.card.actions']('Series 41'),
    ]);
    sync(() => more(s, 'Film 1').click());
    await settle();
    expect(sheet()).not.toBeNull();
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Film 1');
    expect(menuItems()).toEqual([
      'Resume from 10:00',
      homeEn['home.card.startover'],
      homeEn['home.card.remove'],
    ]);
    // The ⋯ never plays the card under it.
    expect(s.player.play).not.toHaveBeenCalled();
    sync(() => menuItem('Resume from 10:00').click());
    await settle();
    expect(sheet()).toBeNull();
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      accountId: ACCOUNT.id,
      itemKey: FILM.itemKey,
      startAtSec: 600,
    });
  });

  it('a next episode has Play and its series, and nothing to remove', async () => {
    const s = await startHome(PHONE);
    sync(() => more(s, 'Series 41').click());
    await settle();
    expect(menuItems()).toEqual([movieEn['movie.play'], homeEn['home.card.series']]);
    sync(() => menuItem(homeEn['home.card.series']).click());
    await vi.waitFor(() => expect(s.heading()).toBe('Series page'));
    expect(s.path()).toBe('/show/41');
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('a begun episode has its series’ page too (US-34b)', async () => {
    const s = await startHome(PHONE);
    sync(() => more(s, 'Episode 5').click());
    await settle();
    expect(menuItems()).toEqual([
      'Resume from 38:00',
      homeEn['home.card.startover'],
      homeEn['home.card.series'],
      homeEn['home.card.remove'],
    ]);
    sync(() => menuItem(homeEn['home.card.series']).click());
    await vi.waitFor(() => expect(s.heading()).toBe('Series page'));
    expect(s.path()).toBe('/show/40');
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('From the start plays from the start; an episode keeps its series', async () => {
    const s = await startHome(PHONE);
    sync(() => more(s, 'Episode 5').click());
    await settle();
    expect(menuItems()[0]).toBe('Resume from 38:00');
    sync(() => menuItem(homeEn['home.card.startover']).click());
    await settle();
    const ctx = s.player.play.mock.calls[0]?.[1];
    expect(ctx).toMatchObject({ itemKey: EPISODE.itemKey, seriesId: '40' });
    expect(ctx?.startAtSec).toBeUndefined();
  });

  it('Remove takes the card out with a toast, and the next one its place in the window', async () => {
    const s = await startHome({ ...PHONE, records: [] });
    expect(s.cards('continue')).toEqual(['Episode 5']);
    sync(() => more(s, 'Film 1').click());
    await settle();
    sync(() => menuItem(homeEn['home.card.remove']).click());
    await settle();
    expect(s.library.removeProgress).toHaveBeenCalledWith(FILM.itemKey);
    expect(toast()).toBe(movieEn['movie.continue.removed']);
    expect(mores(s)).toEqual([homeEn['home.card.actions']('Episode 5')]);
    expect(s.titles()).not.toContain('Continue');
    sync(() => more(s, 'Episode 5').click());
    await settle();
    sync(() => menuItem(homeEn['home.card.remove']).click());
    await settle();
    expect(mores(s)).toEqual([]);
    expect(s.titles()).toEqual(['On now']);
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('a removal that fails keeps the card, and a toast says so', async () => {
    const s = await startHome(PHONE);
    s.library.removeProgress.mockRejectedValueOnce(new Error('made-up failure'));
    sync(() => more(s, 'Film 1').click());
    await settle();
    sync(() => menuItem(homeEn['home.card.remove']).click());
    await settle();
    expect(toast()).toBe(movieEn['movie.continue.failed']);
    expect(mores(s)[0]).toBe(homeEn['home.card.actions']('Film 1'));
  });
});

describe('touch: a long press on a card opens the same menu (05 §5.8)', () => {
  it('after 500 ms held still; the press’s own click neither plays the card nor closes it', async () => {
    const s = await startHome(PHONE);
    const card = s.card('Episode 5');
    touch('pointerdown', card);
    s.clock.advance(LONG_PRESS_MS - 1);
    await settle();
    expect(sheet()).toBeNull();
    s.clock.advance(1);
    await settle();
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Episode 5');
    touch('pointerup', card);
    sync(() => card.click());
    await settle();
    expect(s.player.play).not.toHaveBeenCalled();
    expect(sheet()).not.toBeNull();
    sync(() => menuItem('Resume from 38:00').click());
    await settle();
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      itemKey: EPISODE.itemKey,
      startAtSec: 2280,
    });
  });

  it('on the window too', async () => {
    const s = await startHome(PHONE);
    const key = s.host.querySelector<HTMLElement>('[data-focus-id$="/window"]');
    if (key === null) throw new Error('no window');
    touch('pointerdown', key);
    s.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Film 1');
    touch('pointerup', key);
    sync(() => key.click());
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('a finger that moves (the row scrolls), a quick tap, or another row opens nothing', async () => {
    const s = await startHome(PHONE);
    const card = s.card('Episode 5');
    touch('pointerdown', card, 20, 20);
    touch('pointermove', card, 60, 20);
    s.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(sheet()).toBeNull();
    touch('pointerdown', s.card('Channel 7'));
    s.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(sheet()).toBeNull();
    touch('pointerup', s.card('Channel 7'));
    sync(() => card.click());
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({ itemKey: EPISODE.itemKey });
  });
});

describe('French', () => {
  it('Plus d’actions, Reprendre à 10:00, Depuis le début, Retirer de « Continuer »', async () => {
    const s = await startHome({ ...PHONE, locale: 'fr-FR' });
    sync(() => more(s, 'Film 1', homeFr).click());
    await settle();
    expect(menuItems()).toEqual([
      'Reprendre à 10:00',
      homeFr['home.card.startover'],
      homeFr['home.card.remove'],
    ]);
    sync(() => menuItem(homeFr['home.card.remove']).click());
    await settle();
    expect(toast()).toBe(movieFr['movie.continue.removed']);
  });
});
