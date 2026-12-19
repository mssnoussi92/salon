// The next episode across seasons (CORE-09a; PRD US-34 AC1, AC3; US-33 AC3; US-35; US-36 AC1).
// Placeholder series only.
import { describe, expect, it } from 'vitest';
import type { Episode } from '../catalogue.ts';
import { itemKeyOf, parseLibraryKey, type ItemKey } from '../ids/index.ts';
import type { Progress } from '../library.ts';
import {
  compareEpisodes,
  episodeAfter,
  nextEpisode,
  type EpisodeProgress,
  type NextEpisode,
} from './next-episode.ts';

const MIN = 60;
const EPISODE_SEC = 45 * MIN;

/** A placeholder episode; `durationSec: null` leaves the duration out. */
function ep(
  season: number,
  number: number,
  id = `${season}x${number}`,
  durationSec: number | null = EPISODE_SEC,
): Episode {
  const base = { id, seriesId: 'series-1', season, number, container: 'mp4' };
  return durationSec === null ? base : { ...base, durationSec };
}

/** S01E01–S01E03, S02E01–S02E02. */
const SERIES = { episodes: [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1), ep(2, 2)] };

interface Played {
  readonly positionSec: number;
  readonly at: number;
  readonly durationSec?: number;
  readonly watched?: boolean;
  readonly deletedAt?: number;
}

/** A progress lookup by episode ID, as LibraryService builds it from the series' records. */
function playedAs(records: Readonly<Record<string, Played>>) {
  return (episode: Episode): EpisodeProgress | undefined => {
    const played = records[episode.id];
    if (played === undefined) return undefined;
    const { positionSec, at, durationSec, watched = false, deletedAt } = played;
    return {
      positionSec,
      updatedAt: at,
      watched,
      ...(durationSec === undefined ? {} : { durationSec }),
      ...(deletedAt === undefined ? {} : { deletedAt }),
    };
  };
}

const done = (at: number): Played => ({ positionSec: EPISODE_SEC, at, watched: true });
const label = (next: NextEpisode | undefined): string | undefined => {
  if (next === undefined) return undefined;
  const place = `S${next.episode.season}E${next.episode.number}`;
  return next.reason === 'resume'
    ? `resume ${place} at ${next.positionSec}`
    : `${next.reason} ${place}`;
};

describe('nextEpisode: the four rows of US-34 AC1', () => {
  it('the last episode played is in progress: resume it where it stopped', () => {
    const next = nextEpisode(
      SERIES,
      playedAs({ '1x1': done(1), '2x1': { positionSec: 750, at: 2 } }),
    );
    expect(next).toEqual({ reason: 'resume', episode: ep(2, 1), positionSec: 750 });
  });

  it('otherwise, a next episode exists: play it from the start', () => {
    expect(label(nextEpisode(SERIES, playedAs({ '1x1': done(1) })))).toBe('next S1E2');
  });

  it('every episode is watched: watch again from the first', () => {
    const all = playedAs({
      '1x1': done(1),
      '1x2': done(2),
      '1x3': done(3),
      '2x1': done(4),
      '2x2': done(5),
    });
    expect(nextEpisode(SERIES, all)).toEqual({ reason: 'again', episode: ep(1, 1) });
  });

  it('nothing has been watched: play the first', () => {
    expect(nextEpisode(SERIES, playedAs({}))).toEqual({ reason: 'first', episode: ep(1, 1) });
  });
});

describe('nextEpisode: "next" crosses seasons (US-34 AC3)', () => {
  it('goes from the last episode of a season to the first of the next', () => {
    expect(label(nextEpisode(SERIES, playedAs({ '1x3': done(1) })))).toBe('next S2E1');
  });

  it('skips missing numbers and missing seasons', () => {
    const gaps = { episodes: [ep(1, 1), ep(1, 4), ep(3, 2), ep(3, 7)] };
    expect(label(nextEpisode(gaps, playedAs({ '1x1': done(1) })))).toBe('next S1E4');
    expect(label(nextEpisode(gaps, playedAs({ '1x4': done(1) })))).toBe('next S3E2');
    expect(label(nextEpisode(gaps, playedAs({ '3x2': done(1) })))).toBe('next S3E7');
  });

  it('sorts the episodes itself and leaves the given list as it was', () => {
    const shuffled = { episodes: [ep(2, 2), ep(1, 3), ep(2, 1), ep(1, 1), ep(1, 2)] };
    const before = [...shuffled.episodes];
    expect(label(nextEpisode(shuffled, playedAs({})))).toBe('first S1E1');
    expect(label(nextEpisode(shuffled, playedAs({ '1x3': done(1) })))).toBe('next S2E1');
    expect(shuffled.episodes).toEqual(before);
  });
});

