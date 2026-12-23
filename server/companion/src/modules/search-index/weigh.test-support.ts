// The lists that weigh.test.ts and run-build.test.ts weigh (CHORE-CMP-16): each kind of value on its
// own, in the shape that costs the engine the most, and a list as a panel sends it. Then what Node
// itself takes for them. Invented names only.
import { runInNewContext } from 'node:vm';
import { getHeapStatistics, setFlagsFromString } from 'node:v8';
import { Scales } from './weigh.ts';

const word = (at: number, letters: number): string => at.toString(36).padStart(letters, 'q');
const arabic = (at: number, letters: number): string =>
  word(at, letters).replace(/./g, (letter) => String.fromCharCode(0x600 + letter.charCodeAt(0)));
const zeros = (keys: readonly string[]): string => `{${keys.map((key) => `"${key}":0`).join()}}`;
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];
/** The same letters in another order each time. */
const shuffled = (at: number, count: number): string[] => {
  const left = LETTERS.slice(0, count);
  const order: string[] = [];
  for (let rest = Math.imul(at, 0x9e3779b1) >>> 0; left.length > 0;) {
    order.push(...left.splice(rest % left.length, 1));
    rest = Math.floor(rest / (left.length + 1)) + at;
  }
  return order;
};

/** One entry of a list, the same or another each time. */
export const HOSTILE: Readonly<Record<string, (at: number) => string>> = {
  'whole numbers': () => '0',
  fractions: () => '1.5',
  'fractions among strings': (at) => (at % 2 === 0 ? '1.5' : '""'),
  'large numbers': (at) => `${3_000_000_000 + at}`,
  nothing: () => 'null',
  'empty strings': () => '""',
  'strings of 5 letters': (at) => `"${word(at, 5)}"`,
  'strings of 11 letters': (at) => `"${word(at, 11)}"`,
  'strings of 300 letters': (at) => `"${word(at, 300)}"`,
  'Arabic strings': (at) => `"${arabic(at, 5)}"`,
  'long Arabic strings': (at) => `"${arabic(at, 60)}"`,
  'escaped Arabic strings': (at) =>
    `"${arabic(at, 9).replace(/./g, (letter) => `\\u0${letter.charCodeAt(0).toString(16)}`)}"`,
  'escaped quotes': () => '"\\"\\"\\"\\"\\"\\"\\"\\"\\"\\"\\"\\""',
  'an emoji each': (at) => `"${word(at, 20)}\u{1F600}"`,
  'empty arrays': () => '[]',
  'arrays of one number': () => '[0]',
  'arrays of one array': () => '[[]]',
  'arrays in arrays': () => `${'['.repeat(60)}${']'.repeat(60)}`,
  'objects in objects': () => `${'{"a":'.repeat(60)}0${'}'.repeat(60)}`,
  'empty objects': () => '{}',
  'objects of one key': () => '{"a":0}',
  'objects of an object': () => '{"a":{}}',
  'objects of 10 keys': () => zeros(LETTERS.slice(0, 10)),
  'objects of 100 numbers, any of them a fraction': (at) =>
    `{${Array.from({ length: 100 }, (_, key) => `"k${key}":${(at * 31 + key * key) % 7 < 3 ? 1.5 : 0}`).join()}}`,
  'objects of 100 keys, one more a fraction each time': (at) =>
    `{${Array.from({ length: 100 }, (_, key) => `"k${key}":${key === 99 - (at % 100) ? 1.5 : 0}`).join()}}`,
  'objects of 100 keys, fractions as a counter counts': (at) => {
    const last = 19 - Math.min(19, 31 - Math.clz32((at + 1) & -(at + 1)));
    return `{${Array.from({ length: 100 }, (_, key) => `"k${key}":${key > 19 ? '""' : key === last ? 1.5 : 0}`).join()}}`;
  },
  'objects of 16 keys, one more a fraction each time': (at) =>
    `{${LETTERS.slice(0, 16)
      .map((key, place) => `"${key}":${place === 15 - (at % 16) ? 1.5 : 0}`)
      .join()}}`,
  'objects whose fractions become strings, key after key': (at) => {
    const step = at % 60;
    const key = 19 - Math.floor(step / 3);
    const value = ['1.5', '0', '""'][step % 3] ?? '';
    return `{${Array.from({ length: 60 }, (_, one) => `"k${one}":${one === key ? value : 0}`).join()}}`;
  },
  'objects of 129 keys': () => zeros(Array.from({ length: 129 }, (_, key) => `k${key}`)),
  'a number for a key': () => '{"0":0}',
  'a larger number for a key': () => '{"35":0}',
  'the largest that is not a table': () => '{"499":0}',
  'the largest number for a key': () => '{"4294967294":0}',
  'an escaped number for a key': () => '{"\\u0033\\u0035":0}',
  'two numbers for keys': () => '{"0":0,"70":0}',
  'another key each time': (at) => zeros([word(at, 1)]),
  'two other keys each time': (at) => zeros([`a${word(at, 1)}`, `b${word(at, 1)}`]),
  'a long key each time': (at) => zeros([word(at, 90)]),
  'an Arabic key each time': (at) => zeros([arabic(at, 20)]),
  'one other key after 26': (at) => zeros([...LETTERS, `z${word(at, 1)}`]),
  '8 keys in any order': (at) => zeros(shuffled(at, 8)),
  '12 keys in any order': (at) => zeros(shuffled(at, 12)),
  'the same key after 3,000 others': (at) => zeros([at < 3_000 ? word(at, 3) : 'zz']),
  'the first keys of a long object': (at) =>
    zeros(Array.from({ length: 1 + (at % 100) }, (_, key) => `k${key}`)),
  'the same key twice': () => '{"a":0,"a":0}',
};

