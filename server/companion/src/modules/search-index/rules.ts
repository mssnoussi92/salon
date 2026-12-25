// What a request for a build gets, and what an index's state is (CMP-03a; ADR-0011 §1; US-37 AC3,
// AC4), as pure rules over what is known: the build that runs, the finished file, and a build that
// ended badly a moment ago. builds.ts keeps those facts; rules.test.ts is the table.
import type { ErrorCode, IndexId } from '@salon/core/domain';
import { RULES } from './rows.ts';
import type { BuildStep, IndexAnswer, IndexFile, TitleCounts } from './types.ts';

/** US-37 AC4: "It's refreshed at most once every 6 hours per account." */
export const REUSE_MS = 6 * 60 * 60_000;

/**
 * A build that failed or was stopped isn't started again this soon, whoever asks: a provider that
 * refuses isn't asked in a loop, and a build stopped for a film doesn't come back at once for the
 * phone beside it.
 */
export const REST_MS = 5 * 60_000;

export interface IndexFacts {
  /** The one build that runs, whichever index it is for. */
  readonly running?: { readonly indexId: IndexId; readonly step: BuildStep } | undefined;
  /** This index's finished file. */
  readonly file?: IndexFile | undefined;
  /** This index's last build, when it gave no file. Without an error, it was stopped. */
  readonly lastEnd?: { readonly at: number; readonly error?: ErrorCode } | undefined;
}

/** For so long a provider may not empty a kind that had titles; after it, it is believed (DESIGN.md §9). */
const TRUST_MS = 7 * 24 * 60 * 60_000;

/** Both ways: a clock set back must not keep an old index for good. */
const isWithin = (span: number, at: number, now: number): boolean => Math.abs(now - at) < span;

/**
 * Not worth a build. A file made by other rules is: older ones after a release, newer ones after a
 * return to the release before. Its first line comes from the disk, so anything may stand there.
 */
const isFresh = ({ builtAt, rules }: IndexFile, now: number): boolean =>
  isWithin(REUSE_MS, builtAt, now) &&
  rules?.titles === RULES.titles &&
  rules.languages === RULES.languages &&
  rules.genres === RULES.genres &&
  rules.themes === RULES.themes;

/** The answer for an index; undefined when nothing is known of it (404). */
export function answerOf(
  indexId: IndexId,
  { running, file, lastEnd }: IndexFacts,
  now: number,
): IndexAnswer | undefined {
  const last = file === undefined ? {} : { builtAt: file.builtAt, counts: file.counts };
  if (running?.indexId === indexId) {
    return { indexId, state: 'building', step: running.step, ...last };
  }
  if (lastEnd !== undefined && isWithin(REST_MS, lastEnd.at, now)) {
    const { error } = lastEnd;
    return { indexId, state: 'failed', ...(error === undefined ? {} : { error }), ...last };
  }
  return file === undefined ? undefined : { indexId, state: 'ready', ...last };
}

/** What `POST /builds` does: start one, give the answer above, or refuse with 503. */
export function onAsked(
  indexId: IndexId,
  facts: IndexFacts,
  now: number,
): 'start' | 'answer' | 'refuse' {
  const { running, file, lastEnd } = facts;
  if (running?.indexId === indexId) return 'answer';
  if (file !== undefined && isFresh(file, now)) return 'answer';
  if (lastEnd !== undefined && isWithin(REST_MS, lastEnd.at, now)) return 'answer';
  return running === undefined ? 'start' : 'refuse';
}

/** What a build is given of the last good file, to compare with (`BuildInput.last`). */
export const lastCountsOf = (
  file: IndexFile | undefined,
  now: number,
): { readonly last?: TitleCounts } =>
  file !== undefined && isWithin(TRUST_MS, file.builtAt, now) ? { last: file.counts } : {};
