// Live TV across the accounts on screen (US-67 AC1, AC2, AC3, AC6, AC7, AC8; ADR-0020 §4, §12.2;
// 05 §4.6's words), through the real shell, engine and virtualiser: the rail, the rows and their
// sources with keys, a mouse and touch, the accounts left out, the failure of them all, and one
// account's Live TV as before, in English and French. Part 2 (US-67b): the row's source chooser,
// the zap list each row plays with, and Favourites across the libraries.
import type { GroupedChannels, GroupedRail } from '@salon/core/app';
import { fail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { LONG_PRESS_MS } from '../home/long-press.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { PARTIAL_WAIT_MS } from './parts.ts';
import {
  BACKUP,
  copy,
  fakeAccounts,
  fakeCopies,
  group,
  MONDAY,
  note,
  row,
  source,
  SPARE,
  type FakeAccounts,
} from './grouped.test-support.ts';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import {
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
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

const RAIL: GroupedRail = {
  groups: [
    group('News', 1, [MONDAY, BACKUP]),
    group('Sports', 2, [MONDAY, BACKUP, SPARE]),
    group('Cinema', 3, [BACKUP]),
  ],
  notes: [],
};
const ROWS: GroupedChannels = {
  rows: [
    row(source(1, MONDAY), source(1, BACKUP)),
    row(source(2, MONDAY)),
    row(source(3, BACKUP), source(3, SPARE), source(4, SPARE, { title: 'Channel 3 HD' })),
  ],
  notes: [],
};

/** The accounts with every list answered: `rail` and `rows`, or the standard ones. */
function answering(rail: GroupedRail = RAIL, rows: GroupedChannels = ROWS): FakeAccounts {
  const accounts = fakeAccounts();
  accounts.lists.rail.mockResolvedValue(rail);
  accounts.lists.channels.mockResolvedValue(rows);
  return accounts;
}

const start = (accounts: FakeAccounts, options: LiveOptions = {}): Promise<Live> =>
  startLive({ ...options, accounts });

/** The account in use's own lists. */
function own(catalogue: FakeCatalogue): void {
  catalogue.categories.mockResolvedValue(cached(categories(2)));
  catalogue.items.mockResolvedValue(cached(channels(4)));
}

/** Bidi isolates are for the eye only. */
const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');
const main = (l: Live): string => plain(l.host.querySelector('main')?.textContent ?? '');
/** The page with the laptop's wall over it. */
const page = (l: Live): string => plain(l.host.textContent ?? '');
const heading = (l: Live): string => plain(l.heading() ?? '');
const railNames = (l: Live): (string | null)[] =>
  [...l.host.querySelectorAll('main nav [data-focus-index]')].map((each) => each.textContent);
const statuses = (l: Live): string[] =>
  [...l.host.querySelectorAll('main [role="status"] p, main p[role="status"]')].map((each) =>
    plain(each.textContent ?? ''),
  );
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
/** The row of the sheet whose words are `text`. */
const line = (text: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
    (each) => plain(each.textContent ?? '') === text,
  );
  if (found === undefined) throw new Error(`no "${text}" in the sheet`);
  return found;
};
/** What the player was last asked to play. */
const playing = (l: Live): unknown => l.playback.play.mock.lastCall?.[0];
const lastRoute = (l: Live): string | undefined => l.writes[l.writes.length - 1];

function touch(type: string, target: Element): void {
  const init = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7, button: 0 };
  sync(() => target.dispatchEvent(new PointerEvent(type, { ...init, clientX: 20, clientY: 20 })));
}

