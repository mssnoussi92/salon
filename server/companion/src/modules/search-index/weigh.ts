// Weighs an answer while it arrives (CHORE-CMP-16; DESIGN.md §6): how much memory its text takes, and
// what `JSON.parse` makes of it. That is one call into the engine, which doesn't stop at the worker's
// heap limit: 15 MB of `[[],[],…` need 400 MB, and end the whole companion. So outbound.ts refuses an
// answer that needs more than there is, before any of it is parsed. The engine makes two other things
// in one piece, when the file is written: the matcher's tables, weighed by `bytesToPack`, and the
// header, whose categories index-file.ts counts.
//
// One pass over the bytes, and no text is made. The weights are what Node 26 takes, rounded up; the
// tests have it parse the hostile shapes and compare, so a Node that takes more fails them.
//
// A list of titles is light because its objects have the same keys, which the engine keeps once: an
// object pays for its keys when they are new, and not again. They are known by a hash.

import { fail, type AppFailure, type OperationId } from '@salon/core/domain';
import type { SearchRow } from '@salon/core/search';

/** The one answer to all of it. The log's line has the two words that tell it from 100 MB of text. */
export const tooHeavy = (op: OperationId, approxBytes?: number): AppFailure =>
  fail('CATEGORY_TOO_LARGE', op, {
    details: 'too-heavy',
    ...(approxBytes === undefined ? {} : { approxBytes }),
  });

/** In bytes. */
const WEIGHT = {
  /** Its place in its object or its array. */
  value: 8,
  /** The parser holds the values of an array in a list of its own until the array ends. */
  held: 32,
  number: 16,
  /** Beside its characters. */
  string: 16,
  /** Beside a first value, which is counted for an empty one too. */
  container: 32,
  /** `{"35":0}`: an object with a number for a key has a table. */
  numberKey: 200,
  /** Beside its characters, each key of an object whose keys are new. */
  newKey: 200,
  /** Where there are more names than the engine keeps, each object has a table of its own. */
  table: 160,
  tableKey: 64,
} as const;

/** Of different names. The engine keeps 1,536 that can follow the same key. */
const MANY_NAMES = 1_000;
/** Of one object. The engine keeps none of an object with more than 128. */
const MANY_KEYS = 100;
/** Of objects with different keys, that are known. After that the count begins again. */
const MANY_KINDS = 1_000;
/** A whole number of 9 digits needs no box of its own, as a fraction does. */
const MANY_DIGITS = 10;
/** Of 32 bits, one for each key of an object: whether it has a fraction. */
const POINT_WORDS = 4;
/** A list of titles is 3 deep. */
const DEEPEST = 64;
/** Of one string or key. Longer than a picture that someone wrote into a list, and no name at all. */
const LONGEST = 1_000_000;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_OBJECT = 0x7b;
const LETTER_U = 0x75;
const NINE = 0x39;

/** What a byte is outside a string. 0: a colon, a space, a letter, nothing to count. */
const KIND = {
  ...{ quote: 1, comma: 2, open: 3, close: 4, digit: 5, fraction: 6, exponent: 7, wide: 8 },
} as const;
const KIND_OF = new Uint8Array(256).fill(KIND.wide, 0x80);
for (const [chars, kind] of [
  ['"', KIND.quote],
  [',', KIND.comma],
  ['[{', KIND.open],
  [']}', KIND.close],
  ['0123456789', KIND.digit],
  ['-.', KIND.fraction],
  ['eE', KIND.exponent],
] as const) {
  for (const char of chars) KIND_OF[char.charCodeAt(0)] = kind;
}
/** Where a run of plain characters in a string ends: a quote, an escape, a character of 2 bytes. */
const ENDS_RUN = new Uint8Array(256).fill(1, 0x80);
ENDS_RUN[QUOTE] = 1;
ENDS_RUN[BACKSLASH] = 1;

/**
 * How many bytes follow the first one of a character. 0 is for those that are not alone in deciding
 * it (E0, ED, F0, F4) and for those that begin none: each byte is then counted as a character, and
 * it is one when the text is broken there.
 */
const FOLLOWING = new Uint8Array(256).fill(1, 0xc2, 0xe0).fill(2, 0xe1, 0xf0).fill(3, 0xf1, 0xf4);
FOLLOWING[0xed] = 0;

/** Objects with the same keys. */
interface Kind {
  /** Which keys had a fraction in the last one, and in any. */
  readonly points: Int32Array;
  readonly allPoints: Int32Array;
  /** How often the last one had them at other keys than the one before. */
  moves: number;
}

function bitsIn(words: Int32Array): number {
  let bits = 0;
  for (const word of words) for (let left = word; left !== 0; left &= left - 1) bits += 1;
  return bits;
}

