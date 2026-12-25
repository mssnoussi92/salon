// Home under All accounts (US-69 AC3, AC8, AC10; US-40 AC4; 05 §4.5) in the real shell, header,
// focus engine, kit and virtualiser: three accounts' cards in the rows, each named for screen
// readers, and on its second line when another account's card has its title; what OK and the phone's
// card menu do for another account's card; an account that expires with the focus on its card; the
// view changed as the chooser does; and one account's Home, with no name anywhere. Placeholders only.
import { itemKeyOf } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import overlayStyles from '../../components/overlays.module.css';
import cardStyles from '../../components/cards.module.css';
import { homeEn } from './messages.en.ts';
import {
  BACKUP,
  CABIN,
  MAIN,
  household,
  type Household,
  type MemberContent,
} from './household.test-support.ts';
import { LONG_PRESS_MS } from './long-press.ts';
import pageStyles from './page.module.css';
import {
  episode,
  favourite,
  inProgress,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  type HomeHarness,
} from './test-support.tsx';
import { railLayout } from './tv-layouts.ts';

afterEach(stopHome);

const PHONE = { mode: 'touch' } as const;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
async function settle(): Promise<void> {
  sync(() => undefined);
  await tick();
  sync(() => undefined);
}

const main = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: MAIN,
  nickname: 'Main',
  ...content,
});
const backup = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: BACKUP,
  nickname: 'Backup',
  ...content,
});
const cabin = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: CABIN,
  nickname: 'مزرعة',
  ...content,
});

/** Every kind of row, from three servers; "Film 1" and "Film 10" on two of them. */
const three = (): Household =>
  household([
    main({
      continueWatching: [inProgress('movie', '1', { updatedAt: 9 })],
      live: [favourite('live', '7')],
      movie: [favourite('movie', '10', { year: 2019 })],
    }),
    backup({
      continueWatching: [inProgress('movie', '1', { updatedAt: 8 })],
      records: [played(episode('40', 1, 1), 2990, 5)],
      seriesDetails: [seriesDetail('40')],
      live: [favourite('live', '7'), favourite('live', '8')],
      movie: [favourite('movie', '10', {}, 2)],
      series: [favourite('series', '20')],
    }),
    cabin({
      continueWatching: [inProgress('movie', '3', { updatedAt: 7 })],
      movie: [favourite('movie', '30', {}, 3)],
    }),
  ]);

/** The cards of a row: their title, second line and accessible words' end. */
function rowOf(s: HomeHarness, id: string) {
  const cards = [...s.host.querySelectorAll(`[data-focus-id$="/row.${id}"] button`)].filter(
    (button) => button.querySelector(`.${cardStyles['title'] ?? 'none'}`) !== null,
  ) as HTMLButtonElement[];
  return cards.map((button) => {
    const text = (selector: string) => button.querySelector(selector)?.textContent ?? null;
    /** What a screen reader says: everything but the decorations. */
    const spoken = button.cloneNode(true) as HTMLElement;
    for (const hidden of spoken.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    return {
      button,
      title: text(`.${cardStyles['title'] ?? 'none'}`),
      account: text(`.${cardStyles['account'] ?? 'none'}`),
      spoken: (spoken.textContent ?? '').replace(/[\u2066-\u2069]/g, ''),
    };
  });
}

/** The cards of the phone's "Continue": their name, and the account under it. */
const pageCards = (s: HomeHarness) =>
  [...s.host.querySelectorAll('[data-focus-id$="/row.continue"] [data-card]')].map((card) => [
    card.querySelector(`.${pageStyles['cardName'] ?? 'none'}`)?.textContent ?? null,
    card.querySelector(`.${pageStyles['cardAccount'] ?? 'none'}`)?.textContent ?? null,
  ]);

const menuItem = (text: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === text,
  );
  if (found === undefined) throw new Error(`no "${text}" in the menu`);
  return found;
};