describe('TV and desktop', () => {
  it('one rail, one row per channel with its sources, the title with the accounts (AC1, AC3)', async () => {
    const l = await start(answering(), { uiMode: 'tv' });
    expect(railNames(l)).toEqual(['News', 'Sports', 'Cinema']);
    expect(heading(l)).toBe('News · 3 channels · 3 accounts');
    expect(l.row('Channel 1').textContent).toContain('2 sources');
    expect(plain(spokenText(l.row('Channel 1')))).toBe('1001 Channel 1 , also on Backup');
    expect(l.row('Channel 2').textContent).not.toContain('source');
    // Spare has it twice, and is named once.
    expect(l.row('Channel 3').textContent).toContain('3 sources');
    expect(plain(spokenText(l.row('Channel 3')))).toBe('2003 Channel 3 , also on Spare');
    // No account names on the rail (05 §4.6).
    expect(railNames(l).join()).not.toContain('Backup');
    expect(l.focused()).toBe('channels-en%20news');
    // The account in use's own list is not read by itself.
    expect(l.catalogue.categories).not.toHaveBeenCalled();
  });

  it('an account that has the channel twice is named once, never as "also" what plays', async () => {
    const twice = [source(1, MONDAY), source(9, MONDAY, { title: 'Channel 1 HD' })] as const;
    const l = await start(
      answering(RAIL, {
        rows: [row(...twice, source(1, BACKUP)), row(source(2, SPARE), source(8, SPARE))],
        notes: [],
      }),
    );
    expect(plain(spokenText(l.row('Channel 1')))).toBe('1001 Channel 1 , also on Backup');
    expect(plain(spokenText(l.row('Channel 2')))).toBe('3002 Channel 2 , 2 sources');
  });

  it('a row of the TV says how many sources it has, and on which accounts; OK plays the first (AC3)', async () => {
    const l = await start(answering(), { uiMode: 'tv' });
    expect(l.row('Channel 1').textContent).toContain('2 sources');
    expect(plain(spokenText(l.row('Channel 1')))).toBe('1001 Channel 1 , also on Backup');
    expect(l.row('Channel 2').hasAttribute('data-sources')).toBe(false);
    expect(l.row('Channel 3').textContent).toContain('3 sources');
    l.press('left');
    expect(l.wall()).toBe('News' + '3 channels, 3 accounts');
    l.press('right');
    l.press('down');
    l.press('down');
    l.press('ok');
    await settle();
    // Another account's channel: the player's route names it (§12.2).
    expect(lastRoute(l)).toBe(`#/play/live/2003?acc=${BACKUP.id}`);
    const context = playing(l);
    expect(context).toMatchObject({ accountId: BACKUP.id, item: { id: '2003' } });
    expect(context).not.toHaveProperty('origin');
  });

  it('the rail opens another entry: Left, Down, a pause; then OK and into its rows', async () => {
    const accounts = answering();
    const l = await start(accounts, { uiMode: 'tv' });
    l.press('left');
    l.press('down');
    l.press('down', 'up');
    l.clock.advance(300);
    await settle();
    expect(heading(l)).toContain('Sports');
    expect(accounts.lists.channels.mock.lastCall?.[0].name).toBe('Sports');
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('channels-en%20sports');
  });

  it('300 ms after the key is up; Right opens it at once and goes in (UI-21)', async () => {
    const accounts = answering();
    const l = await start(accounts, { uiMode: 'tv' });
    const { channels } = accounts.lists;
    l.press('left');
    channels.mockClear();
    l.press('down');
    l.clock.advance(999);
    expect(channels).not.toHaveBeenCalled();
    l.press('down', 'up');
    l.clock.advance(299);
    expect(channels).not.toHaveBeenCalled();
    l.clock.advance(1);
    expect(channels.mock.lastCall?.[0].name).toBe('Sports');
    await settle();
    l.press('up');
    l.press('up', 'up');
    l.press('right');
    expect(heading(l)).toContain('News');
    await settle();
    expect(l.focused()).toBe('channels-en%20news');
  });

  it('a click plays the row’s first source, from the account in use', async () => {
    const l = await start(answering());
    sync(() => l.row('Channel 1').click());
    await settle();
    expect(lastRoute(l)).toBe('#/play/live/1001');
    expect(playing(l)).toMatchObject({ accountId: MONDAY.id });
  });

  it('now/next of a row comes from its own account (AC8)', async () => {
    const accounts = answering();
    accounts.lists.nowNext.mockImplementation((id, [channel]) =>
      Promise.resolve(
        new Map([
          [
            channel?.id ?? '',
            [programme('x', id === BACKUP.id ? 'Backup show' : 'Monday show', 0, 3_600_000)],
          ],
        ]),
      ),
    );
    const l = await start(accounts, { uiMode: 'tv' });
    l.clock.advance(EPG_DELAY_MS);
    await settle();
    sync(() => dom.frames());
    expect(l.row('Channel 1').textContent).toContain('Monday show');
    expect(l.row('Channel 3').textContent).toContain('Backup show');
    expect(l.wall()).toContain('Monday show');
    expect(l.catalogue.nowNext).not.toHaveBeenCalled();
  });

  it('⋯ hides the entry on every account that has it, and the next one opens (AC6)', async () => {
    const accounts = answering();
    const l = await start(accounts);
    sync(() => l.button(languagesEn['languages.options']).click());
    await settle();
    accounts.lists.hide.mockImplementation(() => {
      accounts.lists.rail.mockResolvedValue({ groups: RAIL.groups.slice(1), notes: [] });
      return Promise.resolve();
    });
    sync(() => l.button(languagesEn['languages.options.hide']).click());
    await settle();
    expect(accounts.lists.hide.mock.lastCall?.[0].members).toHaveLength(2);
    expect(railNames(l)).toEqual(['Sports', 'Cinema']);
    expect(heading(l)).toContain('Sports');
  });

  it('the TV: Right, then OK adds the favourite; Down is its sources, each plays from its account', async () => {
    const accounts = answering();
    const l = await start(accounts, { uiMode: 'tv' });
    l.press('right');
    await settle();
    l.press('ok');
    await settle();
    expect(accounts.lists.setFavourite).toHaveBeenCalledWith(ROWS.rows[0], true);
    sync(() => dom.frames());
    expect(l.row('Channel 1').hasAttribute('data-favourite')).toBe(true);
    l.press('right');
    await settle();
    expect(line('Trial Monday(plays first)')).toBeDefined();
    l.press('down');
    l.press('down');
    expect(document.activeElement).toBe(line('Backup'));
    l.press('ok');
    await settle();
    expect(playing(l)).toMatchObject({ accountId: BACKUP.id });
  });

  it('the TV: a right click on a channel opens its sheet, with its sources', async () => {
    const l = await start(answering(), { uiMode: 'tv' });
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => l.row('Channel 1').dispatchEvent(menu));
    await settle();
    expect(menu.defaultPrevented).toBe(true);
    expect(line('Backup')).toBeDefined();
  });
});

