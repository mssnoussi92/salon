// Resume saving (PLY-01b; ADR-0005 §1; 03 §4.6; US-40 AC1, AC5; DESIGN.md §7.2): the observer that
// turns the positions the controller hands over into CORE-11b's `LibraryService.recordProgress`,
// and flushes the paced writes at every moment but the 10 s tick (pause, recovery, Back, hidden,
// an error, a zap, the end), so a reload or a crash can resume where the item was. Live never
// creates a resume point. The record holds the item's snapshot (its clean title, image, ids and
// category tags), never a URL. A copy from another account (PLY-28, ADR-0020 §3.9) is saved under
// the item the person chose: `origin.itemKey`, with the origin's snapshot, series and tags, so
// Resume and Continue watching on the account in use keep the film. An episode's record says its
// season, its number and its series' year too (CORE-20; core/app/sources/cards/DESIGN.md §8): the
// PlayContext has no field for the place, so it is read once, from the series' details, when the
// episode starts.
import {
  splitItemKey,
  type AccountId,
  type ItemKey,
  type ProgressInput,
} from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import type { LibraryService } from '../library/service-types.ts';
import { itemSnapshotOf, type SnapshotExtras } from '../library/snapshot.ts';
import { episodePlaceIn, type PlacedEpisode, type SeriesReader } from './episode-place.ts';
import type { PlaybackObserver, PositionSnapshot } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export interface ResumeSaverDeps {
  /**
   * The LibraryService, once the root has made it (it follows the session, which the controller
   * comes before); null until then.
   */
  readonly library: () => Pick<LibraryService, 'recordProgress' | 'flush'> | null;
  /** The catalogue of an episode's own account, where its place is read; null while there is none. */
  readonly catalogueOf: (id: AccountId) => SeriesReader | null;
}

/**
 * The library record for a film's or an episode's position; null for live (US-40 AC5), a series,
 * an ItemKey that names no host, or a position that isn't one. A copy's (`ctx.origin`, PLY-28, E2)
 * is the chosen item's: `origin.itemKey` and `origin.item`, `origin.seriesId` and
 * `origin.langHint`, never the copy's series ID or tags. `placed` is the chosen episode's, once it
 * is known; its year is for an item that says none, made from a record older than CORE-20.
 */
export function progressInputOf(
  ctx: PlayContext,
  at: PositionSnapshot,
  placed?: PlacedEpisode,
): ProgressInput | null {
  const chosen = ctx.origin ?? ctx;
  const { item, itemKey, seriesId, langHint } = chosen;
  const { kind } = item;
  if (kind !== 'movie' && kind !== 'episode') return null;
  const parts = splitItemKey(itemKey);
  if (parts === null || !Number.isFinite(at.current) || at.current < 0) return null;
  const extras: Mutable<SnapshotExtras> = {};
  if (langHint !== undefined) extras.langTags = langHint;
  if (seriesId !== undefined) extras.seriesId = seriesId;
  if (at.duration !== undefined) extras.durationSec = at.duration;
  const input: Mutable<ProgressInput> = {
    itemKey,
    libraryKey: parts.libraryKey,
    kind,
    positionSec: at.current,
    snapshot: itemSnapshotOf(
      placed?.year === undefined ? item : { year: placed.year, ...item },
      extras,
    ),
  };
  if (placed !== undefined) {
    input.season = placed.season;
    input.episode = placed.number;
  }
  if (at.duration !== undefined) input.durationSec = at.duration;
  if (seriesId !== undefined) input.seriesId = seriesId;
  return input;
}

export function createResumeSaver(deps: ResumeSaverDeps): PlaybackObserver {
  /** The episode chosen last, and its place once it is read. */
  let episode: { readonly itemKey: ItemKey; placed?: PlacedEpisode } | null = null;
  return {
    // Asked once: a copy that takes its place is the same episode. In the background lane, as the
    // player's next episode reads the same details. A read that fails is the repository's to log.
    started(_info, _route, _marks, ctx) {
      const chosen = ctx.origin ?? ctx;
      const { item, itemKey } = chosen;
      if (item.kind !== 'episode') return;
      if (episode?.itemKey === itemKey && episode.placed !== undefined) return;
      const mine: typeof episode = { itemKey };
      episode = mine;
      const catalogue = deps.catalogueOf(chosen.accountId);
      if (catalogue === null) return;
      episodePlaceIn(catalogue, chosen, { priority: 'background' }).then(
        (placed) => {
          if (placed !== null) mine.placed = placed;
        },
        () => undefined,
      );
    },
    position(ctx, at, moment) {
      const known = episode?.itemKey === (ctx.origin ?? ctx).itemKey ? episode.placed : undefined;
      const input = progressInputOf(ctx, at, known);
      const library = deps.library();
      if (input === null || library === null) return;
      library.recordProgress(input, moment === 'ended' ? { ended: true } : {});
      if (moment !== 'tick') void library.flush();
    },
  };
}
