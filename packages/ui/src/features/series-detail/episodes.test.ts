// What the series page makes of a detail (US-33 AC1, AC2; US-34 AC1–AC3): the seasons by number
// from the episodes alone, each season's episodes in order, the main button's action and the rule
// it shares with Home's Up next, what an episode row shows, and an episode as the player takes it.
// Made-up episodes only.
import {
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type Progress,
} from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  codeOf,
  continueSeries,
  episodeFacts,
  episodeItem,
  mainActionOf,
  seasonIndexOf,
} from './episodes.ts';

const ep = (season: number, number: number, extra: Partial<Episode> = {}): Episode => ({
  id: `e${String(season)}-${String(number)}`,
  seriesId: '42',
  season,
  number,
  container: 'mkv',
  ...extra,
});

const SERIES: ItemSummary = {
  kind: 'series',
  id: '42',
  name: 'FR - Series 42 (2016)',
  title: 'Series 42',
  image: 'http://images.example/poster/42.jpg',
  categoryIds: ['100', '101'],
};

describe('seasonIndexOf (AC1)', () => {
  it('lists the seasons that have episodes, by number, each with its episodes in order', () => {
    const index = seasonIndexOf({
      episodes: [ep(2, 3), ep(2, 1), ep(0, 1), ep(10, 1), ep(2, 2), ep(1, 1)],
    });
    expect(index.seasons).toEqual([
      { number: 0, count: 1 },
      { number: 1, count: 1 },
      { number: 2, count: 3 },
      { number: 10, count: 1 },
    ]);
    expect(index.episodes.get(2)?.map((e) => e.number)).toEqual([1, 2, 3]);
  });

  it('keeps the adapter’s order for two entries with the same number', () => {
    const first = ep(1, 2, { id: 'a' });
    const second = ep(1, 2, { id: 'b' });
    const index = seasonIndexOf({ episodes: [first, ep(1, 1), second] });
    expect(index.episodes.get(1)?.map((e) => e.id)).toEqual(['e1-1', 'a', 'b']);
  });

  it('is empty for a series without episodes', () => {
    const index = seasonIndexOf({ episodes: [] });
    expect(index.seasons).toEqual([]);
    expect(index.episodes.size).toBe(0);
  });
});

describe('mainActionOf (US-34 AC1)', () => {
  const episode = ep(2, 4);

  it('maps CORE-09a’s choice to the button’s three kinds', () => {
    expect(mainActionOf({ reason: 'resume', episode, positionSec: 750 })).toEqual({
      kind: 'resume',
      episode,
      atSec: 750,
    });
    expect(mainActionOf({ reason: 'next', episode })).toEqual({ kind: 'play', episode });
    expect(mainActionOf({ reason: 'first', episode })).toEqual({ kind: 'play', episode });
    expect(mainActionOf({ reason: 'again', episode })).toEqual({ kind: 'again', episode });
  });

  it('is null for a series without episodes', () => {
    expect(mainActionOf(undefined)).toBeNull();
  });

  it('writes an episode’s place as S02E04', () => {
    expect(codeOf(episode)).toBe('S02E04');
    expect(codeOf(ep(0, 12))).toBe('S00E12');
  });
});