describe('nextEpisode: which record is "the last episode played"', () => {
  it('is the one updated last, not the latest in the series', () => {
    // A rewatch of S01E02 after S02E01: the series continues from S01E02.
    const records = playedAs({ '2x1': done(5), '1x2': { positionSec: 300, at: 9 } });
    expect(label(nextEpisode(SERIES, records))).toBe('resume S1E2 at 300');
    expect(label(nextEpisode(SERIES, playedAs({ '2x1': done(5), '1x2': done(9) })))).toBe(
      'next S1E3',
    );
  });

  it('goes to the later episode when two records have the same time', () => {
    expect(label(nextEpisode(SERIES, playedAs({ '1x1': done(4), '1x2': done(4) })))).toBe(
      'next S1E3',
    );
  });

  it('ignores a tombstoned record (Continue watching removed, US-40 AC4)', () => {
    const records = playedAs({
      '1x1': done(1),
      '1x3': { positionSec: 900, at: 7, deletedAt: 7 },
    });
    expect(label(nextEpisode(SERIES, records))).toBe('next S1E2');
    expect(
      label(nextEpisode(SERIES, playedAs({ '1x2': { positionSec: 900, at: 3, deletedAt: 3 } }))),
    ).toBe('first S1E1');
  });

  it('accepts the stored Progress records themselves', () => {
    const library = parseLibraryKey('xtream:http://provider.example:8080');
    if (library === null) throw new Error('placeholder library key');
    const key = (episode: Episode): ItemKey => itemKeyOf(library, 'episode', episode.id);
    const record: Progress = {
      itemKey: key(ep(1, 2)),
      libraryKey: library,
      kind: 'episode',
      positionSec: 1200,
      durationSec: EPISODE_SEC,
      seriesId: 'series-1',
      season: 1,
      episode: 2,
      snapshot: { title: 'Example Series' },
      watched: false,
      updatedAt: 1,
    };
    const byKey = new Map<ItemKey, Progress>([[record.itemKey, record]]);
    expect(label(nextEpisode(SERIES, (episode) => byKey.get(key(episode))))).toBe(
      'resume S1E2 at 1200',
    );
  });
});

describe('nextEpisode: the watched state of the last episode played (CORE-09a rule)', () => {
  it('uses the record’s watched flag, then the 95 % rule', () => {
    expect(
      label(nextEpisode(SERIES, playedAs({ '1x1': { positionSec: 30, at: 1, watched: true } }))),
    ).toBe('next S1E2');
    // 95 % of the record's duration, not flagged yet: watched.
    const at95 = { positionSec: 2565, at: 1, durationSec: EPISODE_SEC };
    expect(label(nextEpisode(SERIES, playedAs({ '1x1': at95 })))).toBe('next S1E2');
  });

  it('takes the episode’s duration when the record has none', () => {
    expect(label(nextEpisode(SERIES, playedAs({ '1x1': { positionSec: 2600, at: 1 } })))).toBe(
      'next S1E2',
    );
    const noDuration = { episodes: [ep(1, 1, '1x1', null), ep(1, 2)] };
    // Without any duration, 2,600 s is still "in progress": only the end or 95 % make it watched.
    expect(label(nextEpisode(noDuration, playedAs({ '1x1': { positionSec: 2600, at: 1 } })))).toBe(
      'resume S1E1 at 2600',
    );
  });

  it('plays an episode stopped within 60 s again from the start (open point 2)', () => {
    expect(
      nextEpisode(SERIES, playedAs({ '1x1': done(1), '1x2': { positionSec: 45, at: 2 } })),
    ).toEqual({
      reason: 'next',
      episode: ep(1, 2),
    });
  });

  it('after the final episode, goes back to the first one not watched yet (open point 2)', () => {
    const skipped = playedAs({ '1x1': done(1), '1x3': done(2), '2x1': done(3), '2x2': done(4) });
    expect(label(nextEpisode(SERIES, skipped))).toBe('next S1E2');
    // An episode only started (under 60 s) isn't watched either.
    const started = playedAs({
      '1x1': done(1),
      '1x2': { positionSec: 20, at: 2 },
      '1x3': done(3),
      '2x1': done(4),
      '2x2': done(5),
    });
    expect(label(nextEpisode(SERIES, started))).toBe('next S1E2');
  });
});