describe('three accounts together', () => {
  it('the same rows, from every account; each card’s name ends with its account', async () => {
    const s = await startHome({ household: three() });
    await settle();
    expect(s.titles()).toEqual([
      'Continue watching',
      'Up next',
      'Favourite channels',
      'Favourite films',
      'Favourite series',
      'Browse',
    ]);
    expect(s.cards('continue')).toEqual(['Film 1', 'Film 1', 'Film 3']);
    expect(s.cards('upnext')).toEqual(['Series 40']);
    // One tile for the channel two accounts have.
    expect(s.cards('channels')).toEqual(['Channel 7', 'Channel 8']);
    const names = ['continue', 'upnext', 'channels', 'movies', 'series'].flatMap((id) =>
      rowOf(s, id).map(({ spoken }) => spoken),
    );
    expect(names).toHaveLength(10);
    for (const name of names) expect(name).toMatch(/, from (Main|Backup|مزرعة)$/);
    expect(rowOf(s, 'channels')[1]?.spoken).toBe('Channel 8, from Backup');
    expect(s.focused()).toBe('s/row.continue');
  });

  it('the account shows under a title two accounts have, on those cards only', async () => {
    const s = await startHome({ household: three() });
    const shown = (id: string) => rowOf(s, id).map(({ title, account }) => [title, account]);
    expect(shown('continue')).toEqual([
      ['Film 1', 'Main'],
      ['Film 1', 'Backup'],
      ['Film 3', null],
    ]);
    expect(shown('movies')).toEqual([
      ['Film 10', 'Main'],
      ['Film 10', 'Backup'],
      ['Film 30', null],
    ]);
    expect(shown('channels')).toEqual([
      ['Channel 7', null],
      ['Channel 8', null],
    ]);
    // Said once, at the name's end.
    expect(rowOf(s, 'movies')[0]?.spoken).toBe('Film 102019, from Main');
  });

  it('a row that names accounts has a line more; the others keep their size', () => {
    for (const kind of ['continue', 'upnext', 'posters', 'channels'] as const) {
      const plain = railLayout(kind).tileCross ?? 0;
      expect(railLayout(kind, true).tileCross).toBe(plain + 28);
    }
  });

  it('OK on a card plays, or opens, in its account', async () => {
    const s = await startHome({ household: three() });
    sync(() => rowOf(s, 'continue')[1]?.button.click());
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({
      accountId: BACKUP.id,
      itemKey: itemKeyOf(BACKUP.libraryKey, 'movie', '1'),
      startAtSec: 600,
    });
    sync(() => rowOf(s, 'movies')[2]?.button.click());
    await settle();
    expect(s.path()).toBe(`/movie/30?acc=${CABIN.id}`);
  });

  it('in French', async () => {
    const s = await startHome({ household: three(), locale: 'fr-FR' });
    expect(rowOf(s, 'channels').map(({ spoken }) => spoken)).toEqual([
      'Channel 7, depuis Main',
      'Channel 8, depuis Backup',
    ]);
  });
});

