// What TMDB answered, on the disk (CMP-06, CMP-08; US-73 AC4; docs/briefs/CMP-08.md §2, §3). The time is
// the test's own. Every title is invented.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { GENRE_IDS } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dropOldAnswers, KEEP_DAYS, keyOf, openTmdbCache } from './cache.ts';
import { TMDB_GENRES } from './genres.ts';
import type { Said, TmdbFacts } from './look-up.ts';
import type { TmdbQuestion } from './question.ts';
import { withFirstRule, withoutWhy } from './tmdb.test-support.ts';

const DAY = 24 * 60 * 60_000;
/** 2027-01-01, noon: day 20,819. */
const NOW = 20_819.5 * DAY;

let dir: string;
let path: string;
/** Of the release before. */
let before: string;
let now: number;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-tmdb-'));
  path = join(dir, 'titles.bin');
  before = join(dir, 'answers.bin');
  now = NOW;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const open = () => openTmdbCache(path, () => now);
const byTitle = (words: string, more: Partial<TmdbQuestion> = {}): TmdbQuestion => ({
  kind: 'movie',
  words,
  year: 2021,
  by: { text: words, languages: ['en-US'] },
  ...more,
});
const FOG = byTitle('fog over brumeval');
const FACTS: TmdbFacts = {
  ...{ genres: 0b1000_0000_0000_0101, year: 122, rating: 7238, votes: 1_312 },
  ...{ language: 'ar', countries: ['TN', 'FR'], tmdbId: 2_000_000_001, imdbId: 9_000_001 },
};
const NO_FACTS: TmdbFacts = {
  ...{ genres: 0, year: 0, rating: 0, votes: 0 },
  ...{ language: '', countries: [], tmdbId: 0, imdbId: 0 },
};
/** A record, and the header of a file. */
const RECORD = 32;
const HEADER = 16;

/** A file with these answers, asked today. */
async function saved(...answers: (readonly [TmdbQuestion, Said])[]) {
  const cache = await open();
  for (const [question, facts] of answers) cache.set(question, facts);
  await cache.save();
  return readFileSync(path);
}

describe('an answer', () => {
  it('is there after a restart, with its age, and so is “nothing sure”', async () => {
    const other = byTitle('the other shore');
    const empty = byTitle('nobody knows this one');
    await saved([FOG, FACTS], [other, null], [empty, NO_FACTS]);
    now += 3 * DAY;
    const cache = await open();
    expect(cache.get(FOG)).toEqual({ ageDays: 3, facts: FACTS, isWhole: true });
    expect(cache.get(other)).toEqual({ ageDays: 3, facts: null, isWhole: true });
    // Found, and TMDB says nothing of it: that isn't the same.
    expect(cache.get(empty)).toEqual({ ageDays: 3, facts: NO_FACTS, isWhole: true });
    expect(cache.get(byTitle('fog'))).toBeUndefined();
  });

  it('takes the place of the one before', async () => {
    const cache = await open();
    cache.set(FOG, null);
    cache.set(FOG, FACTS);
    expect(cache.get(FOG)?.facts).toEqual(FACTS);
    await cache.save();
    expect(statSync(path).size).toBe(HEADER + RECORD);
  });

  it('is of one question alone: another year, kind, number or language is another', async () => {
    const cache = await open();
    const numbered = byTitle('fog over brumeval', { by: { number: 7 } });
    cache.set(FOG, FACTS);
    cache.set(numbered, FACTS);
    const undated: TmdbQuestion = { kind: 'movie', words: numbered.words, by: numbered.by };
    for (const other of [
      { ...FOG, year: 2020 },
      { ...FOG, kind: 'series' as const },
      byTitle('fog over brumeval', { by: { text: 'x', languages: ['fr-FR'] } }),
      byTitle('fog over brumeval', { by: { number: 8 } }),
      // The same number on another title: it may be wrong for one, and right for the other.
      byTitle('the other shore', { by: { number: 7 } }),
      undated,
    ]) {
      expect(cache.get(other), JSON.stringify(other)).toBeUndefined();
    }
    // The way its list writes it changes nothing.
    const louder = { text: 'FOG OVER BRUMEVAL', languages: ['en-US'] } as const;
    expect(cache.get({ ...FOG, by: louder })?.facts).toEqual(FACTS);
  });
});

