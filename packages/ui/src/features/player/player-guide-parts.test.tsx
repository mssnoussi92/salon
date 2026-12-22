// The list over the video while accounts answer at their own pace (CHORE-LIVE-15; 05 §4.6's foot,
// §4.11.3) in the real shell, focus engine, virtualiser, Live TV and player: one account late, one
// that never answers. The others' rows and Live TV's foot, the focus and the scroll on their
// channel when the rest joins, the zaps in the order seen; by keys, with a mouse and by touch, in
// English and French. A failure's panel is about the account that failed (CHORE-PLAYER-15).
// Placeholders only: made-up accounts on *.example, made-up channels.
import type { GroupedChannel, GroupedChannels, GroupedRail } from '@salon/core/app';
import { appError, AppFailure, type ErrorCode } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHANNEL_LIST } from '../../virtual/layouts.ts';
import { installDom, viewport, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import {
  BACKUP,
  fakeAccounts,
  group,
  MONDAY,
  note,
  source,
  SPARE,
  type SavedAccount,
} from '../live/grouped.test-support.ts';
import { liveEn } from '../live/messages.en.ts';
import { liveFr } from '../live/messages.fr.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import {
  deferred,
  settle,
  startLive,
  stopLive,
  sync,
  type Live,
  type LiveOptions,
} from '../live/test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

/** Channel `n` from these accounts, in their order: one row whoever answers first. */
const row = (n: number, first: SavedAccount, ...more: SavedAccount[]): GroupedChannel => ({
  key: `channel ${String(n)}`,
  sources: [source(n, first), ...more.map((account) => source(n, account))],
});
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const NEWS = group('News', 1, [MONDAY, BACKUP]);
const SPORTS = group('Sports', 2, [MONDAY, BACKUP, SPARE]);
const NEWS_ROWS = [row(1, MONDAY, BACKUP), row(2, MONDAY)];

/** Sports as Backup alone gives it; then with Monday's: channels 11 to 13 above, 21 on both. */
const LATE = range(21, 60).map((n) => row(n, BACKUP));
const BOTH = [
  ...range(11, 13).map((n) => row(n, MONDAY)),
  row(21, MONDAY, BACKUP),
  ...range(22, 60).map((n) => row(n, BACKUP)),
];

/** Bidi isolates are for the eye only. */
const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');
const guideOf = (l: Live): HTMLElement => {
  const found = l.host.querySelector<HTMLElement>('[data-guide]');
  if (found === null) throw new Error('the list is closed');
  return found;
};
const rowsOf = (l: Live, list: string): HTMLElement[] =>
  [
    ...l.host.querySelectorAll<HTMLElement>(
      `[data-focus-id$="/${list}"] [data-focus-index]:not([data-focus-id])`,
    ),
  ].sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));
const rowNamed = (l: Live, list: string, name: string): HTMLElement => {
  const found = rowsOf(l, list).find((each) => each.textContent?.includes(name) === true);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};
/** The channel under the focus, in the list. */
const focusedRow = (l: Live): string =>
  rowsOf(l, 'guide-list').find((each) => each.dataset['focusIndex'] === String(l.index()))
    ?.textContent ?? '';
/** The foot's lines: the account awaited, then each one left out. */
const foot = (l: Live): string[] =>
  [...guideOf(l).querySelectorAll('p[role="status"], [role="status"] p')]
    .map((p) => plain(p.textContent ?? ''))
    .filter((text) => text !== '');
const lastPlayed = (l: Live) => l.playback.play.mock.lastCall?.[0];

interface Watching {
  readonly l: Live;
  /** What is in of Sports so far, and its whole answer. */
  readonly soFar: (part: GroupedChannels) => void;
  readonly whole: (answer: GroupedChannels) => Promise<void>;
  /** None of its accounts gave anything. */
  readonly fail: (code: ErrorCode) => Promise<void>;
  /** A second, and what it brings. */
  readonly second: () => Promise<void>;
}

/**
 * Channel 1 of News playing, its list open over the video, then Sports chosen: no answer yet.
 * `inUse`: the account in use, the first saved one by default.
 */