describe('routes (§12.2)', () => {
  it('/live/c/:catId?acc= opens the entry that holds that account’s category', async () => {
    const l = await start(answering(), { open: `/live/c/2003?acc=${BACKUP.id}` });
    expect(heading(l)).toContain('Cinema');
    expect(lastRoute(l)).toBe(`#/live/c/2003?acc=${BACKUP.id}`);
  });
});

// The address asks for Backup's Cinema; the account in use answered, Backup hasn't. Every layout
// does the same, whatever the rail's own select on focus would open.
describe.each(['touch', 'tv', 'desktop'] as const)(
  'an entry of a slow account, on %s',
  (uiMode) => {
    const FIRST: GroupedRail = { groups: [group('News', 1, [MONDAY])], notes: [] };
    /** The words of a line that loads: the kit's spinner and its text. */
    const loading = (l: Live): string[] =>
      [...l.host.querySelectorAll('main p[role="status"]')].map((p) => plain(p.textContent ?? ''));

    async function waiting() {
      const accounts = fakeAccounts();
      const rail = deferred<GroupedRail>();
      accounts.lists.rail.mockReturnValue(rail.promise);
      accounts.lists.channels.mockResolvedValue(ROWS);
      const l = await start(accounts, { uiMode, open: `/live/c/2003?acc=${BACKUP.id}` });
      const soFar = (answer: GroupedRail): void =>
        sync(() => accounts.lists.rail.mock.lastCall?.[0]?.onPartial?.(answer));
      soFar(FIRST);
      return { l, lists: accounts.lists, rail, soFar };
    }

    it('Backup answers within a second: its entry opens, and stays', async () => {
      const { l, lists, soFar } = await waiting();
      sync(() => l.clock.advance(PARTIAL_WAIT_MS - 1));
      await settle();
      expect(loading(l)).toEqual([liveEn['live.loading.categories']]);
      expect(lists.channels).not.toHaveBeenCalled();
      soFar({
        groups: [group('News', 1, [MONDAY, BACKUP]), group('Cinema', 3, [BACKUP])],
        notes: [],
      });
      await settle();
      sync(() => l.clock.advance(PARTIAL_WAIT_MS));
      await settle();
      expect(heading(l)).toBe('Cinema · 3 channels · 3 accounts');
      expect(l.focused()).toBe('channels-en%20cinema');
      expect(lists.channels.mock.calls.map(([each]) => each.name)).toEqual(['Cinema']);
    });

    it('later: the first entry opens after a second with the way to the others, and stays', async () => {
      const { l, lists, rail } = await waiting();
      sync(() => l.clock.advance(PARTIAL_WAIT_MS));
      await settle();
      expect(heading(l)).toBe('News · 3 channels · 3 accounts');
      expect(loading(l)).toEqual([liveEn['live.awaiting']]);
      // The way to the other entries: the chips on the phone, the rail elsewhere.
      const way =
        uiMode === 'touch'
          ? (l.host.querySelector('[data-focus-id$="/slot"]')?.textContent ?? '')
          : railNames(l).join('|');
      expect(plain(way)).toContain('News');
      expect(l.focused()).toBe('channels-en%20news');
      rail.resolve(RAIL);
      await settle();
      sync(() => l.clock.advance(PARTIAL_WAIT_MS));
      await settle();
      expect(heading(l)).toContain('News');
      expect(loading(l)).toEqual([]);
      expect(l.focused()).toBe('channels-en%20news');
      expect(new Set(lists.channels.mock.calls.map(([each]) => each.name))).toEqual(
        new Set(['News']),
      );
    });
  },
);

