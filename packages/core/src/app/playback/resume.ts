// Resume saving (PLY-01b; ADR-0005 §1; 03 §4.6; US-40 AC1, AC5; DESIGN.md §7.2): the observer that
// turns the positions the controller hands over into CORE-11b's `LibraryService.recordProgress`,
// and flushes the paced writes at every moment but the 10 s tick (pause, recovery, Back, hidden,
// an error, a zap, the end), so a reload or a crash can resume where the item was. Live never
// creates a resume point. The record holds the item's snapshot (its clean title, image, ids and
// category tags), never a URL.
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
 * an ItemKey that names no host, or a position that isn't one.
 */
export function progressInputOf(ctx: PlayContext, at: PositionSnapshot): ProgressInput | null {
  const { kind } = ctx.item;
  if (kind !== 'movie' && kind !== 'episode') return null;
  const parts = splitItemKey(ctx.itemKey);
  if (parts === null || !Number.isFinite(at.current) || at.current < 0) return null;
  const extras: Mutable<SnapshotExtras> = {};
  if (ctx.langHint !== undefined) extras.langTags = ctx.langHint;
  if (ctx.seriesId !== undefined) extras.seriesId = ctx.seriesId;
  if (at.duration !== undefined) extras.durationSec = at.duration;
  const input: Mutable<ProgressInput> = {
    itemKey: ctx.itemKey,
    libraryKey: parts.libraryKey,
    kind,
    positionSec: at.current,
    snapshot: itemSnapshotOf(ctx.item, extras),
  };
  if (at.duration !== undefined) input.durationSec = at.duration;
  if (ctx.seriesId !== undefined) input.seriesId = ctx.seriesId;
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