async function sports(options: LiveOptions, inUse = MONDAY): Promise<Watching> {
  const accounts = fakeAccounts();
  accounts.saved.set(
    accounts.saved.get().map((each) => ({ ...each, isActive: each.id === inUse.id })),
  );
  const { lists } = accounts;
  const rail: GroupedRail = { groups: [NEWS, SPORTS], notes: [] };
  const answer = deferred<GroupedChannels>();
  lists.rail.mockResolvedValue(rail);
  lists.channels.mockImplementation((asked) =>
    asked.key === SPORTS.key ? answer.promise : Promise.resolve({ rows: NEWS_ROWS, notes: [] }),
  );
  const l = await startLive({ ...options, accounts });
  sync(() => l.row('Channel 1').click());
  await settle();
  sync(() => l.playback.playing());
  l.press('ok');
  await settle();
  if (l.host.querySelector('[data-guide]') === null) {
    sync(() => l.button(options.locale === 'fr-FR' ? 'Liste des chaînes' : 'Channel list').click());
    await settle();
  }
  if (options.uiMode === 'touch') {
    sync(() => guideOf(l).querySelector<HTMLElement>('[data-focus-id$="/guide-title"]')?.click());
  } else {
    l.press('left');
  }
  await settle();
  if (options.uiMode === 'tv') {
    l.press('down');
    l.press('ok');
  } else {
    sync(() => rowNamed(l, 'guide-rail', 'Sports').click());
  }
  await settle();
  return {
    l,
    soFar: (part) => sync(() => lists.channels.mock.lastCall?.[1]?.onPartial?.(part)),
    async whole(all) {
      answer.resolve(all);
      await settle();
    },
    async fail(code) {
      answer.reject(new AppFailure(appError(code, 'load-category')));
      await settle();
    },
    async second() {
      sync(() => l.clock.advance(PARTIAL_WAIT_MS));
      await settle();
    },
  };
}

describe('TV, by keys', () => {
  it('the others’ rows after a second with the foot; the focus stays on its channel as the late ones join; OK and the next zaps in the order seen', async () => {
    const { l, soFar, whole, second } = await sports({ uiMode: 'tv' });
    expect(rowsOf(l, 'guide-list').some((each) => each.textContent !== '')).toBe(false);
    soFar({ rows: LATE, notes: [] });
    await second();
    expect(l.focused()).toBe('guide-list');
    expect(focusedRow(l)).toContain('Channel 21');
    await second();
    expect(foot(l)).toEqual([liveEn['live.awaiting']]);
    l.press('down');
    expect(focusedRow(l)).toContain('Channel 22');
    expect(l.index()).toBe(1);

    await whole({ rows: BOTH, notes: [note(SPARE)] });
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(4);
    expect(focusedRow(l)).toContain('Channel 22');
    expect(foot(l)).toEqual(['“Spare” didn’t answer.']);
    l.press('up');
    l.press('up');
    expect(focusedRow(l)).toContain('Channel 13');
    l.press('ok');
    expect(lastPlayed(l)).toMatchObject({
      accountId: MONDAY.id,
      item: { title: 'Channel 13' },
      zapList: { listId: `group:${SPORTS.key}`, index: 2 },
    });
    sync(() => l.playback.playing());
    // Up on the picture: the next one of the rows seen, another account's.
    l.press('up');
    expect(l.playback.banner.get()?.title).toBe('Channel 21');
  });

  it('chosen before the rest came: the zaps walk that part; opened again and closed, the whole', async () => {
    const { l, soFar, whole, second } = await sports({ uiMode: 'tv' });
    soFar({ rows: LATE, notes: [] });
    await second();
    l.press('ok');
    sync(() => l.playback.playing());
    expect(lastPlayed(l)).toMatchObject({ item: { title: 'Channel 21' }, zapList: { index: 0 } });
    await whole({ rows: BOTH, notes: [note(SPARE)] });
    // Never seen: Down from the first row wraps to the last one, as the list was.
    l.press('down');
    expect(l.playback.banner.get()?.title).toBe('Channel 60');
    l.press('up');
    sync(() => l.clock.advance(PARTIAL_WAIT_MS));
    sync(() => l.playback.playing());
    const starts = l.playback.play.mock.calls.length;

    l.press('ok');
    await settle();
    expect(focusedRow(l)).toContain('Channel 21');
    expect(l.index()).toBe(3);
    expect(focusedRow(l)).toContain('Playing');
    l.press('back');
    // The same channel in the longer list: the controller adopts it with no new stream.
    expect(l.playback.play).toHaveBeenCalledTimes(starts + 1);
    expect(lastPlayed(l)).toMatchObject({ item: { title: 'Channel 21' }, zapList: { index: 3 } });
    sync(() => l.playback.playing());
    l.press('down');
    expect(l.playback.banner.get()?.title).toBe('Channel 13');
  });

  it('nothing came and an account didn’t answer: Try again asks again', async () => {
    const { l, whole } = await sports({ uiMode: 'tv' });
    await whole({ rows: [], notes: [note(SPARE)] });
    expect(guideOf(l).textContent).toContain(liveEn['live.empty']);
    expect(foot(l)).toContain('“Spare” didn’t answer.');
    expect(l.focused()).toBe('guide-retry');
    expect(l.press('ok')).toBe(true);
  });
});