describe('the accounts left out (AC2)', () => {
  it('a quiet line each at the list’s foot, and the others’ channels show', async () => {
    const l = await start(
      answering(
        { ...RAIL, notes: [note(SPARE)] },
        {
          rows: ROWS.rows.slice(0, 2),
          notes: [note(BACKUP, 'CATEGORY_TOO_LARGE')],
        },
      ),
    );
    expect(l.rows()).toBe(5);
    expect(statuses(l)).toEqual([
      '“Backup”: this category is too big for this device.',
      '“Spare” didn’t answer.',
    ]);
  });

  it('while others are still read, the foot says so; it goes with the last answer', async () => {
    const accounts = fakeAccounts();
    const { lists } = accounts;
    lists.rail.mockResolvedValue(RAIL);
    const rows = deferred<GroupedChannels>();
    lists.channels.mockReturnValue(rows.promise);
    const l = await start(accounts);
    sync(() =>
      lists.channels.mock.lastCall?.[1]?.onPartial?.({ rows: ROWS.rows.slice(0, 2), notes: [] }),
    );
    expect(heading(l)).toBe('News · 2 channels · 2 accounts');
    expect(statuses(l)).toEqual([liveEn['live.awaiting']]);
    rows.resolve(ROWS);
    await settle();
    expect(statuses(l)).toEqual([]);
    expect(heading(l)).toBe('News · 3 channels · 3 accounts');
  });

  it('nothing came but one didn’t answer: it says so, and Try again reads again', async () => {
    const accounts = answering(RAIL, { rows: [], notes: [note(BACKUP)] });
    const l = await start(accounts, { uiMode: 'tv' });
    expect(main(l)).toContain(liveEn['live.empty']);
    expect(statuses(l)).toEqual(['“Backup” didn’t answer.']);
    accounts.lists.channels.mockResolvedValue(ROWS);
    l.press('right');
    expect(l.focused()).toBe('retry');
    l.press('ok');
    await settle();
    expect(l.row('Channel 1')).toBeDefined();
  });

  it('every account down, then back: Try again brings the ones the rail was without too', async () => {
    const accounts = fakeAccounts();
    const { lists } = accounts;
    lists.rail.mockResolvedValue({
      groups: [group('Cinema', 3, [BACKUP])],
      notes: [note(MONDAY), note(SPARE)],
    });
    lists.channels.mockRejectedValue(fail('PROVIDER_DOWN', 'load-category'));
    const l = await start(accounts, { uiMode: 'tv' });
    expect(railNames(l)).toEqual(['Cinema']);
    expect(l.focused()).toBe('retry');
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue(ROWS);
    l.press('ok');
    await settle();
    sync(() => l.clock.advance(PARTIAL_WAIT_MS));
    await settle();
    expect(railNames(l)).toEqual(['News', 'Sports', 'Cinema']);
    expect(statuses(l)).toEqual([]);
    // The entry that failed is still the one open, and the focus is in its channels.
    expect(heading(l)).toBe('Cinema · 3 channels · 3 accounts');
    expect(l.focused()).toBe('channels-en%20cinema');
  });

  it('nothing came and an account isn’t in the rail: Try again asks it too', async () => {
    const accounts = answering(
      { groups: [group('News', 1, [MONDAY])], notes: [note(BACKUP)] },
      { rows: [], notes: [] },
    );
    const l = await start(accounts);
    expect(statuses(l)).toEqual(['“Backup” didn’t answer.']);
    accounts.lists.rail.mockResolvedValue(RAIL);
    accounts.lists.channels.mockResolvedValue(ROWS);
    sync(() => l.button(liveEn['live.retry']).click());
    await settle();
    expect(railNames(l)).toHaveLength(3);
    expect(statuses(l)).toEqual([]);
    expect(l.row('Channel 1')).toBeDefined();
  });

  it('no account answered: the panel is about the first, whose details it offers to replace', async () => {
    const accounts = fakeAccounts();
    accounts.saved.set(
      accounts.saved.get().map((each) => ({ ...each, isActive: each.id === SPARE.id })),
    );
    accounts.lists.rail.mockResolvedValue({
      groups: [group('Cinema', 3, [BACKUP, SPARE])],
      notes: [],
    });
    accounts.lists.channels.mockRejectedValue(fail('AUTH_REFUSED', 'load-category'));
    const l = await start(accounts);
    expect(page(l)).toContain('From “Backup”');
    sync(() => l.button(labelFor('replace')).click());
    await settle();
    expect(lastRoute(l)).toBe(`#/accounts/${BACKUP.id}/replace`);
  });

  it('no category list came: the panel in place of the screen, named too', async () => {
    const accounts = fakeAccounts();
    accounts.lists.rail.mockRejectedValue(fail('PROVIDER_DOWN', 'load-categories'));
    const l = await start(accounts);
    expect(l.host.querySelector('main nav')).toBeNull();
    expect(page(l)).toContain('From “Trial Monday”');
    accounts.lists.rail.mockResolvedValue(RAIL);
    accounts.lists.channels.mockResolvedValue(ROWS);
    sync(() => l.button(labelFor('retry')).click());
    await settle();
    expect(railNames(l)).toHaveLength(3);
    expect(main(l)).not.toContain('From “');
  });
});

