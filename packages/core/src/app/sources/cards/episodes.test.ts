// A series in two accounts, its lists read (CORE-20; DESIGN.md §7, §9), by the names
// cards.spec.test.ts gave them: E2, and the parts of E4, E5, E7 and E11 that are said here. When an
// episode is left is card-library.test.ts's, what follows a failure the policy's
// (core/app/playback/other-sources.test.ts), the end screen the player's. Every title is invented
// (AGENTS.md rule 2).
import { beforeEach, describe, expect, it } from 'vitest';
import { flush, RecordingLogger, testClock } from '../../../data/catalogue.test-support.ts';
import { itemKeyOf } from '../../../domain/index.ts';
import {
  writable,
  type PlaybackRoute,
  type PlaybackState,
  type PlayOrigin,
} from '../../../ports/index.ts';
import { episodeCopy } from '../episode-item.ts';
import { createTurns } from '../turns.ts';
import type { AccountItem } from '../types.ts';
import { createCardMemory } from './card-memory.ts';
import { A, B, C, cardOf, copy, episodeOf, fakeSeriesLists } from './cards.test-support.ts';
import { createCardEpisodes, LIST_WAIT_MS } from './episodes.ts';
import type { CopyChoice } from './types.ts';

const DAY_MS = 24 * 60 * 60_000;
const route: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'verified' };

const HERE = copy(1, 'Larkhollow (2021)', { id: '10', kind: 'series' });
const THERE = copy(2, 'Larkhollow (2021)', { id: '20', kind: 'series' });
const THIRD = copy(3, 'Larkhollow (2021)', { id: '30', kind: 'series' });

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

function setup() {
  const lists = fakeSeriesLists();
  const playback = writable<PlaybackState>({ s: 'idle' });
  const clock = testClock();
  const log = new RecordingLogger();
  const memory = createCardMemory({ byTitle: () => true });
  const episodes = createCardEpisodes({
    catalogues: lists.catalogues,
    turns: createTurns(3, () => false),
    playback,
    memory,
    clock,
    log,
  });
  for (const series of [HERE, THERE, THIRD]) lists.has(series, 1, 2, 3, 4, 5);
  return {
    episodes,
    lists,
    clock,
    log,
    memory,
    /** The player has a stream of `series`' account; nothing plays, without one. */
    plays(series: AccountItem | null): void {
      const ctx = series === null ? null : refOf(series, 4);
      playback.set(
        ctx === null ? { s: 'idle' } : { s: 'playing', ctx, route, paused: false, muted: false },
      );
    },
    playback,
    lastSignal: () => lists.asked[lists.asked.length - 1]?.signal,
    /** Which accounts were asked, in which lane, since the last time. */
    asked: () =>
      lists.asked
        .splice(0)
        .map(({ accountId, priority }) => `${accountId === A ? 'A' : 'B'} ${String(priority)}`),
  };
}

const refOf = (series: AccountItem, number: number): PlayOrigin & { readonly seriesId: string } =>
  episodeCopy(series, episodeOf(series, number));

const choice = (over: Partial<CopyChoice> = {}) => ({
  accounts: [A, B, C],
  languages: [],
  ...over,
});
const never = new AbortController().signal;

describe('the same episode, once one was left', () => {
  const same = () => t.episodes.same(refOf(HERE, 4), THERE, 'background');

  it('is what that account has at the same season and number, as its own page would play it', async () => {
    expect(await same()).toMatchObject({
      accountId: B,
      itemKey: itemKeyOf(THERE.libraryKey, 'episode', '2004'),
      item: { kind: 'episode', id: '2004', title: 'Larkhollow · S02E04', year: 2021 },
      seriesId: '20',
    });
  });

  it('E2 the other account’s series is read once a day at most, in the background lane', async () => {
    await same();
    // The repository keeps a day's: an older one is this request's to renew, not one behind it.
    expect(t.lists.asked.map(({ priority, maxAgeMs }) => [priority, maxAgeMs])).toEqual([
      ['background', undefined],
      ['background', DAY_MS],
    ]);
    // One that failed isn't asked for at each episode of an evening either.
    t.asked();
    t.lists.fails(THERE, 'PROVIDER_DOWN');
    expect([await same(), await same()]).toEqual([null, null]);
    expect(t.asked()).toEqual(['A background', 'B background', 'A background']);
    t.clock.advance(DAY_MS);
    t.lists.has(THERE, 1, 2, 3, 4);
    expect(await same()).not.toBeNull();
    expect(JSON.stringify(t.log.lines)).not.toMatch(/Larkhollow|provider\d|"[12]0"/);
  });

  it('offline, nobody was asked: the next episode asks again', async () => {
    t.lists.fails(THERE, 'DEVICE_OFFLINE');
    expect(await same()).toBeNull();
    t.lists.has(THERE, 1, 2, 3, 4);
    expect(await same()).not.toBeNull();
  });

  it('E2 not while a stream of that account is open here: it waits until it has gone', async () => {
    t.plays(THERE);
    const found = same();
    await flush();
    expect(t.asked()).toEqual(['A background']);
    t.playback.set({ s: 'releasing', reason: 'back' });
    await flush();
    expect(t.asked()).toEqual([]);
    t.plays(null);
    expect(await found).not.toBeNull();
    expect(t.asked()).toEqual(['B background']);
  });

  it('E2 a play of that account takes the request back; the list is asked for again after it', async () => {
    const answer = t.lists.hold(THERE);
    const found = same();
    await flush();
    expect(t.lastSignal()?.aborted).toBe(false);
    t.plays(THERE);
    expect(t.lastSignal()?.aborted).toBe(true);
    await flush();
    expect(t.asked()).toEqual(['A background', 'B background']);
    answer();
    t.plays(null);
    expect(await found).not.toBeNull();
    expect(t.asked()).toEqual(['B background']);
  });

  it('the account that plays the next episode doesn’t wait for itself', async () => {
    // Autoplay: the next one plays from A, whose list the player has just read.
    t.plays(HERE);
    expect(await same()).not.toBeNull();
    expect(t.asked()).toEqual(['A background', 'B background']);
  });
});

