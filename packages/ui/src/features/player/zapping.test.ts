// Last channel's own copy of the controller's history (US-22) with a copy from another account
// (PLY-28, ADR-0020 §3.9, E7): the copy takes its failed origin's place, so Last channel names the
// channel before the failed one, also while a press aims at the origin's channel in the list; back
// on that channel, Last channel names the copy, kept whole. A stand-in controller whose states the
// test writes and a manual Clock; placeholders only (AGENTS.md rule 2).
import {
  appError,
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
} from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { fakePlayback, liveChannels, manualClock, zapContextOf } from './test-support.tsx';
import { createZapping, type Zapping } from './zapping.ts';

const CHANNELS = liveChannels(4);
const OTHER = accountIdFromBytes(new Array<number>(16).fill(7));
const OTHER_LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8081 }),
);

/** Account OTHER's copy of `origin`, as the other-sources policy plays it. */
function copyOf(origin: PlayContext): PlayContext {
  const id = `9${origin.item.id}`;
  return {
    accountId: OTHER,
    item: { ...origin.item, id, title: `${origin.item.title} HD` },
    itemKey: itemKeyOf(OTHER_LIBRARY, 'live', id),
    ...(origin.zapList === undefined ? {} : { zapList: origin.zapList }),
    origin: { accountId: origin.accountId, itemKey: origin.itemKey, item: origin.item },
  };
}

let open: Zapping[] = [];
afterEach(() => {
  for (const zapping of open) zapping.dispose();
  open = [];
});

function setUp() {
  const clock = manualClock();
  const playback = fakePlayback(clock);
  const first = zapContextOf(CHANNELS, 0);
  const zapping = createZapping({
    playback,
    clock,
    item: first,
    handoff: { ctx: null },
    hints: null,
  });
  open.push(zapping);
  return { playback, zapping, first };
}

describe('Last channel with a copy from another account (PLY-28, E7)', () => {
  it('the copy takes its failed origin’s place: Last channel names the channel before it, also from the origin’s row; back there, it names the copy whole', async () => {
    const { playback, zapping, first } = setUp();
    await playback.play(first);
    playback.playing();
    // Channel 12 fails before its first frame; the policy plays another account's copy of it.
    const failed = zapContextOf(CHANNELS, 1);
    await playback.play(failed);
    playback.state.set({
      s: 'failed',
      ctx: failed,
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    const copy = copyOf(failed);
    await playback.play(copy);
    playback.playing();
    expect(zapping.last.get()?.itemKey).toBe(first.itemKey);

    // A burst of presses back to the copy's channel, from the list: the origin's own row.
    playback.banner.set({ itemKey: failed.itemKey, title: failed.item.title });
    expect(zapping.last.get()?.itemKey).toBe(first.itemKey);

    // Last channel went back to Channel 11: it now names the copy, not the failed origin.
    await playback.play(first);
    playback.playing();
    expect(zapping.last.get()).toMatchObject({ itemKey: copy.itemKey, title: copy.item.title });
  });

  it('a channel of the same account is still a channel of its own', async () => {
    const { playback, zapping, first } = setUp();
    await playback.play(first);
    playback.playing();
    const next = zapContextOf(CHANNELS, 2);
    await playback.play(next);
    playback.playing();
    expect(zapping.last.get()?.itemKey).toBe(first.itemKey);
    await playback.play(first);
    playback.playing();
    expect(zapping.last.get()?.itemKey).toBe(next.itemKey);
  });
});

describe('The list over the video grew (CHORE-LIVE-15)', () => {
  const PART = CHANNELS.slice(1);
  /** Channel 12 playing in a list that is without channel 11: its account hadn't answered. */
  function playing() {
    const all = setUp();
    const part = zapContextOf(PART, 0);
    all.zapping.tune(part);
    all.playback.playing();
    all.playback.play.mockClear();
    const whole = zapContextOf(CHANNELS, 1);
    const from = part.zapList?.entries ?? [];
    return { ...all, whole, from };
  }

  it('the channel playing goes on in the longer list: the next press walks it', () => {
    const { playback, zapping, whole, from } = playing();
    expect(zapping.relist(whole, from)).toBe(true);
    expect(playback.play.mock.calls).toEqual([[whole]]);
    playback.playing();
    zapping.zap(-1);
    expect(playback.banner.get()?.title).toBe('Channel 11');
  });

  it('not while a press waits for its channel, nor from another list, nor for another channel', () => {
    const { playback, zapping, whole, from } = playing();
    expect(zapping.relist(whole, whole.zapList?.entries ?? [])).toBe(false);
    expect(zapping.relist(zapContextOf(CHANNELS, 2), from)).toBe(false);
    expect(zapping.relist({ ...whole, accountId: OTHER }, from)).toBe(false);
    zapping.zap(1);
    expect(zapping.relist(whole, from)).toBe(false);
    expect(playback.play).not.toHaveBeenCalled();
  });

  it('nor once it failed: Try again plays what failed, in its list', () => {
    const { playback, zapping, whole, from } = playing();
    const ctx = zapContextOf(PART, 0);
    const error = appError('UNKNOWN', 'play');
    playback.state.set({ s: 'failed', ctx, error, external: [] });
    expect(zapping.relist(whole, from)).toBe(false);
  });
});