describe('nextEpisode: specials and duplicates (open points 1 and 2)', () => {
  const withSpecials = { episodes: [ep(0, 1), ep(0, 2), ep(1, 1), ep(1, 2), ep(2, 1)] };

  it('starts a series at S01E01, not at a special', () => {
    expect(label(nextEpisode(withSpecials, playedAs({})))).toBe('first S1E1');
  });

  it('comes to the specials after the last numbered season', () => {
    expect(label(nextEpisode(withSpecials, playedAs({ '2x1': done(1) })))).toBe('next S0E1');
    expect(label(nextEpisode(withSpecials, playedAs({ '0x1': done(1) })))).toBe('next S0E2');
  });

  it('a series of specials only starts at its first special', () => {
    expect(label(nextEpisode({ episodes: [ep(0, 2), ep(0, 1)] }, playedAs({})))).toBe('first S0E1');
  });

  it('never makes a second entry of the same episode "next", and counts either as watched', () => {
    const twice = { episodes: [ep(1, 1), ep(1, 2, 'a'), ep(1, 2, 'b'), ep(1, 3)] };
    expect(nextEpisode(twice, playedAs({ '1x1': done(1) }))).toEqual({
      reason: 'next',
      episode: ep(1, 2, 'a'),
    });
    expect(label(nextEpisode(twice, playedAs({ b: done(1) })))).toBe('next S1E3');
    const allButA = playedAs({ '1x1': done(1), b: done(2), '1x3': done(3) });
    expect(nextEpisode(twice, allButA)).toEqual({ reason: 'again', episode: ep(1, 1) });
  });
});

describe('nextEpisode: a series without episodes', () => {
  it('has no next episode', () => {
    expect(nextEpisode({ episodes: [] }, playedAs({}))).toBeUndefined();
  });
});

describe('episodeAfter (US-35 autoplay, US-36 AC1)', () => {
  it('is the next number, then the next season', () => {
    expect(episodeAfter(SERIES, ep(1, 1))).toEqual(ep(1, 2));
    expect(episodeAfter(SERIES, ep(1, 3))).toEqual(ep(2, 1));
    expect(episodeAfter(SERIES, ep(2, 2))).toBeUndefined();
  });

  it('finds its place by season and number, for an episode of details loaded earlier', () => {
    expect(episodeAfter(SERIES, { season: 1, number: 2 })).toEqual(ep(1, 3));
    // An episode the refreshed details no longer list: the first one after its place.
    expect(episodeAfter({ episodes: [ep(1, 1), ep(1, 4), ep(2, 1)] }, ep(1, 2))).toEqual(ep(1, 4));
    expect(episodeAfter(SERIES, { season: 1, number: 9 })).toEqual(ep(2, 1));
  });

  it('skips a second entry of the same episode and puts specials last', () => {
    const twice = { episodes: [ep(1, 2, 'b'), ep(1, 1), ep(1, 2, 'a'), ep(0, 1)] };
    expect(episodeAfter(twice, ep(1, 1))).toEqual(ep(1, 2, 'b'));
    expect(episodeAfter(twice, ep(1, 2, 'a'))).toEqual(ep(0, 1));
    expect(episodeAfter(twice, ep(0, 1))).toBeUndefined();
  });
});

describe('compareEpisodes (viewing order)', () => {
  it('orders by season, then number, with specials after the numbered seasons', () => {
    const places = [ep(2, 1), ep(0, 3), ep(1, 10), ep(10, 1), ep(1, 2), ep(0, 1)];
    expect([...places].sort(compareEpisodes).map((e) => e.id)).toEqual([
      '1x2',
      '1x10',
      '2x1',
      '10x1',
      '0x1',
      '0x3',
    ]);
    expect(compareEpisodes(ep(1, 1), ep(1, 1))).toBe(0);
    expect(compareEpisodes(ep(0, 1), ep(0, 1))).toBe(0);
  });
});
