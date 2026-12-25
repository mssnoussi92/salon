// What an answer weighs before it is parsed (CHORE-CMP-16; DESIGN.md §6). The one test that says
// whether the weights are right has Node parse the hostile lists, in a process of its own. That the
// guard and the build refuse what is too heavy is in outbound.test.ts and run-build.test.ts.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SearchRow } from '@salon/core/search';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  filmLike,
  HOSTILE,
  HOSTILE_WHOLE,
  listOf,
  weightOf,
  type Weighed,
} from './weigh.test-support.ts';
import { bytesToPack, Scales, tooHeavy } from './weigh.ts';

const list = (...entries: readonly string[]): string => `[${entries.join()}]`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('what an answer weighs', () => {
  it('is never less than Node takes for its text and its values, and hardly more for films', async () => {
    const support = JSON.stringify(new URL('./weigh.test-support.ts', import.meta.url));
    const script = `const { weighAll } = await import(${support});
      console.log(JSON.stringify(weighAll(400_000)));`;
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const all = JSON.parse(stdout) as Weighed[];
    expect(all).toHaveLength(
      Object.keys(HOSTILE).length + Object.keys(HOSTILE_WHOLE).length + ['films'].length,
    );
    // A thousand bytes: what else the process did between two measures.
    expect(all.filter(({ weight, taken }) => weight + 1_000 < taken)).toEqual([]);
    const films = all.find(({ name }) => name === 'films') as Weighed;
    expect(films.weight / films.taken).toBeLessThan(1.3);
  }, 60_000);

  it('leaves room for the longest list of films there is, and a quarter more', () => {
    const films = listOf(filmLike, 1_000_000);
    const each = weightOf(films) / (JSON.parse(films) as unknown[]).length;
    // 71,234 of them; the worker has 150 MB, and a few of them are taken before the list comes.
    expect(each * 71_234 * 1.25).toBeLessThan(142e6);
  });

  it('is only that of the text for what is in a string', () => {
    const plain = weightOf(list('"xxxxxxxxxxxx"', '0'));
    for (const text of ['[[[[{{{{,,,,', ']]]]}}}}::::', '1.5,-2e9,0.1']) {
      expect(weightOf(list(`"${text}"`, '0')), text).toBe(plain);
    }
    // An escape is one letter, so these are no more than 12.
    for (const text of ['\\"[\\"[\\"[,[[', '\\\\\\\\[[[[,,,,']) {
      expect(text).toHaveLength(12);
      expect(weightOf(list(`"${text}"`, '0')), text).toBeLessThanOrEqual(plain);
    }
    // The string ends after an escaped backslash, so these are arrays again.
    expect(weightOf(list('"\\\\"', '[[],[]]'))).toBeGreaterThan(weightOf(list('"\\\\,[[],[]]"')));
  });

  it('counts two bytes for each letter, in a text and in a string that has a wide one', () => {
    const letters = 'x'.repeat(100_000);
    // The empty lists weigh more than the text, which is then counted once.
    const lists = Array.from({ length: 10_000 }, () => '[]');
    const weight = (last: string): number => weightOf(list(...lists, `"${letters}${last}"`));
    const plain = weight('x');
    // The text is of 130,000 letters. `é` is of Latin-1: its own string has one byte for each.
    expect(weight('é') - plain).toBeCloseTo(130_000, -3);
    expect(weight('ق') - plain).toBeCloseTo(230_000, -3);
    expect(weight('\\u0642') - plain).toBeCloseTo(100_000, -3);
    expect(weight('🎬'.repeat(10))).toBeCloseTo(weight('ق'.repeat(20)), -3);
  });

  it('counts the letters of a broken text as the decoder makes them, or more', () => {
    const weighed = (bytes: readonly number[]): readonly [weight: number, letters: number] => {
      const text = Buffer.concat([
        Buffer.from('["'),
        ...Array.from({ length: 20_000 }, () => Buffer.from(bytes)),
        Buffer.from('"]'),
      ]);
      return [new Scales().add(text), new TextDecoder().decode(text).length];
    };
    // Two bytes for each letter, and as much beside the text: its bytes, then its values.
    for (const letter of ['é', 'ق', 'aق', '中', '\u{40000}']) {
      const [weight, letters] = weighed([...Buffer.from(letter)]);
      expect(weight / letters, letter).toBeCloseTo(4, 1);
    }
    // These have a first byte that does not say alone whether they are whole: up to three times.
    for (const letter of ['न', '한', '🎬']) {
      const [weight, letters] = weighed([...Buffer.from(letter)]);
      expect(weight / letters, letter).toBeGreaterThanOrEqual(4);
      expect(weight / letters, letter).toBeLessThan(12.1);
    }
    for (const bytes of [
      [0x80],
      [0xe9, 0x61],
      [0xe0, 0x80, 0x80],
      [0xe1, 0x61, 0x80],
      [0xed, 0xa0, 0x80],
      [0xf0, 0x80, 0x80, 0x80],
      [0xf1, 0x80, 0x61, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
      [0xc0, 0xaf],
      [0xff, 0xfe],
      [0xd9, 0xd9, 0x82],
    ]) {
      const [weight, letters] = weighed(bytes);
      expect(weight / letters, bytes.join()).toBeGreaterThanOrEqual(4);
    }
  });

  it('has the keys of an object once, for as long as they are the same', () => {
    const [film, other] = [filmLike(1), filmLike(1).replace('"num"', '"nom"')];
    const more = (...films: readonly string[]): number =>
      weightOf(list(...films)) - weightOf(list(...films.slice(1)));
    const known = more(film, film);
    const forKeys = Object.keys(JSON.parse(film) as object).length * 200;
    expect(more(other, other)).toBe(known);
    expect(more(other, film)).toBeGreaterThan(known + forKeys);
    // In another order they are other keys.
    const entries = Object.entries(JSON.parse(film) as object);
    const turned = JSON.stringify(Object.fromEntries(entries.reverse()));
    expect(more(turned, film)).toBe(more(film, turned));
    expect(more(turned, film)).toBeGreaterThan(known + forKeys);
  });

  it('counts a fraction that moves from key to key, and not one that comes and goes', () => {
    const thousand = (entry: (at: number) => string): number =>
      weightOf(list(...Array.from({ length: 1_000 }, (_, at) => entry(at))));
    const object = (fraction: number): string =>
      `{${[...'abcdefghijklmnop'].map((key, at) => `"${key}":${at === fraction ? 1.5 : 123}`).join()}}`;
    const steady = thousand(() => object(3));
    expect(thousand((at) => object(at % 2 === 0 ? 3 : 99)) / steady).toBeLessThan(1.1);
    expect(thousand((at) => object(15 - (at % 16))) / steady).toBeGreaterThan(3);
    // The `e` of `true` is no exponent.
    const flag = (value: string): string => object(3).replace('123', value);
    expect(thousand((at) => flag(at % 2 === 0 ? 'true' : 'null'))).toBe(
      thousand(() => flag('null')),
    );
  });

  it('is the same however the answer is cut into pieces', () => {
    const text = list(
      filmLike(5),
      '{"a\\"b":[1.5,-2,{}],"\\u0642":"\\\\","é":"🎬\\ud83c\\udfac","35":null}',
      '[[],[[]]]',
      '3000000000',
    );
    const bytes = Buffer.from(text);
    const whole = weightOf(text);
    for (let cut = 0; cut <= bytes.length; cut += 1) {
      const scales = new Scales();
      scales.add(bytes.subarray(0, cut));
      expect(scales.add(bytes.subarray(cut)), text.slice(0, cut)).toBe(whole);
    }
    const scales = new Scales();
    const weights = [...bytes].map((byte) => scales.add(Buffer.of(byte)));
    expect(weights.at(-1)).toBe(whole);
  });

  it('only grows with the text', () => {
    const scales = new Scales();
    let last = 0;
    for (let at = 0; at < 200; at += 1) {
      const weight = scales.add(Buffer.from(`${at === 0 ? '[' : ','}${filmLike(at)}`));
      expect(weight).toBeGreaterThan(last);
      last = weight;
    }
  });

  it('is that of each value, each key and each table', () => {
    // One number, not a new one a run: with about one in 250, two of the thousand kinds below have the
    // same hash, and a weight is then another one (main was red for it on 2026-12-25).
    vi.spyOn(Math, 'random').mockReturnValue(0.37);
    /** Beside the text, which is lighter than its values in all of these. */
    const values = (text: string): number => weightOf(text) - text.length;
    const [number, first] = [16, 72];
    expect(values('[]')).toBe(first);
    expect(values('[0]')).toBe(first + number);
    expect(values('[null,null,null]')).toBe(first + 2 * 40);
    // In eights, and a letter alone is one that the engine has.
    expect(values('["","a"]')).toBe(first + 40);
    expect(values('["ab"]')).toBe(first + 16 + 8);
    expect(values('["abcdefghi"]')).toBe(first + 16 + 16);
    expect(values('["\\u0642\\u0642\\u0642\\u0642\\u0642"]')).toBe(first + 16 + 16);
    const key = 200 + 8;
    expect(values('{"a":0}')).toBe(first + key + number);
    expect(values('{"a":0,"b":0}')).toBe(first + 8 + 2 * (key + number));
    expect(values('{"35":0}')).toBe(first + key + 200 + number);

    // What the last of these objects adds to the others, with its comma in the list.
    const last = (entry: string, ...before: readonly string[]): number =>
      values(list(...before, entry)) - values(list(...before));
    const object = (keys: number, name = 'k'): string =>
      `{${Array.from({ length: keys }, (_, at) => `"${name}${at}":0`).join()}}`;
    const known = (keys: number): number => 40 + first + (keys - 1) * 8 + keys * number;
    expect(last(object(2), object(2))).toBe(known(2));
    // The engine keeps no kind of object with so many keys, and no more than so many kinds.
    expect(last(object(100), object(100))).toBe(known(100));
    expect(last(object(101), object(101))).toBe(known(101) + 101 * key);
    const kinds = (count: number): string[] =>
      Array.from({ length: count }, (_, at) =>
        object(10)
          .replace('"k0"', `"k${10 + (at % 32)}"`)
          .replace('"k1"', `"k${42 + (at >> 5)}"`),
      );
    expect(last(object(10), object(10), ...kinds(999))).toBe(known(10));
    // More than 1,000.
    expect(last(object(10), object(10), ...kinds(1_010))).toBe(known(10) + 10 * key);
    // And once there are over a thousand names, each object has a table.
    const names = Array.from({ length: 11 }, (_, at) => object(100, `n${at}_`));
    expect(last(object(2), object(2), ...names)).toBe(known(2) + 160 + 2 * 64);
  });

  it('is infinite for what no list of titles has: 65 levels, or a string of over a million', () => {
    const nested = (levels: number): string => `${'['.repeat(levels)}${']'.repeat(levels)}`;
    expect(weightOf(nested(64))).toBeLessThan(10_000);
    expect(weightOf(nested(65))).toBe(Infinity);
    const long = (letters: number): string => list(`"${'x'.repeat(letters)}"`);
    expect(weightOf(long(1_000_000))).toBeLessThan(4_100_000);
    expect(weightOf(long(1_000_001))).toBe(Infinity);
    // A key is a string too, and one with an escape in it ends the process where another does not.
    const key = (letters: number, first = 'x'): string =>
      list(`{"${first}${'x'.repeat(letters - 1)}":0}`);
    expect(weightOf(key(1_000_000, '\\n'))).toBeLessThan(4_100_000);
    expect(weightOf(key(1_000_001, '\\n'))).toBe(Infinity);
    expect(weightOf(key(1_000_001))).toBe(Infinity);
  });

  it('is a number for a text that is no JSON: that is for the parser to say', () => {
    for (const text of [
      '',
      '<html><body class="x">',
      ']]]}}},,,"',
      '{"a',
      '{"a":1}}}{"b"',
      '\u0000',
    ]) {
      expect(weightOf(text), text).toBeLessThan(2_000);
      expect(weightOf(text), text).toBeGreaterThanOrEqual(text.length);
    }
  });
});

describe('what the matcher needs for its rows', () => {
  const row = (titleWords: string, categoryIds: readonly string[] = ['1']): SearchRow => ({
    kind: 'movie',
    titleWords,
    otherWords: '',
    adult: false,
    categoryIds,
  });

  it('grows with the rows, their categories and their IDs, and most of all with their different words', () => {
    const same = bytesToPack(Array.from({ length: 1_000 }, () => row('le phare gris')));
    const more = Array.from({ length: 1_000 }, () => row('le phare gris', ['1', '2', '3']));
    const other = Array.from({ length: 1_000 }, (_, at) => row(`le phare ${at}`));
    expect(bytesToPack(more)).toBeGreaterThan(same);
    const longId = Array.from({ length: 1_000 }, () => row('le phare gris', ['1'.repeat(64)]));
    expect(bytesToPack(longId)).toBe(same + 1_000 * 63);
    expect(bytesToPack(other)).toBeGreaterThan(same + 1_000 * 100);
  });

  it('is infinite for more different words than any account has', () => {
    const rows = Array.from({ length: 2_510 }, (_, at) =>
      row(Array.from({ length: 100 }, (_word, more) => `w${at * 100 + more}`).join(' ')),
    );
    expect(bytesToPack(rows.slice(0, 2_400))).toBeLessThan(100 * 1024 * 1024);
    expect(bytesToPack(rows)).toBe(Infinity);
  });
});

it('the refusal is the one of a text that is too long, with a word of its own for the log', () => {
  expect(tooHeavy('load-category', 5).error).toEqual({
    code: 'CATEGORY_TOO_LARGE',
    op: 'load-category',
    details: 'too-heavy',
    approxBytes: 5,
  });
  expect(tooHeavy('load-category').error).not.toHaveProperty('approxBytes');
});
