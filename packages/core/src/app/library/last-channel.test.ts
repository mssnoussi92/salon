// The channel watched last on this device (CORE-11e; 05 §4.5): when it counts, what is kept of it,
// and when it is forgotten. The controller's state is a store the test sets; the clock is the
// test's. Placeholders only (AGENTS.md rule 2).
import { afterEach, describe, expect, it } from 'vitest';
import { NOW, testClock } from '../../data/catalogue.test-support.ts';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  type AccountId,
  type LastChannel,
  type LibraryKey,
} from '../../domain/index.ts';
import {
  writable,
  type PlaybackState,
  type PlayContext,
  type Unsubscribe,
} from '../../ports/index.ts';
import {
  ACCOUNT,
  channelList,
  film,
  HLSJS,
  HTML5,
  liveContext,
  vodContext,
} from '../playback/testing/fixtures.ts';
import {
  followLastChannel,
  isLastChannel,
  LAST_CHANNEL_AFTER_MS,
  type LastChannelDeps,
} from './last-channel.ts';
import { LIBRARY, OTHER_LIBRARY } from './library.test-support.ts';

const LIST = channelList(5, ['fr']);
/** Channel 1 to 5 of the list, as the player has it. */
const ch = (n: number): PlayContext => ({ ...liveContext(LIST, n - 1), langHint: ['fr'] });
const playing = (ctx: PlayContext, paused = false): PlaybackState => ({
  s: 'playing',
  ctx,
  route: HLSJS,
  paused,
  muted: false,
});
const starting = (ctx: PlayContext): PlaybackState => ({
  s: 'starting',
  ctx,
  route: HLSJS,
  since: 0,
});
const recovering = (ctx: PlayContext): PlaybackState => ({ s: 'recovering', ctx, attempt: 1 });
const IDLE: PlaybackState = { s: 'idle' };

let stop: Unsubscribe | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
});

/** `servers`: each saved account's library; absent, the page session. */
function setup(servers?: readonly (readonly [AccountId, LibraryKey])[], before?: LastChannel) {
  const clock = testClock();
  const playback = writable<PlaybackState>(IDLE);
  const value = writable<LastChannel | null>(before ?? null);
  const writes: (LastChannel | null)[] = [];
  const saved = new Map(servers);
  const accounts = writable([...saved.keys()].map((id) => ({ id })));
  const services: LastChannelDeps['services'] = {
    session: { accounts },
    account(id) {
      const libraryKey = saved.get(id);
      return libraryKey === undefined ? undefined : { libraryKey };
    },
  };
  stop = followLastChannel({
    kept: {
      value,
      set(next) {
        writes.push(next);
        value.set(next);
        // The root's setting rejects after it logged: the follower has nothing to add.
        return Promise.reject(new Error('not stored'));
      },
    },
    playback,
    clock,
    ...(servers === undefined ? {} : { services }),
  });
  return {
    clock,
    playback,
    writes,
    /** The saved accounts are now these. */
    save: (now: readonly (readonly [AccountId, LibraryKey])[]): void => {
      saved.clear();
      for (const [id, libraryKey] of now) saved.set(id, libraryKey);
      accounts.set(now.map(([id]) => ({ id })));
    },
  };
}

const HERE = [[ACCOUNT, LIBRARY]] as const;
const OTHER_ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(2));

const LIST_ID = liveContext(LIST, 0).zapList?.listId ?? '';
/** What is kept of channel `n`, counted at `watchedAt`. */
const kept = (n: number, watchedAt = NOW + LAST_CHANNEL_AFTER_MS): LastChannel => ({
  itemKey: ch(n).itemKey,
  libraryKey: LIBRARY,
  kind: 'live',
  snapshot: { title: `Channel ${String(n)}`, num: n, categoryIds: ['1'], langTags: ['fr'] },
  watchedAt,
  listId: LIST_ID,
});

