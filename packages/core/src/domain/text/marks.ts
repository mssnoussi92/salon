// The marks around a name (CHORE-NAMES-20): the signs that providers put before and after a name,
// which are no letters and say nothing that Salon doesn't know from a field: `↺ Larkhollow News`
// (catch-up: `ItemSummary.archiveDays`), `Quillsnout ✅✅`, `🔴 Larkhollow Sport`. A clean name goes
// without them, a channel's too; the raw name keeps them. signs.ts says which signs are marks.
//
// Only at an end of the name, or beside a separator (`FR | ↺ Larkhollow`): between two words a sign
// is part of a title (`Lucky ☆ Umbrella`).
import { DASHES, JOINERS, MARK, MAX_LENGTH, PIPES } from './signs.ts';

/** Most names have none: they are read no further. */
const HAS_MARK = new RegExp(MARK);
const SPACES = '[\\s\\u200B\\u200E\\u200F\\u061C]*';
const RUN = new RegExp(`${MARK}[${JOINERS}]*(?:${SPACES}${MARK}[${JOINERS}]*)*`, 'g');
/** What stands before a run, and after it, at an end of the name or beside a separator. */
const BEFORE = new RegExp(`(?:^|[:)\\]}${PIPES}]|[${DASHES}]\\s)${SPACES}$`);
const AFTER = new RegExp(`^${SPACES}(?:$|[([{${PIPES}]|[${DASHES}]+\\s)`);
/** A separator that divides nothing any more: `↺ | Larkhollow`, `Larkhollow - ✅`. */
const LOOSE = new RegExp(`^[:${PIPES}${DASHES}]+\\s+|\\s+[:${PIPES}${DASHES}]+$`, 'g');
const OUTSIDE = new RegExp(`^${SPACES}|${SPACES}$`, 'g');
const NOTHING = new RegExp(`^[\\s:()[\\]{}${PIPES}${DASHES}]*$`);

/**
 * A name without the marks around it; the name itself when it has none, or is nothing else.
 *
 *   withoutMarks('↺ Larkhollow News')     // 'Larkhollow News'
 *   withoutMarks('FR | 🔴 Larkhollow HD') // 'FR | Larkhollow HD'
 *   withoutMarks('Lucky ☆ Umbrella')      // 'Lucky ☆ Umbrella'
 */
export function withoutMarks(name: string): string {
  if (name.length > MAX_LENGTH || !HAS_MARK.test(name)) return name;
  const left = name.replace(RUN, (run: string, at: number) =>
    BEFORE.test(name.slice(0, at)) || AFTER.test(name.slice(at + run.length)) ? ' ' : run,
  );
  if (left === name) return name;
  const bare = left.replace(/\s+/g, ' ').replace(OUTSIDE, '').replace(LOOSE, '');
  return NOTHING.test(bare) ? name : bare;
}
