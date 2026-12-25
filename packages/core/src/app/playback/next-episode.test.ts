// The next episode just in time (US-36, SER-10; DESIGN.md §16). First on a catalogue the test
// answers by hand: which episode, which context, which read. Then end to end on the real
// CatalogueRepository (CORE-07b) over the data fakes and the real PlaybackController over the
// harness's fakes: AC1, no stream URL for the next episode before it starts; AC2, details older
// than 6 h fetched again first; and the lease letting the episode playing go before the next one's
// request (AGENTS.md rule 4). Placeholders only (AGENTS.md rule 2).
import { afterEach, describe, expect, it } from 'vitest';
import { openCatalogueCache } from '../../data/catalogue-cache.ts';
import { createCatalogueRepository } from '../../data/catalogue-repository.ts';
import {
  ACCOUNT as DATA_ACCOUNT,
  FakeSource,
  RecordingLogger,
  flush as settleData,
  testClock,
} from '../../data/catalogue.test-support.ts';
import { createTagRules, type Cached, type LoadOpts } from '../../data/index.ts';
import { createMemoryStorage } from '../../data/memory-storage.test-support.ts';
import {
  createCategoryTagger,
  fail,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type SeriesDetail,
} from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import { NEXT_EPISODE_MAX_AGE_MS, createNextEpisodes, type NextEpisodeDeps } from './index.ts';
import { flush } from './testing/fake-clock.ts';
import { ACCOUNT, episode as episodeItem, keyOf } from './testing/fixtures.ts';
import { createSpecs } from './testing/spec.ts';

const specs = createSpecs();
afterEach(specs.verify);

const HOUR = 3_600_000;
const SERIES_ID = '50';

const ep = (season: number, number: number, container = 'mkv'): Episode => ({
  id: `5${String(season)}${String(number)}`,
  seriesId: SERIES_ID,
  season,
  number,
  container,
});

/** S01E01–S01E03, S02E01, and a special (S00E01), which comes last. */
const EPISODES: readonly Episode[] = [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1), ep(0, 1)];
const detailOf = (episodes: readonly Episode[] = EPISODES): SeriesDetail => ({
  id: SERIES_ID,
  seasons: [{ number: 0 }, { number: 1 }, { number: 2 }],
  episodes,
  fetchedAt: 1,
});

/** What the player hands over for an episode of the series: its ID, container and series. */
function playing(episode: Episode, extra: Partial<PlayContext> = {}): PlayContext {
  const item = episodeItem(episode.id, episode.container);
  return { accountId: ACCOUNT, item, itemKey: keyOf(item), seriesId: SERIES_ID, ...extra };
}

/** The interface's words for the next episode, as the player gives them. */
const itemOf: NextEpisodeDeps['itemOf'] = (episode, _detail, current) => ({
  kind: 'episode',
  id: episode.id,
  name: `Episode ${String(episode.number)}`,
  title: `Example Series · S${String(episode.season)}E${String(episode.number)}`,
  categoryIds: current.item.categoryIds,
  container: episode.container,
});

interface Read {
  readonly id: string;
  readonly o: (LoadOpts & { readonly maxAgeMs?: number }) | undefined;
}

/** A catalogue whose `seriesDetail` answers with `answer()` and records each read. */
function catalogueOf(answer: () => Promise<SeriesDetail>) {
  const reads: Read[] = [];
  const catalogue: NextEpisodeDeps['catalogue'] = {
    async seriesDetail(id, o) {
      reads.push({ id, o });
      const data = await answer();
      return { data, fetchedAt: 1, stale: false, origin: 'cache' } satisfies Cached<SeriesDetail>;
    },
  };
  return { catalogue, reads };
}

const label = (next: { readonly episode: Episode } | null): string | null =>
  next === null ? null : `S${String(next.episode.season)}E${String(next.episode.number)}`;

