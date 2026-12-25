// What a channel's raw name says (CHORE-NAMES-20): whether it is a heading, and its clean name.
//
// Providers sell headings as channels: `##### SPORT #####`, `★☆★ LARKHOLLOW ★☆★`, `=== FR ===`, a line
// of the list that says what the next ones are. Salon is sure of one only when the same ornament, two
// signs or more, stands at both ends of the whole name, or when the name is nothing but ornaments. It
// stays in the list, and OK still tries to play it, because some do play; CH+ and CH− pass over it.
//
// Not sure, so a channel: one sign at each end (`- NEWS -`), an ornament on one side, two different
// ones, one that comes again between the two (`**FR** Larkhollow **HD**`), pipes (they are brackets:
// `||FR|| Larkhollow ||HD||`), and `+`, `.` and `!`, which names end on.
import { DASHES, JOINERS, MARK, MAX_LENGTH, withoutMarks } from './marks.ts';

const ORNAMENT = `(?:${MARK}|[#=*~_:<>\\u00AB\\u00BB\\u2039\\u203A\\u00B7${DASHES}])`;
const STARTS_WITH_ONE = new RegExp(`^\\s*${ORNAMENT}`);
const IS_ONE = new RegExp(`^${ORNAMENT}$`);
const JOINER = new RegExp(`[${JOINERS}]`, 'g');
/** Signs that turn round at the other end, each beside its other: `◄◄ NEWS ►►`. */
const TURNED = '<>«»‹›◀▶◄►◁▷←→⏪⏩';

/** The ornaments that a text starts with, and where they end. */
interface Run {
  readonly signs: readonly string[];
  readonly end: number;
}

function runOf(text: readonly string[]): Run {
  const word = text.findIndex((sign) => sign !== ' ' && !IS_ONE.test(sign));
  const end = word < 0 ? text.length : word;
  return { signs: text.slice(0, end).filter((sign) => sign !== ' '), end };
}

/** The same ornament at both ends, two signs or more. `back` is read from the end of the name. */
function isFrame({ signs: front }: Run, { signs: back }: Run): boolean {
  if (front.length < 2 || back.length < 2) return false;
  // From the outside in, so one sign more or an emoji beside the word changes nothing:
  // `##### ⚽ SPORT ####`.
  const isTurned = (sign: string | undefined, other = ''): boolean => {
    const at = TURNED.indexOf(other);
    return sign === (at < 0 ? other : TURNED.charAt(at % 2 === 0 ? at + 1 : at - 1));
  };
  if (isTurned(front[0], back[0]) && isTurned(front[1], back[1])) return true;
  // Or in the same order: `★☆ NEWS ★☆`, `>>> NEWS >>>`.
  return front.join('') === back.slice().reverse().join('');
}

/**
 * What a heading says, '' for a line of ornaments alone; undefined when a name isn't surely one.
 *
 *   headingOf('##### SPORT #####') // 'SPORT'
 *   headingOf('------------')      // ''
 *   headingOf('Larkhollow ★★')     // undefined
 */
function headingOf(name: string): string | undefined {
  // Most names start with a letter: they are read no further.
  if (name.length > MAX_LENGTH || !STARTS_WITH_ONE.test(name)) return undefined;
  // One entry a sign, an emoji too.
  const text = Array.from(name.replace(JOINER, '').replace(/\s+/g, ' ').trim());
  const front = runOf(text);
  if (front.end === text.length) return front.signs.length < 4 ? undefined : '';
  const back = runOf(text.slice().reverse());
  if (!isFrame(front, back)) return undefined;
  const between = text.slice(front.end, text.length - back.end).join('');
  return between.includes(front.signs.slice(0, 2).join('')) ? undefined : between;
}

/** Whether a channel's raw name is surely a heading: no channel for CH+, nor for a count of them. */
export const isHeading = (name: string): boolean => headingOf(name) !== undefined;

/**
 * The clean name of a channel: without the marks around it, and what a heading says. Its codes and
 * its quality stay, because they tell two copies of one channel apart.
 *
 *   channelTitleOf('↺ Larkhollow News HD') // 'Larkhollow News HD'
 *   channelTitleOf('★☆★ LARKHOLLOW ★☆★')   // 'LARKHOLLOW'
 *   channelTitleOf('############')         // the same: there is nothing else to show
 */
export const channelTitleOf = (name: string): string =>
  headingOf(name) || withoutMarks(name, false);