describe('continueSeries (US-34 AC1–AC3: the page’s main button and Up next’s card)', () => {
  const host = libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  );
  const DETAIL = { episodes: [ep(2, 1), ep(1, 2), ep(1, 1), ep(2, 2)] };
  /** The host's records: `positionSec` of 3000 s at `updatedAt`, by episode. */
  const records = (...played: [Episode, number, number][]) => {
    const byKey = new Map<ItemKey, Progress>();
    for (const [episode, positionSec, updatedAt] of played) {
      const itemKey = itemKeyOf(host, 'episode', episode.id);
      byKey.set(itemKey, {
        itemKey,
        libraryKey: host,
        kind: 'episode',
        positionSec,
        durationSec: 3000,
        snapshot: { title: 'Series 42' },
        watched: positionSec >= 2850,
        updatedAt,
      });
    }
    return (key: ItemKey) => byKey.get(key);
  };

  it('nothing played: Play S01E01; the last one in progress: Resume it where it stopped', () => {
    expect(continueSeries(DETAIL, host, records())).toEqual({ kind: 'play', episode: ep(1, 1) });
    expect(continueSeries(DETAIL, host, records([ep(1, 1), 2990, 1], [ep(1, 2), 750, 2]))).toEqual({
      kind: 'resume',
      episode: ep(1, 2),
      atSec: 750,
    });
  });

  it('crosses into the next season (AC3), and watches again once every episode is watched', () => {
    expect(continueSeries(DETAIL, host, records([ep(1, 2), 2990, 1]))).toEqual({
      kind: 'play',
      episode: ep(2, 1),
    });
    const all = records(
      [ep(1, 1), 2990, 1],
      [ep(1, 2), 2990, 2],
      [ep(2, 1), 2990, 3],
      [ep(2, 2), 2990, 4],
    );
    expect(continueSeries(DETAIL, host, all)).toEqual({ kind: 'again', episode: ep(1, 1) });
  });

  it('reads no record without a host, and has nothing for a series without episodes', () => {
    expect(continueSeries(DETAIL, null, records([ep(1, 1), 2990, 1]))).toEqual({
      kind: 'play',
      episode: ep(1, 1),
    });
    expect(continueSeries({ episodes: [] }, host, records())).toBeNull();
  });
});

describe('episodeFacts (AC2)', () => {
  it('gives the title, the duration and the plot when they are known', () => {
    expect(
      episodeFacts(ep(1, 1, { title: 'An Example', durationSec: 2400, plot: 'A made-up plot.' })),
    ).toEqual({ title: 'An Example', durationMs: 2_400_000, plot: 'A made-up plot.' });
  });

  it('leaves out what is missing, placeholder words and a duration under a minute', () => {
    expect(episodeFacts(ep(1, 1))).toEqual({});
    expect(episodeFacts(ep(1, 1, { title: 'undefined', plot: ' null ', durationSec: 30 }))).toEqual(
      {},
    );
    expect(episodeFacts(ep(1, 1, { durationSec: Number.NaN }))).toEqual({});
  });
});

describe('episodeItem (the player’s item)', () => {
  it('is the episode with the series’ title line, poster and categories', () => {
    expect(
      episodeItem(SERIES, ep(2, 4, { title: 'An Example', image: 'http://images.example/s.jpg' })),
    ).toEqual({
      kind: 'episode',
      id: 'e2-4',
      name: 'An Example',
      title: 'Series 42 · S02E04',
      categoryIds: ['100', '101'],
      container: 'mkv',
      image: 'http://images.example/poster/42.jpg',
    });
  });

  it('falls back to the episode’s code and still, and keeps the adult mark', () => {
    expect(episodeItem(null, ep(1, 3, { image: 'http://images.example/s.jpg' }))).toEqual({
      kind: 'episode',
      id: 'e1-3',
      name: 'S01E03',
      title: 'S01E03',
      categoryIds: [],
      container: 'mkv',
      image: 'http://images.example/s.jpg',
    });
    expect(episodeItem({ ...SERIES, adult: true }, ep(1, 1)).adult).toBe(true);
    expect(episodeItem(SERIES, ep(1, 1))).not.toHaveProperty('adult');
  });

  it('R1 has its series’ year, which its record keeps; none when the series says none (CORE-20)', () => {
    expect(episodeItem({ ...SERIES, year: 2016 }, ep(2, 4))).toMatchObject({
      title: 'Series 42 · S02E04',
      year: 2016,
    });
    expect(episodeItem(SERIES, ep(2, 4))).not.toHaveProperty('year');
  });
});