describe('a film found by its number, of the year beside the title’s (CMP-08, K6)', () => {
  const numbered = (year?: number): TmdbQuestion => {
    const { kind, words } = FOG;
    return { kind, words, by: { number: 7 }, ...(year === undefined ? {} : { year }) };
  };

  it('kept by the first rule serves, and is asked once more; no other answer is', async () => {
    const same = [FOG, numbered(2021), numbered()];
    const beside = [numbered(2020), numbered(2022)];
    const file = await saved(...[...same, ...beside].map((question) => [question, FACTS] as const));
    writeFileSync(path, withFirstRule(file));
    const cache = await open();
    for (const question of same) expect(cache.get(question)).toMatchObject({ isWhole: true });
    for (const question of beside) {
      expect(cache.get(question)).toEqual({ ageDays: 0, facts: FACTS, isWhole: false });
    }
  });

  it('asked since is settled, also after a restart', async () => {
    const question = numbered(2020);
    writeFileSync(path, withFirstRule(await saved([question, FACTS])));
    const cache = await open();
    cache.set(question, FACTS);
    expect(cache.get(question)).toMatchObject({ isWhole: true });
    await cache.save();
    expect((await open()).get(question)).toEqual({ ageDays: 0, facts: FACTS, isWhole: true });
  });
});

describe('six months (US-73 AC4)', () => {
  it(`an answer is there for ${KEEP_DAYS - 1} days, and gone at ${KEEP_DAYS}`, async () => {
    const before = await open();
    before.set(FOG, FACTS);
    now += DAY;
    const other = byTitle('the other shore');
    before.set(other, FACTS);
    await before.save();

    now = NOW + (KEEP_DAYS - 1) * DAY;
    const cache = await open();
    expect(cache.get(FOG)?.ageDays).toBe(KEEP_DAYS - 1);
    // Also in one that stayed open.
    now += DAY;
    expect(cache.get(FOG)).toBeUndefined();
    expect(cache.get(other)?.ageDays).toBe(KEEP_DAYS - 1);
    await cache.save();
    expect(statSync(path).size).toBe(HEADER + RECORD);
  });

  it('nothing is left after two months more without the server', async () => {
    await saved([FOG, FACTS], [byTitle('the other shore'), null]);
    now += 240 * DAY;
    const cache = await open();
    expect(cache.get(FOG)).toBeUndefined();
    await cache.save();
    expect(statSync(path).size).toBe(16);
  });

  it('one of a day to come goes too: the clock was wrong', async () => {
    await saved([FOG, FACTS]);
    now -= DAY;
    expect((await open()).get(FOG)).toBeUndefined();
  });
});