describe('when a channel counts as watched', () => {
  it('once it has played 60 s, as a film counts as begun (US-40 AC2): one write, with its date', () => {
    expect(LAST_CHANNEL_AFTER_MS).toBe(60_000);
    const { clock, playback, writes } = setup(HERE);
    playback.set(starting(ch(1)));
    clock.advance(10_000);
    playback.set(playing(ch(1)));
    clock.advance(59_999);
    expect(writes).toEqual([]);
    clock.advance(1);
    expect(writes).toEqual([kept(1, NOW + 70_000)]);
    // The hours after, a tick of the state, and the end write nothing more.
    clock.advance(3 * 60 * 60 * 1000);
    playback.set(playing({ ...ch(1) }));
    clock.advance(60_000);
    playback.set({ s: 'releasing', reason: 'back' });
    playback.set(IDLE);
    clock.advance(60_000);
    expect(writes).toHaveLength(1);
  });

  it('a zap leaves nothing behind: the channel stayed on counts, from its own first picture', () => {
    const { clock, playback, writes } = setup(HERE);
    for (const n of [1, 2, 3]) {
      playback.set(playing(ch(n)));
      clock.advance(40_000);
    }
    expect(writes).toEqual([]);
    clock.advance(20_000);
    expect(writes).toEqual([kept(3, NOW + 140_000)]);
    // The next one replaces it: one record, never a history.
    playback.set(playing(ch(4)));
    clock.advance(60_000);
    expect(writes).toEqual([kept(3, NOW + 140_000), kept(4, NOW + 200_000)]);
  });

  it('a recovery doesn’t start the count again', () => {
    const { clock, playback, writes } = setup(HERE);
    playback.set(playing(ch(1)));
    clock.advance(30_000);
    playback.set(recovering(ch(1)));
    clock.advance(10_000);
    playback.set({ ...playing(ch(1)), route: HTML5 } as PlaybackState);
    clock.advance(20_000);
    expect(writes).toEqual([kept(1)]);
  });

  it('a pause, a stop and a failure do; a start the browser held back never counts', () => {
    const { clock, playback, writes } = setup(HERE);
    const between: readonly PlaybackState[] = [
      playing(ch(1), true),
      IDLE,
      { s: 'failed', ctx: ch(1), error: appError('STREAM_FAILED', 'play'), external: [] },
    ];
    for (const state of between) {
      playback.set(playing(ch(1)));
      clock.advance(50_000);
      playback.set(state);
      clock.advance(120_000);
    }
    expect(writes).toEqual([]);
    playback.set(playing(ch(1)));
    clock.advance(60_000);
    expect(writes).toHaveLength(1);
  });

  it('a film never does; it ends the count of the channel before it', () => {
    const { clock, playback, writes } = setup(HERE);
    playback.set(playing(ch(1)));
    clock.advance(30_000);
    playback.set(playing(vodContext(film())));
    clock.advance(600_000);
    expect(writes).toEqual([]);
  });

  it('a channel already playing when it starts to follow counts too; none does once it stopped', () => {
    const { clock, playback, writes } = setup(HERE);
    playback.set(playing(ch(2)));
    stop?.();
    clock.advance(60_000);
    playback.set(playing(ch(3)));
    clock.advance(60_000);
    expect(writes).toEqual([]);
    const later = testClock();
    const value = writable<LastChannel | null>(null);
    stop = followLastChannel({
      kept: {
        value,
        set(next) {
          value.set(next);
          return Promise.resolve();
        },
      },
      playback,
      clock: later,
    });
    later.advance(60_000);
    expect(value.get()).toEqual(kept(3));
  });
});

describe('what is kept', () => {
  /** Channel 1 as another account's copy of it plays. */
  const copyOf1 = (): PlayContext => {
    const { accountId, item, itemKey, zapList } = ch(1);
    return {
      accountId: OTHER_ACCOUNT,
      item: { ...item, id: '900', title: 'The copy' },
      itemKey: itemKeyOf(OTHER_LIBRARY, 'live', '900'),
      langHint: ['en'],
      // A copy goes on in the list of the channel chosen (other-sources.ts).
      ...(zapList === undefined ? {} : { zapList }),
      origin: { accountId, item, itemKey, langHint: ['fr'] },
    };
  };

  it('another account’s copy counts as the channel chosen, in its library (ADR-0020 §3.9)', () => {
    const { clock, playback, writes } = setup([...HERE, [OTHER_ACCOUNT, OTHER_LIBRARY]]);
    playback.set(playing(ch(1)));
    clock.advance(30_000);
    // The channel failed and its copy took over: the same choice, one count.
    playback.set(playing(copyOf1()));
    clock.advance(30_000);
    expect(writes).toEqual([kept(1)]);
  });

  it('so does a copy that plays from the start, the channel itself never having played', () => {
    const { clock, playback, writes } = setup([...HERE, [OTHER_ACCOUNT, OTHER_LIBRARY]]);
    playback.set(starting(ch(1)));
    playback.set(starting(copyOf1()));
    playback.set(playing(copyOf1()));
    clock.advance(60_000);
    expect(writes).toEqual([kept(1)]);
  });

  it('no address with credentials, and nothing else of the stream', () => {
    const { clock, playback, writes } = setup(HERE);
    const { item, ...ctx } = ch(1);
    const logo = 'http://provider.example:8080/live/USER/PASS/101.png';
    playback.set(playing({ ...ctx, item: { ...item, image: logo } }));
    clock.advance(60_000);
    expect(writes).toEqual([kept(1)]);
  });

  it('the page session, which saves no account, keeps it for the page', () => {
    const { clock, playback, writes } = setup();
    playback.set(playing(ch(1)));
    clock.advance(60_000);
    expect(writes).toEqual([kept(1)]);
  });
});

