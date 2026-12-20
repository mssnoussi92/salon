// The next episode, just in time (US-36, SER-10; 03 §4.3's refresh list; DESIGN.md §16). While an
// episode plays, the one after it is worked out from the series details already loaded (AC1):
// `peek` reads them as they are, with no refresh of its own. When it starts (Next episode in the
// player; US-35's autoplay card later), `resolve` reads them again, fetched first when they are
// older than 6 h (AC2: the repository's `maxAgeMs`, its saved copy if that fetch fails), and works
// the next one out from that copy, so a renumbered season or a changed container is played as the
// provider has it now. The rule is CORE-09a's `episodeAfter`: the next number, then the next
// season (US-34 AC3); nothing comes after the last one. Neither call resolves a stream URL: the
// caller plays the answer through the PlaybackController, whose lease lets the episode playing go
// before the next one's stream is asked for (AGENTS.md rule 4), so the next episode's URL is first
// asked for when it starts (AC1). No log line: a read that fails is the repository's to log.
// A copy from another account (PLY-28, ADR-0020 §3.9) goes on from the episode the person chose:
// its series (`origin.seriesId`) in the origin's account, which the next episode plays from, with
// the origin's tags and no origin of its own.
import {
  episodeAfter,
  itemKeyOf,
  splitItemKey,
  type AccountId,
  type Episode,
  type EpisodePlace,
  type ItemKey,
  type ItemSummary,
  type SeriesDetail,
} from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import type { CatalogueService } from '../catalogue.ts';

/** Series details older than this are fetched again right before the next episode (US-36 AC2). */
export const NEXT_EPISODE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** The episode after the one playing, and the context it plays with. */
export interface NextUp {
  readonly episode: Episode;
  readonly ctx: PlayContext;
}

export interface NextEpisodeDeps {
  readonly catalogue: Pick<CatalogueService, 'seriesDetail'>;
  /**
   * The next episode as the player shows it (`PlayContext.item`, kind `episode`): the interface's
   * words for its title line. `current` is the episode playing; `detail` the series' details.
   */
  readonly itemOf: (episode: Episode, detail: SeriesDetail, current: PlayContext) => ItemSummary;
  /** Where an episode started before goes on from (`LibraryService.resumeAt`, US-40). */
  readonly resumeAt?: (itemKey: ItemKey) => number | undefined;
  /**
   * The account `catalogue` reads (the account in use, for the CatalogueService), when known: an
   * episode chosen in another account (a copy's origin, or a play from another account's page)
   * then has no next episode here rather than one read from the wrong catalogue (PLY-28, E3).
   * Absent: no such check, as before.
   */
  readonly catalogueAccount?: () => AccountId | null;
  /** Tests only; default `NEXT_EPISODE_MAX_AGE_MS`. */
  readonly maxAgeMs?: number;
}

export interface NextEpisodes {
  /**
   * The episode after `current` from the series details as they are saved (AC1): read from the
   * cache, or fetched once in the background lane when this device has none. Null when `current`
   * is no episode of a series, it is the last one, its details don't hold it, they can't be read,
   * or `signal` aborted. Never rejects.
   */
  peek(current: PlayContext, signal?: AbortSignal): Promise<NextUp | null>;
  /**
   * The episode after `current` right before it starts: the details fetched first when they are
   * older than 6 h (AC2), in the `user` lane, then the rule on that copy. The caller then plays
   * `ctx` (`PlaybackController.play`). Null as for `peek`. Never rejects.
   */
  resolve(current: PlayContext, signal?: AbortSignal): Promise<NextUp | null>;
}

/**
 * The episode the person chose, as a context of its own account with no origin: the context
 * itself, or a copy's origin (PLY-28, E3). The next episode is worked out from it and plays from
 * its account, with its tags.
 */
function chosenEpisode(current: PlayContext): PlayContext {
  const origin = current.origin;
  if (origin === undefined) return current;
  return {
    accountId: origin.accountId,
    item: origin.item,
    itemKey: origin.itemKey,
    ...(origin.seriesId === undefined ? {} : { seriesId: origin.seriesId }),
    ...(origin.langHint === undefined ? {} : { langHint: origin.langHint }),
  };
}

/** An episode of a series: its series' ID and the library its keys belong to. */
function seriesOf(current: PlayContext) {
  const parts = splitItemKey(current.itemKey);
  const seriesId = current.seriesId;
  if (current.item.kind !== 'episode' || seriesId === undefined || seriesId === '') return null;
  if (parts === null) return null;
  return { seriesId, libraryKey: parts.libraryKey };
}

const aborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

export function createNextEpisodes(deps: NextEpisodeDeps): NextEpisodes {
  const { catalogue, itemOf, resumeAt, catalogueAccount } = deps;
  const maxAgeMs = deps.maxAgeMs ?? NEXT_EPISODE_MAX_AGE_MS;
  // Where the episode playing sits, as the last details read placed it: a refresh that no longer
  // lists it (the provider took it down) still finds what came after it.
  let known: { readonly itemKey: ItemKey; readonly place: EpisodePlace } | null = null;

  /** The rule on one copy of the details; null when nothing comes after `current`. */
  function nextIn(detail: SeriesDetail, current: PlayContext): NextUp | null {
    const series = seriesOf(current);
    if (series === null) return null;
    const own = detail.episodes.find((episode) => episode.id === current.item.id);
    if (own !== undefined) known = { itemKey: current.itemKey, place: own };
    const place = own ?? (known?.itemKey === current.itemKey ? known.place : undefined);
    if (place === undefined) return null;
    const episode = episodeAfter(detail, place);
    if (episode === undefined) return null;
    const itemKey = itemKeyOf(series.libraryKey, 'episode', episode.id);
    const startAtSec = resumeAt?.(itemKey);
    const ctx: PlayContext = {
      accountId: current.accountId,
      item: itemOf(episode, detail, current),
      itemKey,
      seriesId: series.seriesId,
      ...(current.langHint === undefined ? {} : { langHint: current.langHint }),
      ...(startAtSec !== undefined && startAtSec > 0 ? { startAtSec } : {}),
    };
    return { episode, ctx };
  }

  async function read(
    playing: PlayContext,
    opts: { readonly priority: 'background' | 'user'; readonly maxAgeMs?: number },
    signal: AbortSignal | undefined,
  ): Promise<NextUp | null> {
    const current = chosenEpisode(playing);
    const series = seriesOf(current);
    if (series === null || aborted(signal)) return null;
    if (catalogueAccount !== undefined && catalogueAccount() !== current.accountId) return null;
    try {
      const cached = await catalogue.seriesDetail(series.seriesId, {
        ...opts,
        ...(signal === undefined ? {} : { signal }),
      });
      // The caller may have left while the details loaded.
      return aborted(signal) ? null : nextIn(cached.data, current);
    } catch {
      return null;
    }
  }

  return {
    peek: (current, signal) => read(current, { priority: 'background' }, signal),
    resolve: (current, signal) => read(current, { priority: 'user', maxAgeMs }, signal),
  };
}
