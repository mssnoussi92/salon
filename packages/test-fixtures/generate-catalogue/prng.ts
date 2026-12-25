// Seeded, counter-based randomness (QA-04).
// Every item draws from its own generator, seeded by hash(seed, stream tag, index), so any item
// can be built alone (the mock provider builds one category or one detail on demand) and the
// output never depends on the order of the calls.
// Only integer and basic IEEE operations are used (no Math.pow/exp/log), so the numbers are the
// same on every machine and Node version.

/** One 32-bit value from several, with good bit mixing (murmur3 finaliser per part). */
function hash32(...parts: readonly number[]): number {
  let h = 0x9e3779b9;
  for (const part of parts) {
    let k = part >>> 0;
    k = Math.imul(k ^ (k >>> 16), 0x85ebca6b);
    k = Math.imul(k ^ (k >>> 13), 0xc2b2ae35);
    k ^= k >>> 16;
    h = Math.imul(h ^ k, 0x01000193) >>> 0;
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A small random source; `next()` returns a float in [0, 1). */
export interface Rng {
  next(): number;
  /** Integer in [min, max], both included. */
  int(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** Picks with a bias towards the start of the list (common words first). */
  pickSkewed<T>(items: readonly T[]): T;
}

/** mulberry32: fast, 32-bit state, plenty for fixture data (not for anything secret). */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pickAt = <T>(items: readonly T[], index: number): T => {
    const item = items[index];
    if (item === undefined) throw new RangeError('pick from an empty list');
    return item;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (probability) => next() < probability,
    pick: (items) => pickAt(items, Math.floor(next() * items.length)),
    pickSkewed: (items) => {
      const r = next();
      return pickAt(items, Math.floor(r * r * items.length));
    },
  };
}

/** Stream tags keep the per-item generators of different kinds apart. */
export const STREAM = {
  vocabulary: 1,
  categoryPlan: 2,
  categoryName: 3,
  live: 4,
  film: 5,
  series: 6,
  seriesDetail: 7,
  filmDetail: 8,
  hugeFilm: 9,
  containers: 10,
  tmdb: 11,
} as const;

/** The generator for item `index` of `stream` in the catalogue of `seed`. */
export function rngFor(seed: number, stream: number, index: number): Rng {
  return createRng(hash32(seed, stream, index));
}

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/**
 * A seeded bijection on [0, size): i → (a·i + b) mod size with gcd(a, size) = 1.
 * Used to scatter an exact share (27 % mkv) over the films without counting drift.
 */
export function createPermutation(
  seed: number,
  stream: number,
  size: number,
): (i: number) => number {
  if (size <= 1) return () => 0;
  const rng = rngFor(seed, stream, size);
  let a = rng.int(Math.floor(size / 3), size - 1);
  while (gcd(a, size) !== 1) a = a + 1 >= size ? 1 : a + 1;
  const b = rng.int(0, size - 1);
  // a·i stays below 2^53 for any catalogue size used here (size < 2^26).
  return (i) => (a * i + b) % size;
}

/** True for exactly floor(size × percent / 100) of the positions 0..size-1, evenly spread. */
export function inShare(position: number, percent: number): boolean {
  return Math.floor(((position + 1) * percent) / 100) > Math.floor((position * percent) / 100);
}