describe('peek: the next episode from the details already loaded (US-36 AC1)', () => {
  it('reads the saved details in the background lane, never asking for a refresh', async () => {
    const { catalogue, reads } = catalogueOf(() => Promise.resolve(detailOf()));
    const next = await createNextEpisodes({ catalogue, itemOf }).peek(playing(ep(1, 2)));
    expect(label(next)).toBe('S1E3');
    expect(reads).toEqual([{ id: SERIES_ID, o: { priority: 'background' } }]);
  });

  it('builds the context the next episode plays with', async () => {
    const { catalogue } = catalogueOf(() => Promise.resolve(detailOf()));
    const hint = ['ar'] as const;
    const current = playing(ep(1, 2), { langHint: hint, startAtSec: 900 });
    const next = await createNextEpisodes({ catalogue, itemOf }).peek(current);
    const item: ItemSummary = {
      kind: 'episode',
      id: '513',
      name: 'Episode 3',
      title: 'Example Series · S1E3',
      categoryIds: [],
      container: 'mkv',
    };
    // Same account, same library, same series and hint; the current start position isn't carried.
    expect(next?.ctx).toEqual({
      accountId: ACCOUNT,
      item,
      itemKey: keyOf(item),
      seriesId: SERIES_ID,
      langHint: hint,
    });
  });

  it('goes on where the next episode was left (US-40), never at 0', async () => {
    const { catalogue } = catalogueOf(() => Promise.resolve(detailOf()));
    const at = new Map<ItemKey, number>([[keyOf(episodeItem('513')), 754]]);
    const resumeAt = (key: ItemKey) => at.get(key);
    const finder = createNextEpisodes({ catalogue, itemOf, resumeAt });
    expect((await finder.peek(playing(ep(1, 2))))?.ctx.startAtSec).toBe(754);
    at.set(keyOf(episodeItem('513')), 0);
    expect((await finder.peek(playing(ep(1, 2))))?.ctx).not.toHaveProperty('startAtSec');
  });

  it('crosses seasons, puts the specials last, and has nothing after the last one', async () => {
    const { catalogue } = catalogueOf(() => Promise.resolve(detailOf()));
    const finder = createNextEpisodes({ catalogue, itemOf });
    expect(label(await finder.peek(playing(ep(1, 3))))).toBe('S2E1');
    expect(label(await finder.peek(playing(ep(2, 1))))).toBe('S0E1');
    expect(await finder.peek(playing(ep(0, 1)))).toBeNull();
  });

  it('reads nothing for a film, an episode without its series, or a malformed key', async () => {
    const { catalogue, reads } = catalogueOf(() => Promise.resolve(detailOf()));
    const finder = createNextEpisodes({ catalogue, itemOf });
    const film: ItemSummary = { kind: 'movie', id: '9', name: 'F', title: 'F', categoryIds: [] };
    const item = episodeItem('511');
    const loose: PlayContext = { accountId: ACCOUNT, item, itemKey: keyOf(item) };
    const badKey = { ...playing(ep(1, 1)), itemKey: 'not-a-key' as ItemKey };
    expect(await finder.peek({ accountId: ACCOUNT, item: film, itemKey: keyOf(film) })).toBeNull();
    expect(await finder.peek(loose)).toBeNull();
    expect(await finder.peek({ ...loose, seriesId: '' })).toBeNull();
    expect(await finder.peek(badKey)).toBeNull();
    expect(reads).toEqual([]);
  });

  it('is null when the details fail, don’t list the episode, or the caller left', async () => {
    let answer = (): Promise<SeriesDetail> => Promise.reject(fail('PROVIDER_DOWN', 'load-detail'));
    const { catalogue, reads } = catalogueOf(() => answer());
    const finder = createNextEpisodes({ catalogue, itemOf });
    expect(await finder.peek(playing(ep(1, 1)))).toBeNull();
    answer = () => Promise.resolve(detailOf([ep(1, 2), ep(1, 3)]));
    expect(await finder.peek(playing(ep(1, 1)))).toBeNull();
    const left = new AbortController();
    left.abort();
    expect(await finder.peek(playing(ep(1, 2)), left.signal)).toBeNull();
    expect(reads).toHaveLength(2);
    // Aborted while the details load: nothing comes back.
    const leaving = new AbortController();
    const pending = finder.peek(playing(ep(1, 2)), leaving.signal);
    leaving.abort();
    expect(await pending).toBeNull();
    expect(reads[2]?.o?.signal).toBe(leaving.signal);
  });
});

describe('resolve: right before the next episode starts (US-36 AC2)', () => {
  it('asks for the details no older than 6 h, in the user lane', async () => {
    const { catalogue, reads } = catalogueOf(() => Promise.resolve(detailOf()));
    expect(NEXT_EPISODE_MAX_AGE_MS).toBe(6 * HOUR);
    const next = await createNextEpisodes({ catalogue, itemOf }).resolve(playing(ep(1, 3)));
    expect(label(next)).toBe('S2E1');
    expect(reads).toEqual([{ id: SERIES_ID, o: { priority: 'user', maxAgeMs: 6 * HOUR } }]);
  });

  it('plays the next episode as the fresh copy has it', async () => {
    let copy = detailOf();
    const { catalogue } = catalogueOf(() => Promise.resolve(copy));
    const finder = createNextEpisodes({ catalogue, itemOf });
    expect((await finder.peek(playing(ep(1, 1))))?.ctx.item.container).toBe('mkv');
    // The provider moved S01E02 to mp4, and added an episode between the two.
    const moved = { ...ep(1, 2, 'mp4'), id: '599', number: 2 };
    copy = detailOf([ep(1, 1), moved, ep(1, 3)]);
    const next = await finder.resolve(playing(ep(1, 1)));
    expect(next?.episode).toEqual(moved);
    expect(next?.ctx.item).toMatchObject({ id: '599', container: 'mp4' });
  });

  it('finds what came after an episode the refresh no longer lists', async () => {
    let copy = detailOf();
    const { catalogue } = catalogueOf(() => Promise.resolve(copy));
    const finder = createNextEpisodes({ catalogue, itemOf });
    await finder.peek(playing(ep(1, 2)));
    copy = detailOf([ep(1, 1), ep(1, 3), ep(2, 1)]);
    expect(label(await finder.resolve(playing(ep(1, 2))))).toBe('S1E3');
    // Another episode, never placed by a read: nothing to go on.
    expect(await finder.resolve(playing({ ...ep(1, 4), id: '514' }))).toBeNull();
  });
});

