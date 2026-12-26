// Resume points (US-40 AC2, AC4; LIB-02, LIB-03; 05 §4.5, §4.8): what the film page, the series
// page and Home read of the positions PLY-01b saves, over CORE-11b's LibraryService. Framework-free,
// so the rules are tested without a view.
// - A resume point is CORE-09a's "in progress" (more than 60 s, under 95 %, not ended), read with
//   `resumeAt`: "Resume from 42:10" starts there (AC3: the controller loads at `startAtSec`). The
//   record's facts (its duration, the record's or its saved details') word the progress line.
// - The point follows the library: the host read late (a reload opens the page before the library
//   is read), a badge that moved (started, watched, removed) and the Continue watching row, which
//   moves with every position saved. Never per frame: the saver records every 10 s.
// - "Remove from Continue watching" (AC4) takes the item's record out of the library (the row, the
//   badge and the resume point with it) and says so in a toast; a failure says that instead, and the
//   library has put the record back.
import type { OneLibrary } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import { derived, type ReadableStore } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { progressFacts, type ProgressFacts } from '../browse/markers.ts';

/**
 * Where "Resume from 42:10" starts, and what the progress line says ("42 min of 1 h 52 min"): the
 * saved position, and the duration and what is left when the duration is known.
 */
export type ResumePoint = ProgressFacts;

/** The item's resume point on the active host, or null: never started, 60 s or less, watched. */
export function resumePointOf(
  library: Pick<OneLibrary, 'resumeAt' | 'progressOf'>,
  itemKey: ItemKey,
): ResumePoint | null {
  const at = library.resumeAt(itemKey);
  if (at === undefined) return null;
  const record = library.progressOf(itemKey);
  return record === undefined ? { atSec: at } : progressFacts(record);
}

/** Two points say the same: the same position and duration (the view renders nothing new). */
export function samePoint(a: ResumePoint | null, b: ResumePoint | null): boolean {
  if (a === null || b === null) return a === b;
  return a.atSec === b.atSec && a.durationSec === b.durationSec;
}

/**
 * The resume point of the item `key` names now (null with no account), following the library and
 * `inputs` (the active account): see the header. Null for good without a library.
 */
export function resumePoint(
  library: OneLibrary | undefined,
  inputs: readonly ReadableStore<unknown>[],
  key: () => ItemKey | null,
): ReadableStore<ResumePoint | null> {
  const sources: ReadableStore<unknown>[] = [...inputs];
  if (library !== undefined) {
    sources.push(library.state, library.badges, library.continueWatching);
  }
  return derived(
    sources,
    () => {
      const itemKey = key();
      return library === undefined || itemKey === null ? null : resumePointOf(library, itemKey);
    },
    samePoint,
  );
}

/**
 * "Remove from Continue watching" (US-40 AC4) for `keys` (a film, or a series' started episodes):
 * the records go, and one toast says so, or that they couldn't. Resolves with whether they went;
 * false at once with no library or nothing to remove.
 */
export function removeFromContinue(ctx: AppContext, keys: readonly ItemKey[]): Promise<boolean> {
  const { library } = ctx.services;
  if (library === undefined || keys.length === 0) return Promise.resolve(false);
  return sayRemoved(ctx, Promise.all(keys.map((itemKey) => library.removeProgress(itemKey))));
}

/** The toast of a removal, and whether the records went. */
export function sayRemoved(ctx: AppContext, removed: Promise<unknown>): Promise<boolean> {
  const say = (key: 'movie.continue.removed' | 'movie.continue.failed'): void => {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };
  return removed.then(
    () => {
      say('movie.continue.removed');
      return true;
    },
    () => {
      say('movie.continue.failed');
      return false;
    },
  );
}
