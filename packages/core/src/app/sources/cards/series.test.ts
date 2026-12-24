// One series in two accounts that may count differently (CORE-20; DESIGN.md §9).
import { describe, expect, it } from 'vitest';
import type { Episode } from '../../../domain/index.ts';
import { nextElsewhere, sameEpisode } from './series.ts';

/** `list('a', [3, 2])`: S01E01 to S01E03, S02E01 and S02E02. */
function list(account: string, seasons: readonly number[], without: readonly string[] = []) {
  const episodes = seasons.flatMap((count, at) =>
    Array.from({ length: count }, (_, i): Episode => {
      const [season, number] = [at + 1, i + 1];
      const place = `${String(season)}x${String(number)}`;
      return { id: `${account}${place}`, seriesId: account, season, number, container: 'mp4' };
    }),
  );
  return { episodes: episodes.filter(({ id }) => !without.includes(id.slice(1))) };
}

const at = (season: number, number: number) => ({ season, number });

describe('sameEpisode', () => {
  it('is the one at the same place when both count alike', () => {
    expect(sameEpisode(list('a', [3, 2]), list('b', [3, 5]), at(2, 2))?.id).toBe('b2x2');
  });

  it('is null when the other list hasn’t that episode', () => {
    expect(sameEpisode(list('a', [3, 2]), list('b', [3]), at(2, 1))).toBeNull();
  });

  it('is null when one of them lacks an earlier one: a shift may hide there', () => {
    expect(sameEpisode(list('a', [6]), list('b', [6], ['1x3']), at(1, 4))).toBeNull();
    expect(sameEpisode(list('a', [6]), list('b', [6], ['1x5']), at(1, 4))?.id).toBe('b1x4');
  });

  it('is null when one has a single long season', () => {
    expect(sameEpisode(list('a', [12, 12]), list('b', [24]), at(2, 3))).toBeNull();
  });
});

describe('nextElsewhere', () => {
  it('is the episode after this one that only the other account has', () => {
    expect(nextElsewhere(list('a', [3, 2]), list('b', [3, 4]), at(2, 2))?.id).toBe('b2x3');
  });

  it('is the other account’s next season', () => {
    expect(nextElsewhere(list('a', [3]), list('b', [3, 4]), at(1, 3))?.id).toBe('b2x1');
  });

  it('is null while this account has a next episode', () => {
    expect(nextElsewhere(list('a', [3, 2]), list('b', [3, 4]), at(1, 3))).toBeNull();
  });

  it('is null when the other has no more either, or counts in another way', () => {
    expect(nextElsewhere(list('a', [3]), list('b', [3]), at(1, 3))).toBeNull();
    expect(nextElsewhere(list('a', [3]), list('b', [5], ['1x2']), at(1, 3))).toBeNull();
  });
});