describe('the phone’s card menu on another account’s card (US-40 AC4; 05 §5.8)', () => {
  const sheet = () => document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`);

  it('its ⋯ names the account; Remove takes it out of that server’s library only', async () => {
    const home = three();
    const s = await startHome({ household: home, ...PHONE });
    const mores = [...s.host.querySelectorAll<HTMLButtonElement>('main button[aria-haspopup]')];
    const names = mores.map((each) =>
      (each.getAttribute('aria-label') ?? '').replace(/[\u2066-\u2069]/g, ''),
    );
    expect(names.slice(0, 2)).toEqual([
      'More actions: Film 1, from Main',
      'More actions: Film 1, from Backup',
    ]);
    sync(() => mores[1]?.click());
    await settle();
    sync(() => menuItem(homeEn['home.card.remove']).click());
    await settle();
    expect(home.members[1]?.library.removeProgress).toHaveBeenCalledExactlyOnceWith(
      itemKeyOf(BACKUP.libraryKey, 'movie', '1'),
    );
    expect(home.first.library.removeProgress).not.toHaveBeenCalled();
    // The title is no longer there twice: no name under it.
    expect(pageCards(s)).toEqual([
      ['Film 3', null],
      ['Series 40', null],
    ]);
  });

  it('a long press opens the same menu, and Resume plays from that account', async () => {
    const s = await startHome({ household: three(), ...PHONE });
    expect(pageCards(s)).toEqual([
      ['Film 1', 'Backup'],
      ['Film 3', null],
      ['Series 40', null],
    ]);
    const card = s.card('Film 3');
    const press = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7, button: 0 };
    sync(() => card.dispatchEvent(new PointerEvent('pointerdown', press)));
    s.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(sheet()?.querySelector('h2')?.textContent).toBe('Film 3');
    // The finger goes up: the press's own click is not one on the menu.
    sync(() => card.dispatchEvent(new PointerEvent('pointerup', press)));
    sync(() => card.click());
    await settle();
    sync(() => menuItem('Resume from 10:00').click());
    await settle();
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({ accountId: CABIN.id });
  });
});

describe('an account that expires, or comes back, while Home shows', () => {
  /** The words of the focused card. */
  const focusedCard = (s: HomeHarness): string | undefined => {
    const active = document.activeElement;
    return ['continue', 'movies', 'series', 'channels', 'upnext']
      .flatMap((id) => rowOf(s, id))
      .find(({ button }) => button === active)?.spoken;
  };

  it('takes its cards; the focus stays on the card it was on, whatever left before it', async () => {
    const home = three();
    const s = await startHome({ household: home });
    s.press('right');
    s.press('right');
    expect(focusedCard(s)).toMatch(/^Film 3.*from مزرعة$/);
    sync(() => home.expire(BACKUP));
    await settle();
    expect(s.cards('continue')).toEqual(['Film 1', 'Film 3']);
    expect(focusedCard(s)).toMatch(/^Film 3.*from مزرعة$/);
    sync(() => home.back(BACKUP));
    await settle();
    expect(s.cards('continue')).toEqual(['Film 1', 'Film 1', 'Film 3']);
    expect(focusedCard(s)).toMatch(/^Film 3.*from مزرعة$/);
  });

  it('the focus on one of its cards goes to a neighbour, never to nothing', async () => {
    const home = three();
    const s = await startHome({ household: home });
    s.press('right');
    expect(focusedCard(s)).toMatch(/from Backup$/);
    sync(() => home.expire(BACKUP));
    await settle();
    expect(focusedCard(s)).toMatch(/^Film 3.*from مزرعة$/);
  });

  it('the focus in a row that goes with it moves to what follows the row', async () => {
    const home = three();
    const s = await startHome({ household: home });
    for (let i = 0; i < 4; i += 1) s.press('down');
    expect(focusedCard(s)).toMatch(/^Series 20.*from Backup$/);
    sync(() => home.expire(BACKUP));
    await settle();
    expect(s.titles()).not.toContain('Favourite series');
    expect(s.focused()).toBe('s/tile.live');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('one account left: its own Home, with no name, under the same focus', async () => {
    const home = three();
    const s = await startHome({ household: home });
    expect(focusedCard(s)).toMatch(/^Film 1.*from Main$/);
    sync(() => {
      home.expire(BACKUP);
      home.expire(CABIN);
    });
    await settle();
    expect(s.cards('continue')).toEqual(['Film 1']);
    expect(focusedCard(s)).not.toContain('from');
    expect(focusedCard(s)).toMatch(/^Film 1/);
  });

  it('every row goes: the tiles take the focus', async () => {
    const home = household([main(), backup({ movie: [favourite('movie', '1')] }), cabin()]);
    const s = await startHome({ household: home });
    expect(focusedCard(s)).toMatch(/from Backup$/);
    sync(() => home.expire(BACKUP));
    await settle();
    expect(s.titles()).toEqual(['Start here']);
    expect(s.focused()).toBe('s/tile.live');
  });
});

describe('the view changed in the chooser (US-69 AC10)', () => {
  it('Home opens again on its first card, with that view’s cards alone', async () => {
    const home = three();
    const s = await startHome({ household: home });
    for (let i = 0; i < 3; i += 1) s.press('down');
    s.press('right');
    expect(s.focused()).toBe('s/row.movies');
    // As the chooser does (features/accounts/switcher-model.ts): the view, then the section again.
    sync(() => {
      home.view.set('one');
      s.shell.context.navigation.reopen();
    });
    await settle();
    expect(s.titles()).toEqual([
      'Continue watching',
      'Favourite channels',
      'Favourite films',
      'Browse',
    ]);
    expect(s.focused()).toBe('s/row.continue');
    expect(s.host.querySelector('main')?.textContent).not.toContain('from');
    sync(() => {
      home.view.set('all');
      s.shell.context.navigation.reopen();
    });
    await settle();
    expect(s.cards('continue')).toEqual(['Film 1', 'Film 1', 'Film 3']);
    expect(s.focused()).toBe('s/row.continue');
    expect(document.activeElement).toBe(rowOf(s, 'continue')[0]?.button);
  });

  it('Back to Home comes back to the card that was left, another account’s included', async () => {
    const s = await startHome({ household: three() });
    for (let i = 0; i < 3; i += 1) s.press('down');
    s.press('right');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/movie/30?acc=${CABIN.id}`);
    s.press('back');
    await settle();
    await vi.waitFor(() => expect(s.path()).toBe('/home'));
    expect(s.focused()).toBe('s/row.movies');
    expect(document.activeElement).toBe(rowOf(s, 'movies')[2]?.button);
  });
});

describe('one account chosen, or saved (US-69 AC8)', () => {
  it('its cards name no account', async () => {
    const home = three();
    home.view.set('one');
    const s = await startHome({ household: home });
    expect(s.cards('continue')).toEqual(['Film 1']);
    expect(rowOf(s, 'continue')[0]?.spoken).not.toContain('from');
    expect(s.host.querySelector(`.${cardStyles['account'] ?? 'none'}`)).toBeNull();
  });
});