describe('the categories, on TV', () => {
  const CINEMA = group('Cinema', 0, [BACKUP]);

  /** Channel 1 of News playing, its categories open with Monday's; Backup's still awaited. */
  async function categories() {
    const accounts = fakeAccounts();
    const { lists } = accounts;
    const whole = deferred<GroupedRail>();
    lists.rail.mockResolvedValueOnce({ groups: [NEWS, SPORTS], notes: [] });
    lists.channels.mockResolvedValue({ rows: NEWS_ROWS, notes: [] });
    const l = await startLive({ uiMode: 'tv', accounts });
    sync(() => l.row('Channel 1').click());
    await settle();
    sync(() => l.playback.playing());
    lists.rail.mockImplementation(() => whole.promise);
    l.press('ok');
    await settle();
    l.press('left');
    await settle();
    sync(() => lists.rail.mock.lastCall?.[0]?.onPartial?.({ groups: [NEWS, SPORTS], notes: [] }));
    await settle();
    return {
      l,
      whole: async (): Promise<void> => {
        whole.resolve({ groups: [CINEMA, NEWS, SPORTS], notes: [] });
        await settle();
      },
    };
  }
  const names = (l: Live): string[] =>
    rowsOf(l, 'guide-rail').map((each) => each.textContent ?? '');
  const focusedName = (l: Live): string => names(l)[l.index() ?? -1] ?? '';

  it('entries that join as an account answers leave the focus on its entry', async () => {
    const { l, whole } = await categories();
    expect(names(l)).toEqual(['News', 'Sports']);
    expect(l.focused()).toBe('guide-rail');
    expect(focusedName(l)).toBe('News');
    l.press('down');
    expect(focusedName(l)).toBe('Sports');
    await whole();
    expect(names(l)).toEqual(['Cinema', 'News', 'Sports']);
    expect(l.focused()).toBe('guide-rail');
    expect(focusedName(l)).toBe('Sports');
  });
});

describe('no account of an entry answers', () => {
  it.each(['tv', 'touch'] as const)(
    '%s: Replace details is about the one that failed, not the one in use',
    async (uiMode) => {
      const { l, fail } = await sports({ uiMode }, SPARE);
      await fail('AUTH_REFUSED');
      expect(guideOf(l).textContent).toContain(labelFor('replace'));
      sync(() => l.button(labelFor('replace')).click());
      await settle();
      expect(l.writes[l.writes.length - 1]).toBe(`#/accounts/${MONDAY.id}/replace`);
    },
  );
});

describe('the mouse and the finger', () => {
  it.each(['desktop', 'touch'] as const)(
    '%s: the late rows join above without moving what is under the eyes',
    async (uiMode) => {
      const { l, soFar, whole, second } = await sports({ uiMode });
      soFar({ rows: LATE, notes: [] });
      await second();
      const scroller = viewport(guideOf(l));
      sync(() => {
        scroller.scrollTop = 600;
        scroller.dispatchEvent(new Event('scroll'));
      });
      dom.frames();
      await whole({ rows: BOTH, notes: [note(SPARE)] });
      dom.frames();
      // Three rows more above.
      expect(scroller.scrollTop).toBe(600 + 3 * CHANNEL_LIST[uiMode].tileSize);
      expect(foot(l)).toEqual(['“Spare” didn’t answer.']);
    },
  );

  it('in French, on touch: the awaited accounts, then the one left out', async () => {
    const { l, soFar, whole, second } = await sports({ uiMode: 'touch', locale: 'fr-FR' });
    soFar({ rows: LATE, notes: [] });
    await second();
    await second();
    expect(foot(l)).toEqual([liveFr['live.awaiting']]);
    await whole({ rows: BOTH, notes: [note(SPARE, 'CATEGORY_TOO_LARGE')] });
    expect(foot(l)).toEqual([plain(liveFr['live.left.out.large']('Spare'))]);
  });
});