describe('touch', () => {
  /** A long press on `text`'s row; then the finger lifts and touches the sheet. */
  async function hold(l: Live, text: string): Promise<void> {
    const target = l.row(text);
    touch('pointerdown', target);
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    touch('pointerup', target);
    touch('pointerdown', dialog() ?? target);
  }

  it('the chips, the short count with the long one for screen readers, the entries in the sheet', async () => {
    const l = await start(answering(), { uiMode: 'touch' });
    const count = [...l.host.querySelectorAll('main p')].find((p) =>
      p.textContent?.includes('acc.'),
    );
    expect(count?.textContent).toBe('3 channels · 3 acc.3 channels · 3 accounts');
    expect(count === undefined ? '' : spokenText(count)).toBe('3 channels · 3 accounts');
    expect(heading(l)).toBe('News · 3 channels · 3 accounts');
    expect(l.button('News').getAttribute('aria-current')).toBe('true');
    sync(() => l.button(liveEn['live.category.all']).click());
    await settle();
    sync(() => l.row('Cinema').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(heading(l)).toContain('Cinema');
  });

  it('a row says how many accounts have it, and which others', async () => {
    const l = await start(answering(), { uiMode: 'touch' });
    expect(plain(spokenText(l.row('Channel 1')))).toBe('1001 Channel 1 , also on Backup');
    expect(plain(l.row('Channel 1').textContent ?? '')).toContain('Channel 12');
    expect(plain(l.row('Channel 2').textContent ?? '')).toBe('C21002Channel 2');
  });

  it('a long press: the sheet names the sources on one row, which opens their list (US-67b)', async () => {
    const l = await start(answering(), { uiMode: 'touch' });
    await hold(l, 'Channel 1');
    expect(plain(dialog()?.textContent ?? '')).toContain(
      'SourcesTrial Monday (plays first) • Backup',
    );
    sync(() => line('SourcesTrial Monday (plays first) • Backup').click());
    await settle();
    sync(() => line('Backup').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(lastRoute(l)).toBe(`#/play/live/2001?acc=${BACKUP.id}`);
    expect(playing(l)).toMatchObject({
      accountId: BACKUP.id,
      item: { id: '2001' },
      zapList: { index: 0 },
    });
  });

  it('Back in the list of sources comes back to the channel’s sheet', async () => {
    const l = await start(answering(), { uiMode: 'touch' });
    await hold(l, 'Channel 1');
    sync(() => line('SourcesTrial Monday (plays first) • Backup').click());
    await settle();
    l.press('back');
    await settle();
    expect(l.button(liveEn['live.sheet.add'])).toBeDefined();
    l.press('back');
    await settle();
    expect(dialog()).toBeNull();
  });

  it('the Fold opened: one row per account at once, the first says that it plays first', async () => {
    const l = await start(answering(), { uiMode: 'touch', viewport: { width: 884, height: 1104 } });
    expect(railNames(l)).toEqual(['News', 'Sports', 'Cinema']);
    await hold(l, 'Channel 1');
    sync(() => line('Trial Monday(plays first)').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(playing(l)).toMatchObject({ accountId: MONDAY.id, item: { id: '1001' } });
  });
});

describe('the zap list and the source chooser (US-67b)', () => {
  /** Each entry of what the player zaps through: its channel and the account it plays from. */
  const zapped = (l: Live): unknown =>
    (
      playing(l) as { zapList: { entries: { item: { id: string }; accountId: string }[] } }
    ).zapList.entries.map((entry) => [entry.item.id, entry.accountId]);

  it('OK plays a row with the list in the grouped order, each row from its first source', async () => {
    const l = await start(answering(), { uiMode: 'tv' });
    l.press('down');
    l.press('down');
    l.press('ok');
    await settle();
    expect(playing(l)).toMatchObject({ zapList: { index: 2 } });
    expect(zapped(l)).toEqual([
      ['1001', MONDAY.id],
      ['1002', MONDAY.id],
      ['2003', BACKUP.id],
    ]);
  });

  it('Back after a zap across accounts lands on the row it was on (05 §4.11.3)', async () => {
    const accounts = answering();
    const l = await start(accounts, { uiMode: 'tv' });
    l.press('ok');
    await settle();
    sync(() => l.playback.playing());
    // In the player: Up twice, from Monday's Channel 1 to Backup's Channel 3.
    l.press('up');
    l.press('up');
    l.clock.advance(400);
    sync(() => l.playback.playing());
    expect(l.playback.tuned.map((ctx) => [ctx.item.id, ctx.accountId])).toEqual([
      ['2003', BACKUP.id],
    ]);
    // Back: the account in use answers first, without Backup's channel; the list waits for it.
    const rows = deferred<GroupedChannels>();
    accounts.lists.channels.mockReturnValue(rows.promise);
    l.press('back');
    await settle();
    const soFar = { rows: [row(source(1, MONDAY)), row(source(2, MONDAY))], notes: [] };
    sync(() => accounts.lists.channels.mock.lastCall?.[1]?.onPartial?.(soFar));
    await settle();
    expect(() => l.row('Channel 1')).toThrow();
    rows.resolve(ROWS);
    await settle();
    expect(heading(l)).toContain('News');
    expect(l.focused()).toBe('channels-en%20news');
    expect(l.index()).toBe(2);
  });

  it('a right click opens the channel’s sheet; its account’s second copy plays from it', async () => {
    const l = await start(answering());
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => l.row('Channel 3').dispatchEvent(menu));
    await settle();
    expect(menu.defaultPrevented).toBe(true);
    // Spare has it twice: each line names its channel.
    expect(line('SpareChannel 3')).toBeDefined();
    sync(() => line('SpareChannel 3 HD').click());
    await settle();
    expect(lastRoute(l)).toBe(`#/play/live/3004?acc=${SPARE.id}`);
    // The chosen copy stands in its row's place; the others play their first source.
    expect(zapped(l)).toEqual([
      ['1001', MONDAY.id],
      ['1002', MONDAY.id],
      ['3004', SPARE.id],
    ]);
  });

  it('a row with one source: the sheet has no Sources', async () => {
    const l = await start(answering());
    l.press('down');
    l.press('right');
    await settle();
    expect(l.button(liveEn['live.sheet.add'])).toBeDefined();
    expect(dialog()?.textContent).not.toContain(liveEn['live.sources.title'](1));
  });
});

describe('Favourites across the accounts (US-67b)', () => {
  it('heads the rail with ★, one row per channel, and no ⋯ to hide it', async () => {
    const accounts = answering();
    accounts.lists.favourites.mockResolvedValue(
      [ROWS.rows[2], ROWS.rows[0]].flatMap((r) => r ?? []),
    );
    const l = await start(accounts);
    expect(railNames(l)).toEqual([liveEn['live.favourites'], 'News', 'Sports', 'Cinema']);
    expect(heading(l)).toBe(`${liveEn['live.favourites']} · 2 channels · 3 accounts`);
    expect(plain(spokenText(l.row('Channel 3')))).toBe('2003 Channel 3 , also on Spare');
    expect(accounts.lists.channels).not.toHaveBeenCalled();
    const [favourites, news] = l.host.querySelectorAll('main nav li');
    const options = `[aria-label="${languagesEn['languages.options']}"]`;
    expect(news?.querySelector(options)).not.toBeNull();
    expect(favourites?.querySelector(options)).toBeNull();
    sync(() => l.row('Channel 1').click());
    await settle();
    expect(playing(l)).toMatchObject({
      accountId: MONDAY.id,
      zapList: { listId: 'group::favourites', index: 1 },
    });
  });

  describe('its sheet looks in the accounts that the row doesn’t say (US-72)', () => {
    const LOOKING = liveEn['live.sources.looking'];
    /** Favourites open; Backup and Spare are looked in when a sheet opens, and answer when the test says. */
    const favoured = async (options: LiveOptions = {}) => {
      const accounts = answering();
      accounts.lists.favourites.mockResolvedValue([row(source(2, MONDAY)), row(source(3, MONDAY))]);
      const finder = fakeCopies();
      return { finder, accounts, l: await start(accounts, { ...options, copies: finder.load }) };
    };

    it('nothing is asked before it opens; what comes joins after the first, and plays', async () => {
      const { finder, l } = await favoured({ uiMode: 'tv' });
      l.press('down');
      expect(finder.load).not.toHaveBeenCalled();
      l.press('right');
      await settle();
      expect(finder.asked.map(({ item, exclude }) => [item, exclude])).toEqual([
        ['1003', [MONDAY.id]],
      ]);
      const says = (): string => plain(dialog()?.textContent ?? '');
      expect(says()).toContain(LOOKING('Source'));
      finder.answer(copy(3, SPARE));
      await settle();
      expect(says()).toContain(LOOKING('Sources'));
      l.press('down');
      l.press('down');
      expect(document.activeElement).toBe(line('Spare'));
      // The next one comes under it, though its account is before in the household's order.
      finder.answer(copy(3, BACKUP), copy(3, SPARE));
      await settle();
      expect(document.activeElement).toBe(line('Spare'));
      finder.end();
      await settle();
      expect(says()).not.toContain(LOOKING('Sources'));
      l.press('down');
      expect(document.activeElement).toBe(line('Backup'));
      l.press('ok');
      await settle();
      expect(dialog()).toBeNull();
      expect(playing(l)).toMatchObject({
        accountId: BACKUP.id,
        item: { id: '2003' },
        zapList: { listId: 'group::favourites', index: 1 },
      });
      // Back lands on the favourite that it was played for.
      l.press('back');
      await settle();
      expect(plain(document.activeElement?.textContent ?? '')).toContain('Channel 3');
    });

    it('found nowhere: said so; closed before the answer, nothing goes on', async () => {
      const { finder, l } = await favoured();
      l.press('right');
      await settle();
      finder.end();
      await settle();
      expect(plain(dialog()?.textContent ?? '')).toContain(liveEn['live.sources.alone']('Source'));
      l.press('back');
      await settle();
      l.press('right');
      await settle();
      expect(finder.asked[1]?.signal.aborted).toBe(false);
      l.press('back');
      await settle();
      expect(finder.asked[1]?.signal.aborted).toBe(true);
    });

    it('the phone: the list of sources that is open takes what comes', async () => {
      const { finder, l } = await favoured({ uiMode: 'touch' });
      const target = l.row('Channel 2');
      touch('pointerdown', target);
      l.clock.advance(LONG_PRESS_MS);
      await settle();
      touch('pointerup', target);
      touch('pointerdown', dialog() ?? target);
      sync(() => line(`${LOOKING('Source')}Trial Monday (plays first)`).click());
      await settle();
      finder.answer(copy(2, SPARE));
      await settle();
      sync(() => line('Spare').click());
      await settle();
      expect(dialog()).toBeNull();
      expect(playing(l)).toMatchObject({ accountId: SPARE.id, item: { id: '3002' } });
    });

    it('a category’s row has the accounts with a list of that name: the others are looked in too (CORE-21c)', async () => {
      const { finder, l } = await favoured();
      sync(() => l.row('News').click());
      await settle();
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
      sync(() => l.row('Channel 1').dispatchEvent(menu));
      await settle();
      expect(finder.asked.map(({ item, exclude }) => [item, exclude])).toEqual([
        ['1001', [MONDAY.id, BACKUP.id]],
      ]);
      finder.answer(copy(1, SPARE));
      await settle();
      // What was there stays where it was: the one that comes stands last.
      const names = [...(dialog()?.querySelectorAll('button') ?? [])].map((b) =>
        plain(b.textContent),
      );
      const [backup, spare] = ['Backup', 'Spare'].map((name) =>
        names.findIndex((text) => text.startsWith(name)),
      );
      expect(backup).toBeGreaterThan(-1);
      expect(spare).toBe((backup ?? 0) + 1);
    });
  });

  it('no favourites: no entry, and the first category opens as before', async () => {
    const l = await start(answering());
    expect(railNames(l)).toEqual(['News', 'Sports', 'Cinema']);
    expect(heading(l)).toContain('News');
  });
});

describe('one account’s Live TV (AC7)', () => {
  it('not grouped under All accounts: its own screen, "From “‹nickname›”" over the list', async () => {
    const accounts = fakeAccounts([MONDAY, BACKUP], { grouped: false });
    const l = await start(accounts, { setup: own });
    expect(railNames(l)).toEqual(['Category 1', 'Category 2']);
    expect(heading(l)).toBe('Category 1 · 4 channels');
    expect(page(l)).toContain('From “Trial Monday”');
    expect(accounts.lists.rail).not.toHaveBeenCalled();
    // One account chosen (the chooser's): as before, with no line.
    sync(() => accounts.view.set('one'));
    expect(page(l)).not.toContain('From');
  });

  it('an account that stops taking part while the screen is open: the other’s, in place', async () => {
    const accounts = answering();
    const l = await start(accounts, { setup: own });
    expect(railNames(l)).toHaveLength(3);
    sync(() => accounts.grouped.set(false));
    await settle();
    expect(railNames(l)).toEqual(['Category 1', 'Category 2']);
    expect(page(l)).toContain('From “Trial Monday”');
    l.press('down');
    expect(l.focused()).toBeDefined();
  });

  it('one saved account: exactly as before', async () => {
    const l = await startLive({ setup: own });
    expect(heading(l)).toBe('Category 1 · 4 channels');
    expect(page(l)).not.toContain('From');
    expect(statuses(l)).toEqual([]);
  });
});

describe('French', () => {
  it('the count, the row, the wall, the foot and the line', async () => {
    const accounts = answering({ ...RAIL, notes: [note(SPARE)] });
    const l = await start(accounts, { uiMode: 'tv', locale: 'fr-FR', setup: own });
    expect(heading(l)).toBe('News · 3 chaînes · 3 comptes');
    expect(plain(spokenText(l.row('Channel 1')))).toBe('1001 Channel 1 , aussi sur Backup');
    l.press('left');
    expect(l.wall()).toBe('News' + '3 chaînes, 3 comptes');
    expect(statuses(l)).toEqual(['«\u00a0Spare\u00a0» n’a pas répondu.']);
    sync(() => accounts.grouped.set(false));
    await settle();
    expect(main(l)).toContain('Depuis «\u00a0Trial Monday\u00a0»');
    expect(liveFr['live.accounts.short'](2)).toBe('2 cptes');
  });

  it('the sources in the channel’s sheet', async () => {
    const l = await start(answering(), { uiMode: 'touch', locale: 'fr-FR' });
    const first = l.row('Channel 1');
    touch('pointerdown', first);
    l.clock.advance(LONG_PRESS_MS);
    await settle();
    expect(plain(dialog()?.textContent ?? '')).toContain(
      'SourcesTrial Monday (lue en premier) • Backup',
    );
  });
});
