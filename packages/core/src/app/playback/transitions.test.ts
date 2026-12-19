// The US-47 state machine as data (DESIGN.md §4): its shape, and the pairs it must refuse.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { RELEASE_REASONS, type PlaybackState, type ReleaseReason } from '../../ports/index.ts';
import { HTML5, liveContext, channelList } from './testing/fixtures.ts';
import { STATE_NAMES, TRANSITIONS, canTransition, type StateName } from './transitions.ts';

const ctx = liveContext(channelList(3), 0);
const error = { code: 'STREAM_FAILED', op: 'play' } as const;

/** One example state of each name. */
const STATE: Readonly<Record<StateName, PlaybackState>> = {
  idle: { s: 'idle' },
  starting: { s: 'starting', ctx, route: HTML5, since: 0 },
  playing: { s: 'playing', ctx, route: HTML5, paused: false, muted: false },
  recovering: { s: 'recovering', ctx, attempt: 1 },
  releasing: { s: 'releasing', reason: 'back' },
  failed: { s: 'failed', ctx, error, external: [] },
};

const releasing = (reason: ReleaseReason): PlaybackState => ({ s: 'releasing', reason });
const allowed = (from: StateName, to: StateName): boolean => canTransition(STATE[from], STATE[to]);

describe('the table (DESIGN.md §4.2)', () => {
  it('names every PlaybackState, and nothing else', () => {
    expectTypeOf<(typeof STATE_NAMES)[number]>().toEqualTypeOf<PlaybackState['s']>();
    expect(new Set(STATE_NAMES).size).toBe(STATE_NAMES.length);
  });

  it('numbers its rows T1 to T21, once each', () => {
    expect(TRANSITIONS.map((row) => row.id)).toEqual(
      Array.from({ length: 21 }, (_, i) => `T${String(i + 1)}`),
    );
  });

  it('leaves every state and enters every state', () => {
    for (const name of STATE_NAMES) {
      expect(TRANSITIONS.some((row) => row.from === name)).toBe(true);
      expect(TRANSITIONS.some((row) => row.to === name)).toBe(true);
    }
  });

  it('lists each pair of states once', () => {
    const pairs = TRANSITIONS.map((row) => `${row.from}>${row.to}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('limits reasons only on rows into releasing, with known reasons', () => {
    for (const row of TRANSITIONS.filter((r) => r.reasons !== undefined)) {
      expect(row.to).toBe('releasing');
      for (const reason of row.reasons ?? []) expect(RELEASE_REASONS).toContain(reason);
    }
  });

  it('marks the recovery rows, and only them, as PLY-01b', () => {
    const later = TRANSITIONS.filter((row) => row.item === 'PLY-01b').map((row) => row.id);
    expect(later).toEqual(['T9', 'T10', 'T11', 'T12', 'T13']);
  });

  it('marks the far seek’s row, and only it, as BUG-SEEK-1', () => {
    const seek = TRANSITIONS.filter((row) => row.item === 'BUG-SEEK-1');
    expect(seek.map((row) => [row.id, row.from, row.to])).toEqual([
      ['T21', 'starting', 'recovering'],
    ]);
  });
});

describe('canTransition', () => {
  it('allows the US-47 diagram’s arrows', () => {
    expect(allowed('idle', 'starting')).toBe(true);
    expect(allowed('starting', 'playing')).toBe(true);
    expect(allowed('playing', 'recovering')).toBe(true);
    expect(allowed('recovering', 'playing')).toBe(true);
    expect(allowed('playing', 'releasing')).toBe(true);
    expect(allowed('starting', 'releasing')).toBe(true);
    expect(allowed('recovering', 'releasing')).toBe(true);
    expect(allowed('releasing', 'idle')).toBe(true);
  });

  it('reaches failed only once the lease is free: from idle, releasing or failed (03 §6.3)', () => {
    const into = TRANSITIONS.filter((row) => row.to === 'failed').map((row) => row.from);
    expect([...into].sort()).toEqual(['failed', 'idle', 'releasing']);
    expect(allowed('starting', 'failed')).toBe(false);
    expect(allowed('playing', 'failed')).toBe(false);
    expect(allowed('recovering', 'failed')).toBe(false);
  });

  it('reaches idle only once nothing holds a stream: from idle, releasing or failed', () => {
    expect(allowed('starting', 'idle')).toBe(false);
    expect(allowed('playing', 'idle')).toBe(false);
    expect(allowed('recovering', 'idle')).toBe(false);
  });

  it('reaches playing only through a first frame: from starting, recovering or playing', () => {
    const into = TRANSITIONS.filter((row) => row.to === 'playing').map((row) => row.from);
    expect([...into].sort()).toEqual(['playing', 'recovering', 'starting']);
    expect(allowed('idle', 'playing')).toBe(false);
    expect(allowed('failed', 'playing')).toBe(false);
    expect(allowed('releasing', 'playing')).toBe(false);
  });

  it('never releases from idle or failed: they hold no in-app stream', () => {
    expect(allowed('idle', 'releasing')).toBe(false);
    expect(allowed('failed', 'releasing')).toBe(false);
  });

  it('recovers from playing, or from starting (T21: a far seek’s reopen), and restarts from recovering only through releasing', () => {
    const into = TRANSITIONS.filter((row) => row.to === 'recovering').map((row) => row.from);
    expect([...into].sort()).toEqual(['playing', 'recovering', 'starting']);
    expect(allowed('starting', 'recovering')).toBe(true);
    expect(allowed('releasing', 'recovering')).toBe(false);
    expect(allowed('recovering', 'starting')).toBe(false);
  });

  it('releases for ended only from playing, never in place of a release under way', () => {
    expect(canTransition(STATE.playing, releasing('ended'))).toBe(true);
    expect(canTransition(STATE.starting, releasing('ended'))).toBe(false);
    expect(canTransition(STATE.recovering, releasing('ended'))).toBe(false);
    expect(canTransition(releasing('zap'), releasing('ended'))).toBe(false);
  });

  it('releases for every other reason from starting, playing and recovering', () => {
    for (const reason of RELEASE_REASONS.filter((r) => r !== 'ended')) {
      expect(canTransition(STATE.starting, releasing(reason))).toBe(true);
      expect(canTransition(STATE.playing, releasing(reason))).toBe(true);
      expect(canTransition(STATE.recovering, releasing(reason))).toBe(true);
    }
  });

  it('lets a stop change the reason of a release under way', () => {
    expect(canTransition(releasing('zap'), releasing('back'))).toBe(true);
    expect(canTransition(releasing('ended'), releasing('hidden'))).toBe(true);
  });
});