describe('the list it was watched from', () => {
  const SALON = 'group:live/ar/sport';
  /** Channel `n` with no list, as a resumed one starts. */
  const alone = (n: number): PlayContext => {
    const { zapList, ...rest } = ch(n);
    expect(zapList).toBeDefined();
    return rest;
  };
  const inList = (n: number, listId: string): PlayContext => ({
    ...alone(n),
    zapList: { listId, entries: LIST, index: n - 1 },
  });
  const count = ({ clock, playback }: ReturnType<typeof setup>, ctx: PlayContext): void => {
    playback.set(playing(ctx));
    clock.advance(LAST_CHANNEL_AFTER_MS);
  };

  it('is kept by its ID, and a channel without one says none', () => {
    const one = setup(HERE);
    count(one, inList(1, SALON));
    expect(one.writes.map((record) => record?.listId)).toEqual([SALON]);
    count(one, alone(2));
    expect(one.writes[1]).not.toHaveProperty('listId');
  });

  it('a channel resumed before its list is found keeps the one it had', () => {
    const one = setup(HERE, { ...kept(1), listId: SALON });
    count(one, alone(1));
    expect(one.writes).toEqual([{ ...kept(1), listId: SALON }]);
  });

  it('a list that joins the channel while it counts is the one kept, in the same write', () => {
    const one = setup(HERE);
    one.playback.set(playing(alone(1)));
    one.clock.advance(30_000);
    one.playback.set(playing(inList(1, SALON)));
    one.clock.advance(30_000);
    expect(one.writes).toEqual([{ ...kept(1), listId: SALON }]);
  });

  it('one that takes its place later too, and the date stays', () => {
    const one = setup(HERE);
    count(one, inList(1, SALON));
    one.clock.advance(60_000);
    one.playback.set(playing(inList(1, 'favourites')));
    one.playback.set(playing(inList(1, 'favourites')));
    expect(one.writes.slice(1)).toEqual([{ ...kept(1), listId: 'favourites' }]);
    // Cleared meanwhile: nothing comes back.
    one.playback.set(playing(inList(1, 'favourites')));
    expect(one.writes).toHaveLength(2);
  });
});

describe('when it is forgotten', () => {
  it('with the last saved account of its server: deleted, replaced by another server, all removed', () => {
    const other = [OTHER_ACCOUNT, OTHER_LIBRARY] as const;
    for (const after of [[other], [[ACCOUNT, OTHER_LIBRARY] as const, other], []]) {
      const { save, writes } = setup([...HERE, other], kept(1));
      save(after);
      expect(writes).toEqual([null]);
      // Once.
      save([]);
      expect(writes).toEqual([null]);
      stop?.();
    }
  });

  it('not while another account is on its server, nor with an account of another one', () => {
    const { save, writes } = setup(
      [
        ...HERE,
        [OTHER_ACCOUNT, LIBRARY],
        [accountIdFromBytes(new Array<number>(16).fill(3)), OTHER_LIBRARY],
      ],
      kept(1),
    );
    save([[OTHER_ACCOUNT, LIBRARY]]);
    expect(writes).toEqual([]);
    save([]);
    expect(writes).toEqual([null]);
  });

  it('an account deleted while its channel is counted leaves nothing', () => {
    const { clock, playback, save, writes } = setup(HERE);
    playback.set(playing(ch(1)));
    clock.advance(30_000);
    save([]);
    clock.advance(30_000);
    expect(writes).toEqual([]);
  });
});

describe('a stored value', () => {
  it('is one when it names a channel of its library, with a title and a date', () => {
    expect(isLastChannel(kept(1))).toBe(true);
    // One from before 2 January 2027 says no list.
    expect(isLastChannel({ ...kept(1), listId: undefined })).toBe(true);
    const { itemKey, ...rest } = kept(1);
    const damaged: readonly unknown[] = [
      null,
      'channel',
      [],
      rest,
      { ...rest, itemKey: 'nonsense' },
      { ...rest, itemKey: itemKeyOf(LIBRARY, 'movie', '101') },
      { ...rest, itemKey: itemKeyOf(OTHER_LIBRARY, 'live', '101') },
      { ...rest, itemKey, kind: 'movie' },
      { ...rest, itemKey, watchedAt: '1' },
      { ...rest, itemKey, watchedAt: Number.NaN },
      { ...rest, itemKey, snapshot: { num: 1 } },
      { ...rest, itemKey, snapshot: null },
      { ...rest, itemKey, listId: 7 },
    ];
    for (const value of damaged) expect(isLastChannel(value)).toBe(false);
  });
});
