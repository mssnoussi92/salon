// Two letters for a channel without a logo: apart from its plate (./plate.tsx), so that the TV's painted
// rows take them without the plate's own styles (UI-21).

/**
 * Two letters from a clean title or a channel name (05 §2.11): the first letters of its first two
 * words, or the first two of a single word. Letters and digits only; Latin letters upper-cased.
 */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  const [first, second] = words;
  if (first === undefined) return '';
  const letters =
    second === undefined
      ? Array.from(first).slice(0, 2)
      : [Array.from(first)[0] ?? '', Array.from(second)[0] ?? ''];
  return letters.join('').toUpperCase();
}