export class Scales {
  /** A provider can't know it, so it can't write two names that are taken for one. */
  private readonly seed = Math.floor(Math.random() * 2 ** 30) * 2 + 1;
  /** By their hashes. No more than are needed to know that there are many. */
  private readonly names = new Set<number>();
  /** The last ones: a list says the same 20 names a million times. */
  private readonly lastNames = new Int32Array(2 ** 10);
  /** By the hash of their keys. */
  private readonly kinds = new Map<number, Kind>();

  /** For each container that is open: whether it is an object, and of its keys so far. */
  private readonly isObject = new Uint8Array(DEEPEST + 1);
  private readonly shapes = new Int32Array(DEEPEST + 1);
  /** Which of them have a fraction. */
  private readonly points = new Int32Array((DEEPEST + 1) * POINT_WORDS);
  private readonly keys = new Int32Array(DEEPEST + 1);
  private readonly keyBytes = new Int32Array(DEEPEST + 1);

  /** Where the last piece ended. */
  private state = {
    /** Of the whole text, as the engine counts them: an emoji is two. Never too few. */
    letters: 0,
    isWideText: false,
    values: 0,
    depth: 0,
    /** Of the number that is being read; a point or a sign counts for many. */
    digits: 0,
    expectsKey: false,
    isInString: false,
    // Of the string that is being read.
    isKey: false,
    isEscaped: false,
    isWide: false,
    /** Bytes of a character that are still to come. */
    following: 0,
    length: 0,
    hash: 0,
  };

  /** Takes the next piece. Gives how much memory all of the answer so far needs, in bytes. */
  add(piece: Uint8Array): number {
    // All of it local, and one function: this runs for each of 24 million bytes.
    const { seed, lastNames, isObject, shapes, points, keys, keyBytes } = this;
    let { letters, isWideText, values, depth, digits, expectsKey } = this.state;
    let { isInString, isKey, isEscaped, isWide, following, length, hash } = this.state;
    const end = piece.length;
    letters += end;
    let at = 0;
    while (at < end) {
      let byte = piece[at] as number;

      if (isInString) {
        const from = at;
        if (isEscaped) {
          isEscaped = false;
          at += 1;
          // `\u0627` is one character, and its four digits are about to be counted.
          if (byte === LETTER_U) {
            isWide = true;
            length -= 4;
          }
        } else if (isKey && length === 0 && !isWide && (byte <= NINE || byte === BACKSLASH)) {
          values += WEIGHT.numberKey;
        }
        if (isKey) {
          for (; at < end; at += 1) {
            byte = piece[at] as number;
            if (ENDS_RUN[byte] !== 0) break;
            hash = Math.imul(hash ^ byte, seed);
          }
        } else {
          for (; at < end; at += 1) {
            byte = piece[at] as number;
            if (ENDS_RUN[byte] !== 0) break;
          }
        }
        if (at > from) {
          length += at - from;
          following = 0;
        }
        if (at === end) break;
        at += 1;
        if (byte === BACKSLASH) {
          isEscaped = true;
          hash = Math.imul(hash ^ byte, seed);
          continue;
        }
        if (byte !== QUOTE) {
          hash = Math.imul(hash ^ byte, seed);
          isWideText = true;
          if (byte < 0xc0 && following > 0) {
            following -= 1;
            letters -= 1;
            continue;
          }
          following = FOLLOWING[byte] as number;
          // C2 and C3 begin the characters that have one byte in the engine too.
          if (following !== 1 || byte > 0xc3) isWide = true;
          length += 1;
          if (following === 3) {
            // One that the engine counts as two.
            length += 1;
            letters += 1;
          }
          continue;
        }
        isInString = false;
        // Whatever it weighs: one with an escape in it is made in one call, and a key is like a value.
        if (length > LONGEST) values = Infinity;
        const size = (Math.max(0, isWide ? length * 2 : length) + 7) & ~7;
        if (isKey) {
          const place = hash >>> 22;
          if (lastNames[place] !== hash) {
            lastNames[place] = hash;
            if (this.names.size <= MANY_NAMES) this.names.add(hash);
          }
          shapes[depth] = Math.imul((shapes[depth] as number) ^ hash, seed);
          keys[depth] = (keys[depth] as number) + 1;
          keyBytes[depth] = (keyBytes[depth] as number) + size;
        } else if (length > 1 || isWide) {
          // One letter or none: the engine has that string already.
          values += WEIGHT.string + size;
        }
        continue;
      }

      at += 1;
      const kind = KIND_OF[byte];
      if (kind === 0) continue;
      if (kind === KIND.digit) {
        digits += 1;
        continue;
      }
      if (kind === KIND.fraction) {
        digits += MANY_DIGITS;
        continue;
      }
      if (kind === KIND.exponent) {
        // And not the one of `true`.
        if (digits > 0) digits += MANY_DIGITS;
        continue;
      }
      if (kind === KIND.wide) {
        isWideText = true;
        continue;
      }
      if (digits > 0) {
        values += WEIGHT.number;
        const key = keys[depth] as number;
        if (digits >= MANY_DIGITS && key <= MANY_KEYS) {
          const word = depth * POINT_WORDS + (key >> 5);
          points[word] = (points[word] as number) | (1 << (key & 31));
        }
        digits = 0;
      }
      if (kind === KIND.quote) {
        isInString = true;
        isKey = expectsKey;
        expectsKey = false;
        isWide = false;
        length = 0;
        hash = seed;
      } else if (kind === KIND.comma) {
        expectsKey = isObject[depth] === 1;
        values += expectsKey ? WEIGHT.value : WEIGHT.value + WEIGHT.held;
      } else if (kind === KIND.open) {
        if (depth === DEEPEST) values = Infinity;
        else depth += 1;
        expectsKey = byte === OPEN_OBJECT;
        isObject[depth] = expectsKey ? 1 : 0;
        shapes[depth] = seed;
        for (let word = 0; word < POINT_WORDS; word += 1) points[depth * POINT_WORDS + word] = 0;
        keys[depth] = 0;
        keyBytes[depth] = 0;
        // And its first value; the others come with their commas.
        values += WEIGHT.container + WEIGHT.value + WEIGHT.held;
      } else {
        if (keys[depth] !== 0) values += this.forKeys(depth);
        if (depth > 0) depth -= 1;
        expectsKey = false;
      }
    }
    this.state = {
      ...{ letters, isWideText, values, depth, digits, expectsKey },
      ...{ isInString, isKey, isEscaped, isWide, following, length, hash },
    };
    // The text is there beside its bytes for a moment, then beside its values. Long ones aren't in the
    // heap, but the process holds them all the same. Letters of three bytes weigh a little more than
    // this as bytes: a list of 77 MB of them is built at 229 MB.
    const text = isWideText ? letters * 2 : letters;
    return text + Math.max(text, values);
  }

