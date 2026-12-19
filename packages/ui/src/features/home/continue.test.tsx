// Continue watching's actions on Home (US-40 AC3, AC4; 05 §4.5, §5.8) in the real shell, header,
// focus engine, kit and virtualiser: OK or a tap resumes (US-16); on touch each card carries a ⋯
// button and a long press opens the same menu, ▶ Resume from 10:00, ↺ Start over and Remove from
// Continue watching, in the Sheet; a removal takes the card out, the last one the row; a failed
// one keeps it; TV and desktop show no ⋯ (they remove from the detail page); French. Placeholders
// only.
import { afterEach, describe, expect, it } from 'vitest';
import overlayStyles from '../../components/overlays.module.css';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { LONG_PRESS_MS } from './long-press.ts';
import { homeEn } from './messages.en.ts';
import { homeFr } from './messages.fr.ts';
import {
  ACCOUNT,
  favourite,
  inProgress,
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
const CHANNELS = [favourite('live', '7'), favourite('live', '8')];
const ALL = { continueWatching: [FILM, EPISODE], live: CHANNELS };
const PHONE: HomeOptions = { ...ALL, mode: 'touch', viewport: { inline: 412, block: 300 } };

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

describe('TV and desktop (05 §4.5: removed from the detail page’s ⋯ More)', () => {
  it.each(['tv', 'desktop'] as const)('%s: no ⋯ on the cards; OK resumes', async (mode) => {
    const s = await startHome({ ...ALL, mode });
    expect(mores(s)).toEqual([]);
    sync(() => s.card('Film 1').click());
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      itemKey: FILM.itemKey,
      startAtSec: 600,
    });
  });
});

describe('touch: ⋯ on each Continue watching card (05 §5.8)', () => {
  it('names it after the card; opens the Sheet: Resume from 10:00, Start over, Remove', async () => {
    const s = await startHome(PHONE);
    expect(mores(s)).toEqual([
      homeEn['home.card.actions']('Film 1'),
      homeEn['home.card.actions']('Episode 5'),
    ]);
    sync(() => more(s, 'Film 1').click());
    await settle();
    expect(sheet()).not.toBeNull();
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Film 1');
    expect(menuItems()).toEqual([
      'Resume from 10:00',
      movieEn['movie.startover'],
      movieEn['movie.continue.remove'],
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

  it('Start over plays from the start; an episode keeps its series', async () => {
    const s = await startHome(PHONE);
    sync(() => more(s, 'Episode 5').click());
    await settle();
    expect(menuItems()[0]).toBe('Resume from 38:00');
    sync(() => menuItem(movieEn['movie.startover']).click());
    await settle();
    const ctx = s.player.play.mock.calls[0]?.[1];
    expect(ctx).toMatchObject({ itemKey: EPISODE.itemKey, seriesId: '40' });
    expect(ctx?.startAtSec).toBeUndefined();
  });

  it('Remove takes the card out with a toast; the last one hides the row', async () => {
    const s = await startHome(PHONE);
    sync(() => more(s, 'Film 1').click());
    await settle();
    sync(() => menuItem(movieEn['movie.continue.remove']).click());
    await settle();
    expect(s.library.removeProgress).toHaveBeenCalledWith(FILM.itemKey);
    expect(toast()).toBe(movieEn['movie.continue.removed']);
    expect(s.cards('continue')).toEqual(['Episode 5']);
    sync(() => more(s, 'Episode 5').click());
    await settle();
    sync(() => menuItem(movieEn['movie.continue.remove']).click());
    await settle();
    expect(s.titles()).not.toContain('Continue watching');
    expect(s.titles()).toContain('Favourite channels');
    expect(s.player.play).not.toHaveBeenCalled();
  });

  it('a removal that fails keeps the card, and a toast says so', async () => {
    const s = await startHome(PHONE);
    s.library.removeProgress.mockRejectedValueOnce(new Error('made-up failure'));
    sync(() => more(s, 'Film 1').click());
    await settle();
    sync(() => menuItem(movieEn['movie.continue.remove']).click());
    await settle();
    expect(toast()).toBe(movieEn['movie.continue.failed']);
    expect(s.cards('continue')).toEqual(['Film 1', 'Episode 5']);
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

  it('a finger that moves (the rail scrolls), a quick tap, or another row opens nothing', async () => {
    const s = await startHome(PHONE);
    const card = s.card('Film 1');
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
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({ itemKey: FILM.itemKey });
  });
});

describe('French', () => {
  it('Plus d’actions, Reprendre à 10:00, Recommencer, Retirer de « Reprendre la lecture »', async () => {
    const s = await startHome({ ...PHONE, locale: 'fr-FR' });
    sync(() => more(s, 'Film 1', homeFr).click());
    await settle();
    expect(menuItems()).toEqual([
      'Reprendre à 10:00',
      movieFr['movie.startover'],
      movieFr['movie.continue.remove'],
    ]);
    sync(() => menuItem(movieFr['movie.continue.remove']).click());
    await settle();
    expect(toast()).toBe(movieFr['movie.continue.removed']);
  });
});