describe('six months without a worker (US-73 AC4)', () => {
  const drop = () => dropOldAnswers(path, () => now);

  it('only what is too old goes, and the part of a save that was cut short', async () => {
    // More than one piece of the file, old and new ones mixed.
    const cache = await open();
    const nth = (at: number) => byTitle(`film ${at}`);
    for (let at = 0; at < 10_000; at += 2) cache.set(nth(at), FACTS);
    now += DAY;
    for (let at = 1; at < 10_000; at += 2) cache.set(nth(at), null);
    await cache.save();
    const file = readFileSync(path);

    now = NOW + (KEEP_DAYS - 1) * DAY;
    writeFileSync(`${path}.part`, file);
    await drop();
    expect(readFileSync(path).equals(file)).toBe(true);
    expect(readdirSync(dir)).toEqual(['titles.bin']);

    now += DAY;
    await drop();
    expect(statSync(path).size).toBe(HEADER + 5_000 * RECORD);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(['titles.bin']);
    const read = await open();
    expect(read.get(nth(0))).toBeUndefined();
    expect(read.get(nth(1))).toEqual({ ageDays: KEEP_DAYS - 1, facts: null, isWhole: true });
    expect(read.get(nth(9_999))?.facts).toBeNull();

    // Nothing is left: no file either.
    now += DAY;
    await drop();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('one of a day to come goes too', async () => {
    await saved([FOG, FACTS]);
    now -= DAY;
    await drop();
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each<[string, (file: Buffer) => Buffer]>([
    ['cut', (file) => file.subarray(0, 24)],
    ['of the format before', (file) => Buffer.concat([Buffer.from('SALTMDB1'), file.subarray(8)])],
    ['of another format', (file) => Buffer.concat([Buffer.from('SALTMDB0'), file.subarray(8)])],
    ['damaged', (file) => Buffer.concat([file.subarray(0, 47), Buffer.from([99])])],
    ['longer than it says', (file) => Buffer.concat([file, Buffer.alloc(RECORD)])],
    [
      'longer than “nothing”',
      (file) => Buffer.concat([Buffer.from('SALTMDB2'), Buffer.alloc(8), file.subarray(16)]),
    ],
  ])('a file that is %s goes whole: nobody knows how old it is', async (_, broken) => {
    writeFileSync(path, broken(await saved([FOG, FACTS])));
    await drop();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('one that can’t be written again goes whole', async () => {
    await saved([FOG, FACTS]);
    now += KEEP_DAYS * DAY;
    // Nothing can be written there.
    mkdirSync(`${path}.part`);
    await expect(drop()).rejects.toThrow();
    expect(existsSync(path)).toBe(false);
  });

  it('without a file there is nothing to do', async () => {
    await drop();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('the file', () => {
  it('holds numbers only, readable by its owner alone, and no part is left', async () => {
    writeFileSync(`${path}.part`, 'from before', { mode: 0o644 });
    const file = await saved([FOG, FACTS]);
    expect(file.toString('latin1')).not.toMatch(/fog|brumeval|movie|en-US/i);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(['titles.bin']);
  });

  it('is of format 2: what it stands for is written here', async () => {
    const file = await saved([FOG, FACTS], [byTitle('fog', { by: { number: 7 } }), null]);
    const [first, second] = [file.subarray(16, 48), file.subarray(48)].sort(
      (a, b) => (a[12] ?? 0) - (b[12] ?? 0),
    );
    const theirs = [...TMDB_GENRES].map(([number, ours]) => `${number} ${ours.join('+')}`);
    // If one of these changes, raise the digit of MAGIC: every title is asked again.
    expect({
      genres: GENRE_IDS.join(' '),
      theirs: theirs.join(', '),
      header: file.toString('latin1', 0, 8),
      count: file.readUInt32LE(8),
      found: first?.toString('hex'),
      nothing: second?.toString('hex'),
    }).toMatchInlineSnapshot(`
      {
        "count": 2,
        "found": "009539bdc3f324d253510580017a461c20056172544e46520194357741548900",
        "genres": "action animation comedy crime documentary drama family fantasy history horror music romance science-fiction thriller war western",
        "header": "SALTMDB2",
        "nothing": "f0879f3ab63b3c05535100000201000000000000000000000000000000000000",
        "theirs": "12 action, 14 fantasy, 16 animation, 18 drama, 27 horror, 28 action, 35 comedy, 36 history, 37 western, 53 thriller, 80 crime, 99 documentary, 878 science-fiction, 9648 thriller, 10402 music, 10749 romance, 10751 family, 10752 war, 10759 action, 10762 family, 10765 fantasy+science-fiction, 10768 war, 10763 , 10764 , 10766 , 10767 , 10770 ",
      }
    `);
  });

  it('says why nothing is sure; one of the match before is asked once more, if it may find more (K16)', async () => {
    const series = byTitle('fog', { kind: 'series' });
    const arabic = byTitle('ضباب');
    const all = [FOG, series, arabic, byTitle('fog', { kind: 'series', by: { number: 7 } })];
    const answers = async (said: 'several' | null, change = (file: Buffer) => file) => {
      writeFileSync(path, change(await saved(...all.map((one) => [one, said] as const))));
      const cache = await open();
      return all.map((one) => cache.get(one));
    };
    const plain = { ageDays: 0, facts: null, isWhole: true };
    expect(await answers(null)).toEqual(all.map(() => plain));
    expect(await answers('several')).toEqual(all.map(() => ({ ...plain, isSeveral: true })));
    const before = await answers(null, withoutWhy);
    expect(before.map((one) => one?.isWhole)).toEqual([true, false, false, true]);
  });

  it('is empty when it isn’t there, and the first save makes it', async () => {
    const cache = await open();
    expect(cache.get(FOG)).toBeUndefined();
    expect(existsSync(path)).toBe(false);
    await cache.save();
    expect(statSync(path).size).toBe(16);
  });

  const again = (file: Buffer, change: (file: Buffer) => unknown): Buffer => {
    const copy = Buffer.from(file);
    change(copy);
    return copy;
  };
  it.each<[string, (file: Buffer) => Buffer]>([
    ['empty', () => Buffer.alloc(0)],
    ['cut in its header', (file) => file.subarray(0, 10)],
    ['cut in a record', (file) => file.subarray(0, 40)],
    ['cut between two records', (file) => file.subarray(0, 48)],
    ['longer than it says', (file) => Buffer.concat([file, Buffer.alloc(RECORD)])],
    [
      'damaged by one bit',
      (file) => again(file, (copy) => copy.writeUInt8(copy.readUInt8(20) ^ 1, 20)),
    ],
    ['of another format', (file) => again(file, (copy) => copy.write('SALTMDB0', 'latin1'))],
    ['of something else', () => Buffer.from('{"format":1}\n'.repeat(9))],
  ])('is thrown away when it is %s', async (_, broken) => {
    const file = await saved([FOG, FACTS], [byTitle('the other shore'), FACTS]);
    writeFileSync(path, broken(file));
    const cache = await open();
    expect(cache.get(FOG)).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
    cache.set(FOG, null);
    await cache.save();
    expect((await open()).get(FOG)).toEqual({ ageDays: 0, facts: null, isWhole: true });
  });

  it('is thrown away when no file of ours could be that large', async () => {
    writeFileSync(path, '');
    truncateSync(path, 65 * 1024 * 1024);
    await open();
    expect(existsSync(path)).toBe(false);
  });

  it('loses the part of a save that was cut short', async () => {
    await saved([FOG, FACTS]);
    writeFileSync(`${path}.part`, readFileSync(path));
    expect((await open()).get(FOG)?.facts).toEqual(FACTS);
    expect(readdirSync(dir)).toEqual(['titles.bin']);
  });

  it('is saved over the part of a save that failed in the same process', async () => {
    const cache = await open();
    cache.set(FOG, FACTS);
    writeFileSync(`${path}.part`, 'the disk was full here', { mode: 0o644 });
    await cache.save();
    expect((await open()).get(FOG)?.facts).toEqual(FACTS);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it.skipIf(process.getuid?.() === 0)(
    'stays as it was when the disk refuses the new one',
    async () => {
      await saved([FOG, FACTS]);
      const cache = await open();
      cache.set(FOG, null);
      chmodSync(dir, 0o500);
      await expect(cache.save()).rejects.toThrow();
      chmodSync(dir, 0o700);
      expect((await open()).get(FOG)?.facts).toEqual(FACTS);
    },
  );
});

describe('the file of the release before (CMP-08, K3, K4)', () => {
  const numbered = byTitle('fog over brumeval', { by: { number: 7 } });
  const other = byTitle('the other shore');
  const otherNumbered = byTitle('the other shore', { by: { number: 8 } });
  /**
   * Written by that release on `NOW`, for these four questions: found by name and by number (action and
   * crime, 2021, 7.2, 250 votes and more), nothing by name and by number.
   */
  const FILE = Buffer.from(
    'U0FMVE1EQjEEAAAAwqk4P7FAsfsfnd/gU1EAAAIAAAAAlTm9w/Mk0lNR' +
      'BYABekgGANeAZXM0H6JTUQWAAXpIBg3X6ay5wC5bU1EAAAIAAAA=',
    'base64',
  );
  const OLD_FACTS = { ...NO_FACTS, genres: FACTS.genres, year: 122, rating: 7200, votes: 250 };

  it('is read beside the other: what was found serves at once, and is asked once more', async () => {
    writeFileSync(before, FILE);
    now += 7 * DAY;
    const cache = await open();
    for (const question of [FOG, numbered]) {
      expect(cache.get(question)).toEqual({ ageDays: 7, facts: OLD_FACTS, isWhole: false });
    }
    // The search by name was as strict then as it is now; the number wasn't followed by one.
    expect(cache.get(other)).toEqual({ ageDays: 7, facts: null, isWhole: true });
    expect(cache.get(otherNumbered)).toEqual({ ageDays: 7, facts: null, isWhole: false });
  });

  it('gives way to an answer of today, and stays byte for byte as it was', async () => {
    writeFileSync(before, FILE);
    now += 7 * DAY;
    const cache = await open();
    cache.set(FOG, FACTS);
    await cache.save();
    expect(readdirSync(dir)).toEqual(['answers.bin', 'titles.bin']);
    expect(readFileSync(before).equals(FILE)).toBe(true);
    // Only the new answer is in the new file.
    expect(statSync(path).size).toBe(HEADER + RECORD);
    const again = await open();
    expect(again.get(FOG)).toEqual({ ageDays: 0, facts: FACTS, isWhole: true });
    expect(again.get(numbered)?.facts).toEqual(OLD_FACTS);
  });

  it('says nothing after 180 days, and goes with its last record, with a worker or without', async () => {
    for (const way of ['save', 'drop'] as const) {
      writeFileSync(before, FILE);
      now = NOW + (KEEP_DAYS - 1) * DAY;
      const cache = await open();
      expect(cache.get(FOG)?.ageDays).toBe(KEEP_DAYS - 1);
      await (way === 'save' ? cache.save() : dropOldAnswers(path, () => now));
      expect(readFileSync(before).equals(FILE)).toBe(true);
      now += DAY;
      expect(cache.get(FOG)).toBeUndefined();
      await (way === 'save' ? cache.save() : dropOldAnswers(path, () => now));
      expect(existsSync(before), way).toBe(false);
    }
  });

  it.each<[string, Buffer]>([
    ['cut', FILE.subarray(0, 40)],
    ['damaged', Buffer.concat([FILE.subarray(0, 79), Buffer.from([99])])],
    ['something else', Buffer.from('{"format":1}')],
  ])('one that is %s says nothing, and goes', async (_, broken) => {
    writeFileSync(before, broken);
    const cache = await open();
    expect(cache.get(FOG)).toBeUndefined();
    await cache.save();
    expect(readdirSync(dir)).toEqual(['titles.bin']);
  });
});

it('holds 5,000 titles, 32 bytes each, and finds them all', async () => {
  const cache = await open();
  const nth = (at: number) => byTitle(`film ${at}`);
  const factsOf = (at: number) => ({ ...FACTS, genres: at % 65_536, rating: at % 96 });
  const count = 5_000;
  for (let at = 0; at < count; at += 1) cache.set(nth(at), at % 3 === 0 ? null : factsOf(at));
  await cache.save();
  const file = readFileSync(path);
  expect(file).toHaveLength(HEADER + count * RECORD);
  expect(crc32(file.subarray(16))).toBe(file.readUInt32LE(12));
  const read = await open();
  let wrong = 0;
  for (let at = 0; at < count; at += 1) {
    const { facts } = read.get(nth(at)) ?? {};
    const isRight =
      at % 3 === 0 ? facts === null : facts?.genres === at % 65_536 && facts.rating === at % 96;
    if (!isRight) wrong += 1;
  }
  expect(wrong).toBe(0);
});

it('opens 130,000 titles in a moment: its table is large enough from the start', async () => {
  // In the order of their hashes, as a file has them, a table that grows with them takes 50 s.
  const cache = await open();
  for (let at = 0; at < 130_000; at += 1) cache.set(byTitle(`film ${at}`), FACTS);
  await cache.save();
  const from = performance.now();
  await open();
  expect(performance.now() - from).toBeLessThan(10_000);
}, 60_000);

it('the key of a question is the same for the same one alone, and no title is in it', () => {
  const all = [
    FOG,
    byTitle('fog over brumeval', { year: 2020 }),
    byTitle('fog over brumeval', { alsoWords: 'it fog over brumeval' }),
    byTitle('fog over brumeval', { by: { number: 7 } }),
  ].map(keyOf);
  expect(new Set(all).size).toBe(4);
  expect(keyOf(byTitle('fog over brumeval'))).toBe(all[0]);
  expect(all.join()).not.toContain('fog');
});