  /** What the engine makes for the object that ends here, beside its values. */
  private forKeys(depth: number): number {
    const shape = this.shapes[depth] as number;
    const count = this.keys[depth] as number;
    const forNew = count * WEIGHT.newKey + (this.keyBytes[depth] as number);
    if (count > MANY_KEYS) return forNew;
    const kind = this.kinds.get(shape);
    if (kind === undefined) {
      const points = this.points.slice(depth * POINT_WORDS, (depth + 1) * POINT_WORDS);
      if (this.kinds.size === MANY_KINDS) this.kinds.clear();
      this.kinds.set(shape, { points, allPoints: points.slice(), moves: 0 });
      return forNew;
    }
    if (hasMoved(kind, this.points, depth * POINT_WORDS)) return forNew;
    return this.names.size > MANY_NAMES ? WEIGHT.table + count * WEIGHT.tableKey : 0;
  }
}

/**
 * Whether the engine makes this kind of object anew. It knows a kind by whether each key has a whole
 * number or a fraction. When a fraction comes where there was none, it makes the keys from there on
 * again, and forgets what it knew of them. So objects whose fractions move from key to key can cost
 * all their keys, each of them. It ends when there is nothing left to learn: soon where two or three
 * keys can have a fraction, as in a list of titles, and never where twenty can.
 */
function hasMoved(kind: Kind, points: Int32Array, from: number): boolean {
  let isMoved = false;
  for (let at = 0; at < POINT_WORDS; at += 1) {
    const word = points[from + at] as number;
    if (kind.points[at] === word) continue;
    isMoved = true;
    kind.points[at] = word;
    kind.allPoints[at] = (kind.allPoints[at] as number) | word;
  }
  if (!isMoved) return false;
  kind.moves += 1;
  return kind.moves <= 3 ** bitsIn(kind.allPoints);
}

/** Of all the titles. The largest catalogues have 95,000 (US-38). */
const MANY_WORDS = 250_000;

/**
 * How much memory `packRows` needs for these rows, and the file's text of their words, in bytes:
 * lists and a table that grow by a half or by twice, each in one piece.
 */
export function bytesToPack(rows: readonly SearchRow[]): number {
  const words = new Set<string>();
  let bytes = 0;
  for (const { titleWords, otherWords, categoryIds } of rows) {
    bytes += 40;
    for (const id of categoryIds) bytes += 40 + id.length;
    for (const word of `${titleWords} ${otherWords}`.split(' ')) {
      bytes += 20;
      if (words.has(word)) continue;
      if (words.size === MANY_WORDS) return Infinity;
      words.add(word);
      bytes += 100 + word.length * 4;
    }
  }
  return bytes;
}
