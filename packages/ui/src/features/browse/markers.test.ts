// Watched and progress markers (US-31): a badge to what a card draws, a record to the facts its
// words say. Made-up records on provider.example only.
import { itemKeyOf, libraryKeyOf, sourceKeyOf, type Progress } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { markerOf, progressFacts } from './markers.ts';

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

function record(o: Partial<Progress> & { readonly snapshotDuration?: number } = {}): Progress {
  const { snapshotDuration, ...rest } = o;
  return {
    itemKey: itemKeyOf(LIBRARY, 'movie', '7'),
    libraryKey: LIBRARY,
    kind: 'movie',
    positionSec: 750,
    snapshot: {
      title: 'Example Film',
      ...(snapshotDuration === undefined ? {} : { durationSec: snapshotDuration }),
    },
    watched: false,
    updatedAt: 1,
    ...rest,
  };
}

describe('markerOf (US-31 AC1, AC2)', () => {
  it('draws nothing without a badge, or below 60 s', () => {
    expect(markerOf(undefined)).toEqual({ watched: false });
    expect(markerOf({ fav: true, progress: 'none' })).toEqual({ watched: false });
  });

  it('draws the bar to scale while in progress', () => {
    expect(markerOf({ fav: false, progress: 'inProgress', pct: 0.42 })).toEqual({
      watched: false,
      progress: 0.42,
    });
  });

  it('draws no bar for an item in progress whose duration is unknown', () => {
    expect(markerOf({ fav: false, progress: 'inProgress' })).toEqual({ watched: false });
  });

  it('draws the tick once watched, whatever share was saved', () => {
    expect(markerOf({ fav: false, progress: 'watched' })).toEqual({ watched: true });
    expect(markerOf({ fav: true, progress: 'watched', pct: 0.4 })).toEqual({ watched: true });
  });
});

describe('progressFacts', () => {
  it('reads the record’s duration: the position, the duration, what is left', () => {
    expect(progressFacts(record({ durationSec: 2640 }))).toEqual({
      atSec: 750,
      durationSec: 2640,
      leftMs: 1_890_000,
    });
  });

  it('falls back on the saved details’ duration, as the library’s rule does', () => {
    expect(progressFacts(record({ snapshotDuration: 6000 })).durationSec).toBe(6000);
    expect(progressFacts(record({ durationSec: 3000, snapshotDuration: 6000 })).durationSec).toBe(
      3000,
    );
  });

  it('knows no duration when none is usable', () => {
    expect(progressFacts(record())).toEqual({ atSec: 750 });
    expect(progressFacts(record({ snapshotDuration: 0 }))).toEqual({ atSec: 750 });
  });

  it('never leaves less than nothing', () => {
    expect(progressFacts(record({ positionSec: 3100, durationSec: 3000 })).leftMs).toBe(0);
  });
});
