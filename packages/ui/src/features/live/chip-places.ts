// Where the category chips stand (UI-17; 05 §2.16, §4.6): one line of them in the table's slot, over a
// thousand with a household's accounts together. Pure: a chip's width comes from its words' measured
// width, so each one's place and the line's whole length are known before anything is drawn. A fling then
// runs over all of it, and only the chips on the screen are there.

/** The room beside a chip's words, on both sides together, in px. */
const PAD = 40;
/** A chip is never narrower than a finger's target, nor wider than what shows two of them. */
const LEAST = 48;
const MOST = 240;
/** The air between two chips. */
const GAP = 4;
/** The line's own room at its start, the page's margin. */
export const LEAD = 12;

export interface ChipPlaces {
  /** Each chip's start, then the end of the last one: one more than there are chips. */
  readonly starts: Float64Array;
  readonly widths: Float64Array;
  /** The whole line's length. */
  readonly length: number;
}

/** `measure`: the width of a name in the chips' boldest letters, so that opening one moves nothing. */
export function chipPlaces(
  names: readonly string[],
  measure: (text: string) => number,
  icon: (index: number) => number = () => 0,
): ChipPlaces {
  const starts = new Float64Array(names.length + 1);
  const widths = new Float64Array(names.length);
  let at = LEAD;
  names.forEach((name, i) => {
    const width = Math.min(MOST, Math.max(LEAST, Math.ceil(measure(name)) + PAD + icon(i)));
    starts[i] = at;
    widths[i] = width;
    at += width + GAP;
  });
  starts[names.length] = at;
  return { starts, widths, length: names.length === 0 ? 0 : at - GAP + LEAD };
}

/** The first chip that ends after `at`: where the drawn ones begin. */
function firstAfter({ starts, widths }: ChipPlaces, at: number): number {
  let low = 0;
  let high = widths.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle] ?? 0) + (widths[middle] ?? 0) > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The chips to draw for a view from `from`, `size` long, with as much again on both sides. */
export function chipsIn(
  places: ChipPlaces,
  from: number,
  size: number,
): { readonly start: number; readonly end: number } {
  const start = firstAfter(places, from - size);
  const count = places.widths.length;
  let end = start;
  while (end < count && (places.starts[end] ?? 0) < from + 2 * size) end += 1;
  return { start, end };
}

/** Where the view goes for the open chip: in its middle, inside the line. */
export function viewOn(places: ChipPlaces, index: number, size: number): number {
  const start = places.starts[index] ?? 0;
  const width = places.widths[index] ?? 0;
  const last = Math.max(0, places.length - size);
  return Math.min(last, Math.max(0, Math.round(start + width / 2 - size / 2)));
}

/** A line of chips: where they stand, and which they are. */
export interface ChipLine {
  readonly places: ChipPlaces;
  readonly ids: readonly string[];
}

/**
 * How far the view goes with the line when chips came or left, so that those on the screen stay where they
 * are: by the first one on it that is still there. 0: none is.
 */
export function shiftOf(before: ChipLine, now: ChipLine, from: number): number {
  const at = new Map(now.ids.map((id, i) => [id, i]));
  for (let i = firstAfter(before.places, from); i < before.ids.length; i += 1) {
    const to = at.get(before.ids[i] ?? '');
    if (to !== undefined) return (now.places.starts[to] ?? 0) - (before.places.starts[i] ?? 0);
  }
  return 0;
}