describe('the same episode, somebody waiting', () => {
  it('E11 both lists in the user lane; two that count differently, and there is none', async () => {
    const uhd = copy(1, 'Larkhollow 4K (2021)', { id: '11', kind: 'series' });
    t.lists.has(uhd, 1, 2, 3, 4);
    const same = () => t.episodes.same(refOf(uhd, 4), HERE, 'user', never);
    expect(await same()).toMatchObject({ accountId: A, item: { id: '1004' }, seriesId: '10' });
    expect(t.asked()).toEqual(['A user', 'A user']);
    t.lists.has(HERE, 1, 3, 4);
    expect(await same()).toBeNull();
  });

  it('for 5 s at most, and no longer than the person', async () => {
    t.lists.hold(THERE);
    const late = t.episodes.list({ accountId: B, seriesId: '20' });
    await flush();
    t.clock.advance(LIST_WAIT_MS);
    expect(await late).toBeNull();
    const gone = new AbortController();
    const left = t.episodes.same(refOf(HERE, 4), THERE, 'user', gone.signal);
    await flush();
    gone.abort();
    expect(await left).toBeNull();
    expect(t.lastSignal()?.aborted).toBe(true);
  });
});

describe('what only another account has', () => {
  const next = (over?: Partial<CopyChoice>, from = refOf(HERE, 5)) =>
    t.episodes.next(from, () => choice(over), never);

  it('E4 the account that plays has no next episode and another has it: that one', async () => {
    t.memory.note(cardOf(HERE, THERE));
    t.lists.has(THERE, 1, 2, 3, 4, 5, 6);
    expect(await next()).toMatchObject({
      accountId: B,
      item: { id: '2006', title: 'Larkhollow · S02E06' },
      seriesId: '20',
      episode: { season: 2, number: 6 },
    });
    expect(t.asked()).toEqual(['A user', 'B user']);
  });

  it('E7 the account in use has it and the one that plays hasn’t: that of the account in use', async () => {
    t.memory.note(cardOf(HERE, THERE));
    t.lists.has(HERE, 1, 2, 3, 4, 5, 6);
    expect(await next({}, refOf(THERE, 5))).toMatchObject({ accountId: A, item: { id: '1006' } });
  });

  it('E5 none while its own series has a next one, and no other account is asked then', async () => {
    t.memory.note(cardOf(HERE, THERE));
    t.lists.has(HERE, 1, 2, 3, 4, 5, 6);
    t.lists.has(THERE, 1, 2, 3, 4, 5, 6);
    expect(await next()).toBeNull();
    expect(t.asked()).toEqual(['A user']);
  });

  it('in the order a card opens its copies; one that doesn’t take part, or counts differently, is passed over', async () => {
    t.memory.note(cardOf(HERE, THERE, THIRD));
    t.lists.has(THERE, 1, 2, 3, 4, 5, 6);
    t.lists.has(THIRD, 1, 2, 3, 4, 5, 6);
    expect(await next({ accounts: [A, C, B] })).toMatchObject({ accountId: C });
    expect(await next({ accounts: [A, B] })).toMatchObject({ accountId: B });
    expect(await next({ accounts: [A] })).toBeNull();
    t.lists.has(THIRD, 1, 2, 4, 5, 6);
    expect(await next({ accounts: [A, C, B] })).toMatchObject({ accountId: B });
  });

  it('without a card nothing is read, and there is none', async () => {
    t.lists.has(THERE, 1, 2, 3, 4, 5, 6);
    expect(await next()).toBeNull();
    expect(t.asked()).toEqual([]);
  });
});
