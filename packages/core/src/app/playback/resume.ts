// Resume saving (PLY-01b; ADR-0005 §1; 03 §4.6; US-40 AC1, AC5; DESIGN.md §7.2): the observer that
// turns the positions the controller hands over into CORE-11b's `LibraryService.recordProgress`,
// and flushes the paced writes at every moment but the 10 s tick (pause, recovery, Back, hidden,
// an error, a zap, the end), so a reload or a crash can resume where the item was. Live never
// creates a resume point. The record holds the item's snapshot (its clean title, image, ids and
// category tags), never a URL. A copy from another account (PLY-28, ADR-0020 §3.9) is saved under
// the item the person chose: `origin.itemKey`, with the origin's snapshot, series and tags, so
// Resume and Continue watching on the account in use keep the film.
import { splitItemKey, type ProgressInput } from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import type { LibraryService } from '../library/service-types.ts';
import { itemSnapshotOf, type SnapshotExtras } from '../library/snapshot.ts';
import type { PlaybackObserver, PositionSnapshot } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export interface ResumeSaverDeps {
  /**
   * The LibraryService, once the root has made it (it follows the session, which the controller
   * comes before); null until then.
   */
  readonly library: () => Pick<LibraryService, 'recordProgress' | 'flush'> | null;
}

/**
 * The library record for a film's or an episode's position; null for live (US-40 AC5), a series,
 * an ItemKey that names no host, or a position that isn't one. A copy's (`ctx.origin`, PLY-28, E2)
 * is the chosen item's: `origin.itemKey` and `origin.item`, `origin.seriesId` and
 * `origin.langHint`, never the copy's series ID or tags.
 */
export function progressInputOf(ctx: PlayContext, at: PositionSnapshot): ProgressInput | null {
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
    snapshot: itemSnapshotOf(item, extras),
  };
  if (at.duration !== undefined) input.durationSec = at.duration;
  if (seriesId !== undefined) input.seriesId = seriesId;
  return input;
}

export function createResumeSaver(deps: ResumeSaverDeps): PlaybackObserver {
  return {
    position(ctx, at, moment) {
      const input = progressInputOf(ctx, at);
      const library = deps.library();
      if (input === null || library === null) return;
      library.recordProgress(input, moment === 'ended' ? { ended: true } : {});
      if (moment !== 'tick') void library.flush();
    },
  };
}