describe('end to end: the repository, the controller and its lease', () => {
  async function setup() {
    const clock = testClock();
    const log = new RecordingLogger();
    const db = await openCatalogueCache({ storage: createMemoryStorage(), log });
    const source = new FakeSource();
    source.series.set(SERIES_ID, detailOf());
    const repo = createCatalogueRepository({
      accountId: DATA_ACCOUNT,
      source,
      db,
      clock,
      log,
      tagRules: createTagRules({ tagger: createCategoryTagger(), clock, log }),
    });
    const spec = specs.open();
    const finder = createNextEpisodes({ catalogue: repo, itemOf });
    return { clock, source, repo, spec, finder };
  }

  type Setup = Awaited<ReturnType<typeof setup>>;

  async function watch({ spec }: Setup, ctx: PlayContext): Promise<void> {
    const done = spec.pc.play(ctx);
    await flush();
    spec.h.html5.engine.firstFrame();
    await done;
  }

  const streams = ({ spec }: Setup): string[] =>
    spec.h.meter.events.map((event) => `${event.type} ${event.target}`);
  const resolved = ({ spec }: Setup): string[] =>
    spec.h.provider.calls.map((call) => `${call.target.kind} ${call.target.id}`);

  it('no URL for the next episode until it starts; then the old stream goes first (AC1)', async () => {
    const setUp = await setup();
    const { spec, finder, source } = setUp;
    // The series page loaded the details; S01E02 plays.
    await setUp.repo.seriesDetail(SERIES_ID);
    await settleData();
    await watch(setUp, playing(ep(1, 2)));
    const next = await finder.peek(playing(ep(1, 2)));
    await settleData();
    expect(label(next)).toBe('S1E3');
    expect(source.count('getSeriesDetail')).toBe(1);
    expect(resolved(setUp)).toEqual(['episode 512']);

    // Next episode: worked out again (fresh enough: no request), then played through the lease.
    const now = await finder.resolve(playing(ep(1, 2)));
    expect(source.count('getSeriesDetail')).toBe(1);
    if (now === null) throw new Error('no next episode');
    const started = spec.pc.play(now.ctx);
    await flush();
    spec.h.html5.engine.firstFrame();
    await started;
    expect(resolved(setUp)).toEqual(['episode 512', 'episode 513']);
    expect(streams(setUp)).toEqual(['request 512.mkv', 'detached 512.mkv', 'request 513.mkv']);
    expect(spec.h.meter.maxOpen).toBe(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: now.ctx.itemKey } });
  });

  it('after the episode ended, details older than 6 h are fetched before the next starts (AC2)', async () => {
    const setUp = await setup();
    const { spec, finder, source, clock } = setUp;
    await setUp.repo.seriesDetail(SERIES_ID);
    await settleData();
    await watch(setUp, playing(ep(1, 3)));
    spec.h.html5.engine.emit('ended', undefined);
    await flush();
    expect(spec.pc.state.get().s).toBe('idle');

    // Exactly 6 h: still the saved copy. A moment later: fetched again, and the fresh copy plays.
    clock.advance(6 * HOUR);
    expect(label(await finder.resolve(playing(ep(1, 3))))).toBe('S2E1');
    expect(source.count('getSeriesDetail')).toBe(1);
    clock.advance(1);
    source.series.set(SERIES_ID, detailOf([ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1, 'mp4')]));
    const next = await finder.resolve(playing(ep(1, 3)));
    expect(source.count('getSeriesDetail')).toBe(2);
    expect(source.calls[source.calls.length - 1]?.opts?.priority).toBe('user');
    if (next === null) throw new Error('no next episode');
    await watch(setUp, next.ctx);
    expect(streams(setUp)).toEqual(['request 513.mkv', 'detached 513.mkv', 'request 521.mp4']);
  });

  it('with the provider unreachable, the saved copy still gives the next episode', async () => {
    const setUp = await setup();
    const { finder, source, clock } = setUp;
    await setUp.repo.seriesDetail(SERIES_ID);
    await settleData();
    clock.advance(7 * HOUR);
    source.failures.set('getSeriesDetail', fail('PROVIDER_UNREACHABLE', 'load-detail'));
    expect(label(await finder.resolve(playing(ep(1, 1))))).toBe('S1E2');
    expect(source.count('getSeriesDetail')).toBe(2);
  });
});