/** Those that are one value: of about this many letters. */
export const HOSTILE_WHOLE: Readonly<Record<string, (letters: number) => string>> = {
  'one object, another key each time': (letters) =>
    zeros(Array.from({ length: letters / 10 }, (_, at) => word(at, 5))),
  'one object, a number for each key': (letters) =>
    zeros(Array.from({ length: letters / 10 }, (_, at) => `${at}`)),
  'one object, numbers far apart': (letters) =>
    zeros(Array.from({ length: letters / 12 }, (_, at) => `${at * 97}`)),
  'one string': (letters) => `["${'x'.repeat(letters)}"]`,
  'one Arabic string': (letters) => `["${arabic(1, letters / 2)}"]`,
  spaces: (letters) => `[${' '.repeat(letters)}]`,
};

/** A film as panels write it, in part in Arabic. */
export const filmLike = (at: number): string =>
  JSON.stringify({
    num: at,
    name: at % 5 === 0 ? `AR - ${arabic(at, 14)}` : `FR - Le Phare ${word(at, 6)} (2019) 4K`,
    title: `Le Phare ${word(at, 6)}`,
    year: '2019',
    stream_type: 'movie',
    stream_id: 200_000 + at,
    stream_icon: `http://images.example/poster/${at}.jpg`,
    rating: `${at % 10}.${at % 7}`,
    rating_5based: (at % 50) / 10,
    added: `${1_600_000_000 + at * 977}`,
    category_id: '1001',
    category_ids: [1001],
    container_extension: 'mkv',
    custom_sid: '',
    direct_source: '',
    tmdb: '',
  });

/** A whole list of about this many letters. */
export function listOf(entry: (at: number) => string, letters: number): string {
  const entries: string[] = [];
  for (let left = letters, at = 0; left > 0; at += 1) {
    const text = entry(at);
    entries.push(text);
    left -= text.length + 1;
  }
  return `[${entries.join()}]`;
}

export const weightOf = (text: string): number => new Scales().add(Buffer.from(text));

export interface Weighed {
  readonly name: string;
  readonly letters: number;
  /** What the weigher says, and what the engine took: the text and its values. */
  readonly weight: number;
  readonly taken: number;
}

/** Parses each list, and measures it. For a process of its own: another test would count. */
export function weighAll(letters: number): Weighed[] {
  setFlagsFromString('--expose-gc');
  const collectGarbage = runInNewContext('gc') as () => void;
  const inUse = (): number => {
    collectGarbage();
    return getHeapStatistics().used_heap_size;
  };
  const lists = [
    ...Object.entries(HOSTILE).map(
      ([name, entry]) => [name, () => listOf(entry, letters)] as const,
    ),
    ...Object.entries(HOSTILE_WHOLE).map(([name, make]) => [name, () => make(letters)] as const),
    ['films', () => listOf(filmLike, letters)] as const,
  ];
  return lists.map(([name, make]) => {
    const bytes = Buffer.from(make());
    const weight = new Scales().add(bytes);
    let letters = 0;
    const measure = (): number => {
      const before = inUse();
      const text = bytes.toString();
      const parsed: unknown = JSON.parse(text);
      const taken = inUse() - before;
      // Both are still in use here, so that they were there when they were measured.
      if (parsed === text) throw new Error('a list is no text');
      letters = text.length;
      return taken;
    };
    let taken = measure();
    // What else the process does meanwhile (it compiles a function) only adds, and only once.
    for (let more = 0; more < 3 && taken > weight; more += 1) taken = Math.min(taken, measure());
    return { name, letters, weight, taken };
  });
}
