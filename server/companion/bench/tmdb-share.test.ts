// The measure of what TMDB recognises (tmdb-share.ts), as the server gets it: the step that
// infra/bin/tmdb-share.sh builds (--dry-run, in a copy of infra/), run here with its folders turned to
// a temporary one and stand-ins for the container's own commands. The index files and the answers are
// made by the companion's code. Every title is invented, and none of their words may be printed.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  itemTitleOf,
  type Category,
  type IndexId,
  type ItemSummary,
  type SmartKind,
} from '@salon/core/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { yearByte } from '../src/modules/search-index/facts.ts';
import { fillIndexFile, type Filling } from '../src/modules/search-index/fill-file.ts';
import {
  createIndexFileMaker,
  fillFileOf,
  indexFileOf,
} from '../src/modules/search-index/index-file.ts';
import { openTmdbCache } from '../src/modules/tmdb/cache.ts';
import { tmdbFolder } from '../src/modules/tmdb/folder.ts';
import type { Said, TmdbFacts } from '../src/modules/tmdb/look-up.ts';
import { questionsOf } from '../src/modules/tmdb/question.ts';
import { withFirstRule } from '../src/modules/tmdb/tmdb.test-support.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const A = 'a1'.repeat(16) as IndexId;
const B = 'b2'.repeat(16) as IndexId;
const KEY = 'stand-in.for-a.key';
const COMEDY = 0b100;

/** `Brumeval Quabe`: words, so that no number of a title can be taken for a count. */
const nameOf = (word: string, at: number): string =>
  `${word} Qu${'abcdefghij'.charAt(Math.floor(at / 10))}${'abcdefghij'.charAt(at % 10)}x`;

const LISTS = [
  { id: 'fr', name: 'FR | Zorblax', langTags: ['fr'] },
  { id: 'comedy', name: 'FR | Comédies', langTags: ['fr'] },
  { id: 'ar', name: 'AR | Zorblax', langTags: ['ar'] },
  { id: 'en', name: 'EN | Zorblax', langTags: ['en'] },
  { id: 'none', name: 'Zorblax', langTags: [] },
  { id: 'adult', name: 'Zorblax', langTags: [], adult: true },
] as const;
const CATEGORIES: readonly Category[] = (['movie', 'series'] as const).flatMap((kind) =>
  LISTS.map((list, order) => ({ adult: false, ...list, kind, order })),
);

let ids = 0;
function titles(
  count: number,
  word: string,
  list: (typeof LISTS)[number]['id'],
  more: Partial<ItemSummary> = {},
  { kind = 'movie', year = ' (2021)' }: { readonly kind?: SmartKind; readonly year?: string } = {},
): ItemSummary[] {
  return Array.from({ length: count }, (_, at) => {
    const name = `${nameOf(word, at)}${year}`;
    const { tmdbId } = more;
    ids += 1;
    return {
      ...{ kind, id: String(ids), name, ...itemTitleOf(name), categoryIds: [list] },
      ...more,
      ...(tmdbId === undefined ? {} : { tmdbId: tmdbId + at }),
    };
  });
}

/** What TMDB says of twenty series each: the language, and two countries as the cache keeps them. */
const MADE: Readonly<Record<string, readonly [language: string, countries: readonly string[]]>> = {
  Sandmoor: ['ar', ['EG', 'SA']],
  Dunecrest: ['ar', ['TN', 'FR']],
  Saltpan: ['ar', ['MA', 'LB']],
  Reedfen: ['ar', []],
  Kiteley: ['ko', ['KR']],
};

/** Of 2021 in its list, and of 2022 for TMDB, which finds them by their numbers. */
const NEXT_YEAR = 'Kiteley';

const FULL = { rating: 7, genre: 'Comedy' };
const inA = (): ItemSummary[] => [
  ...titles(40, 'Brumeval', 'fr'),
  ...titles(20, 'Nullwick', 'fr'),
  ...titles(30, 'زوربلاكس', 'ar'),
  ...titles(20, 'Undatum', 'none', {}, { year: '' }),
  ...titles(50, 'Larkhollow', 'comedy', FULL),
  ...titles(20, 'Brumeval Nombre', 'none', { tmdbId: 5000 }),
  ...titles(30, 'Nullwick Nombre', 'none', { tmdbId: 6000 }),
  ...titles(5, 'Mothwing', 'en'),
  ...titles(10, 'Velvetine', 'adult'),
  ...titles(20, 'Fogmarch', 'none', {}, { kind: 'series' }),
  ...titles(20, 'Brumeval', 'en', {}, { kind: 'series' }),
  ...titles(1, 'Nullwick', 'en', {}, { kind: 'series' }),
  ...Object.keys(MADE).flatMap((word) =>
    titles(20, word, 'ar', word === NEXT_YEAR ? { tmdbId: 7000 } : {}, { kind: 'series' }),
  ),
];
/** The same films under a list that says more, and nothing of them is missing. */
const inB = (): ItemSummary[] => titles(40, 'Brumeval', 'comedy', FULL);

const LOG = [
  { why: 'hour', titles: 270, asked: 110, matched: 60, left: 5, title: 'Brumeval', failed: 0 },
  { why: 'Brumeval', titles: 'Nullwick', asked: 20 },
].map((line) => JSON.stringify({ msg: 'film database stretch ended', index: A, ...line }));

const STUBS = {
  hostname: 'echo salon',
  journalctl: `printf '%s\\n' '{"msg":"film database stretch ended by Brumeval","why":"done"}' 'Brumeval' ${LOG.map((line) => `'${line}'`).join(' ')}`,
  // `runuser -u salon-staging -- …`: who runs the tests is no root.
  runuser: 'shift 3; exec "$@"',
};

let base: string;
let state: string;
let payload: string;
const indexes = (): string => join(state, 'index');
const answers = (): string => tmdbFolder({ index: { dir: indexes() } as never }).cacheFile;

async function putIndex(indexId: IndexId, items: readonly ItemSummary[]): Promise<void> {
  const maker = createIndexFileMaker(CATEGORIES);
  for (const item of items) maker.add(item.kind as SmartKind, item);
  await maker.write(indexFileOf(indexes(), indexId), Date.now());
}

/** As a stretch does it: the answers saved, then what is sure put into the file. */
async function askAbout(indexId: IndexId): Promise<void> {
  const cache = await openTmdbCache(answers(), Date.now);
  const factsOf = (name: string): TmdbFacts => {
    const [word = ''] = name.split(' ');
    const [language, countries] = MADE[word] ?? ['en', []];
    const year = yearByte(word === NEXT_YEAR ? 2022 : 2021);
    return {
      ...{ genres: COMEDY, year, rating: 7000, votes: 5_000 },
      ...{ language, countries, tmdbId: 0, imdbId: 0 },
    };
  };
  const filling: Filling = { genres: COMEDY, years: yearByte(2021), ratings: 70 };
  const end = await fillIndexFile({
    ...{ dir: indexes(), indexId, now: Date.now, signal: new AbortController().signal },
    unbroken: (make) => make(),
    known: ({ item, categoryTags, isAdult }) => {
      const questions = questionsOf(item, categoryTags);
      const [word = ''] = item.name.split(' ');
      const isSure = word === 'Brumeval' || Object.hasOwn(MADE, word);
      if (isAdult || !(isSure || word === 'Nullwick')) return undefined;
      // By the number, and then by the name when that finds nothing.
      for (const question of isSure ? questions.slice(0, 1) : questions) {
        cache.set(question, isSure ? factsOf(item.name) : null);
      }
      return isSure ? filling : undefined;
    },
  });
  if (end === 'stopped' || !end.ok || end.value.written === undefined)
    throw new Error('not filled');
  renameSync(fillFileOf(indexes(), indexId), indexFileOf(indexes(), indexId));
  await cache.save();
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-share-'));
  const repo = join(base, 'repo');
  cpSync(join(REPO, 'infra'), join(repo, 'infra'), {
    recursive: true,
    filter: (path) => !/\/(out|transcripts|local\.env)$/.test(path),
  });
  cpSync(join(repo, 'infra/local.env.example'), join(repo, 'infra/local.env'));
  for (const folder of ['server', 'packages']) symlinkSync(join(REPO, folder), join(repo, folder));
  mkdirSync(join(base, 'bin'));
  for (const [name, text] of Object.entries(STUBS)) {
    writeFileSync(join(base, 'bin', name), `#!/usr/bin/env bash\n${text}\n`);
    chmodSync(join(base, 'bin', name), 0o755);
  }
  const { stdout, stderr } = spawnSync(join(repo, 'infra/bin/tmdb-share.sh'), ['--dry-run'], {
    encoding: 'utf8',
  });
  const path = /payload: infra\/(\S+)/.exec(stdout)?.[1];
  if (path === undefined || !stdout.includes('nothing sent')) throw new Error(stdout + stderr);
  payload = readFileSync(join(repo, 'infra', path), 'utf8');
}, 60_000);
afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

async function prepare(): Promise<void> {
  state = mkdtempSync(join(base, 'state-'));
  mkdirSync(indexes());
  mkdirSync(dirname(answers()));
  await putIndex(A, inA());
  await putIndex(B, inB());
  await askAbout(A);
  writeFileSync(`${answers()}.part`, 'a save that goes on');
  writeFileSync(join(state, 'tmdb.token'), KEY);
}

function runStep({ freeMb = 900 } = {}) {
  const memory = join(state, 'meminfo');
  writeFileSync(memory, `MemTotal: 9 kB\nMemAvailable:   ${String(freeMb * 1024)} kB\n`);
  const path = [join(base, 'bin'), dirname(process.execPath), process.env['PATH']].join(':');
  const text = payload
    .replace(/export PATH=\S+ HOME=\/root/, `export PATH='${path}' HOME='${base}'`)
    .replaceAll('/var/lib/salon/staging/', `${state}/`)
    .replaceAll('/proc/meminfo', memory);
  const file = join(state, 'step.sh');
  writeFileSync(file, text);
  const { status, stdout, stderr } = spawnSync('bash', [file], { encoding: 'utf8' });
  return { status, stdout, all: stdout + stderr };
}

/** The numbers of a row, in a table by its place: films, series, copies of films, of series. */
function row(output: string, table: number, name: string): string[] {
  const lines = output.split('\n== ')[table + 3]?.split('\n') ?? [];
  const line = lines.find((one) => one.startsWith(name.padEnd(20)));
  return line?.slice(20).trim().split(/\s+/) ?? [];
}

const PRIVATE =
  /brumeval|nullwick|larkhollow|undatum|mothwing|velvetine|fogmarch|sandmoor|dunecrest|saltpan|reedfen|kiteley|nombre|zorblax|زوربلاكس|qu[a-j]{2}x|a1a1|b2b2|stand-in|\.rows/i;

describe('the measure of what TMDB recognises', () => {
  const filesNow = () =>
    [indexes(), dirname(answers())].flatMap((dir) =>
      readdirSync(dir).map((name) => {
        const path = join(dir, name);
        return [name, statSync(path).mtimeMs, readFileSync(path).toString('base64')];
      }),
    );
  let run: ReturnType<typeof runStep>;
  let before: ReturnType<typeof filesNow>;
  let after: ReturnType<typeof filesNow>;
  beforeAll(async () => {
    await prepare();
    before = filesNow();
    run = runStep();
    after = filesNow();
    if (process.env['SHOW_SAMPLE'] !== undefined) process.stdout.write(run.all);
  }, 60_000);

  it('counts titles once, and says what each was', () => {
    const { status, stdout, all } = run;
    expect(status, all).toBe(0);
    // titles, year and genre, asked, sure, their share, nothing sure, waiting, complete, cannot
    expect(row(stdout, 0, 'all')).toEqual(
      ['220', '90', '110', '60', '55%', '50', '40', '50', '20'], // 215 films, 35 waiting
    );
    expect(row(stdout, 0, 'French mark')).toEqual([
      '110',
      '90',
      '60',
      '40',
      '67%',
      '20',
      '0',
      '50',
      '0',
    ]);
    expect(row(stdout, 0, 'Arabic mark')).toEqual(['30', '0', '0', '0', '-', '0', '30', '0', '0']);
    expect(row(stdout, 0, 'Arabic letters')).toEqual(row(stdout, 0, 'Arabic mark'));
    expect(row(stdout, 0, 'no year known')).toEqual([
      '20',
      '0',
      '0',
      '0',
      '-',
      '0',
      '0',
      '0',
      '20',
    ]);
    expect(row(stdout, 0, 'with a TMDB number').slice(0, 6)).toEqual([
      '50',
      '0',
      '50',
      '20',
      '40%',
      '30',
    ]);
    // The copy in the comedies takes 40 films out of the theme "others".
    expect(row(stdout, 0, 'theme "others"')[0]).toBe('130');
    expect(row(stdout, 1, 'no mark')).toEqual(['20', '0', '0', '0', '-', '0', '20', '0', '0']);
    expect(stdout).toContain('is wrong is then looked for by its name');
    // What TMDB put into the first file isn't the provider's; its answers are the second's copies' too.
    expect(row(stdout, 2, 'all').slice(0, 4)).toEqual(['260', '90', '150', '100']);
    expect(row(stdout, 2, 'theme "others"')[0]).toBe('170');
    expect(stdout).toContain(
      "provider's TMDB numbers: confirmed 20, not confirmed 30, not asked 0",
    );
    expect(stdout).toContain('from the provider 0, from TMDB alone 20, no genre though asked 50');
    expect(stdout).toContain('copies left out as adult: 10');
  });

  it('says where the titles were made, TMDB’s word and the lists’ apart (CMP-08, K14)', () => {
    const { stdout } = run;
    const made = (table: number, name: string) => row(stdout, table, name);
    // titles, by TMDB, by the lists: 60 of an English film, 70 of a list `FR`, under 10 of one `EN`.
    expect(made(4, 'English')).toEqual(['70', '60', '<10']);
    expect(made(4, 'French')).toEqual(['70', '0', '70']);
    expect(made(4, 'Arabic')).toEqual(['30', '0', '30']);
    expect(made(4, '- no country said')).toEqual(['30', '0', '30']);
    expect(made(4, 'not said')).toEqual(['50', '0', '50']);
    expect(made(6, 'Arabic')).toEqual(['80', '80', '0']);
    expect(made(6, '- Egyptian')).toEqual(['20', '20', '0']);
    expect(made(6, '- Tunisian')).toEqual(['20', '20', '0']);
    expect(made(6, '- Syrian, Lebanese')).toEqual(['20', '20', '0']);
    expect(made(6, '- other Arab')).toEqual(['20', '20', '0']);
    expect(made(6, '- Khaliji')).toEqual(['0', '0', '0']);
    expect(made(6, '- no country said')).toEqual(['20', '20', '0']);
    expect(made(6, 'Asian')).toEqual(['20', '20', '0']);
    // What the rules of ADR-0024 §1.1 did, so that they can be judged.
    expect(stdout).toContain('beside another Arab one, so not under Khaliji 20\n');
    expect(stdout).toContain(
      'beside one outside the Arab world 20, a region beside an Arab country of no region 20\n',
    );
  });

  it('says of which year they are, in each group (K14)', () => {
    // all, Arabic, French, English, Turkish, Asian, Indian, Spanish, other, not said
    expect(row(run.stdout, 5, '2021')).toEqual(
      ['200', '30', '70', '70', '0', '0', '0', '0', '0', '30'], // 195 films
    );
    expect(row(run.stdout, 5, 'not known').slice(0, 2)).toEqual(['20', '0']);
    expect(run.stdout).toContain(
      'who says the year: the title 200, TMDB 0, the name of a list 0, nobody 20\n',
    );
  });

  it('counts the films of the year beside, and those that the first rule let through (K6)', async () => {
    const said = "confirmed, of the year before or after the title's:";
    const none = `${said} 0, of these to be asked once more 0\n`;
    expect(run.stdout.split(none)).toHaveLength(3);
    expect(run.stdout.split(`${said} 20, of these to be asked once more 0\n`)).toHaveLength(3);
    await prepare();
    writeFileSync(answers(), withFirstRule(readFileSync(answers())));
    const { stdout } = runStep();
    expect(stdout.split(none)).toHaveLength(3);
    expect(stdout.split(`${said} 20, of these to be asked once more 20\n`)).toHaveLength(3);
  }, 60_000);

  it('counts the titles that have only a name apart (K19)', async () => {
    expect(row(run.stdout, 8, 'all')).toEqual(
      ['20', '0', '0', '-', '0', '0', '0', '0', '0', '20'], // in a list without a language
    );
    await prepare();
    const bare = { year: '' } as const;
    const series = { kind: 'series', year: '' } as const;
    const found = titles(20, 'Sandmoor', 'ar', {}, bare);
    const [disagrees, several] = [
      titles(30, 'Fogmarch', 'ar', {}, bare),
      titles(40, 'Mothwing', 'fr', {}, bare),
    ];
    const none = titles(10, 'Nullwick', 'ar', { tmdbId: 9000 }, bare);
    // The same film in a list that it can't be of: one title, which another copy knows.
    const elsewhere = titles(20, 'Sandmoor', 'fr', {}, bare);
    await putIndex(B, [
      ...[...found, ...elsewhere, ...disagrees, ...several, ...none],
      ...titles(50, 'Kiteley', 'ar', {}, bare),
      // One word that tells something.
      ...titles(60, 'x', 'ar', {}, bare),
      // A number that nobody asked about yet may still say which film it is.
      ...titles(70, 'Reedfen', 'ar', { tmdbId: 8000 }, bare),
      ...titles(20, 'مسلسل الملح', 'ar', {}, series).map((one, at) => ({
        ...one,
        title: `${one.title} الموسم ${String(1 + (at % 2))}`,
      })),
    ]);
    const cache = await openTmdbCache(answers(), Date.now);
    const made = { genres: 0, year: 90, rating: 0, votes: 0, tmdbId: 1, imdbId: 0 };
    const ofFilm = (language: string, countries: readonly string[]) => ({
      ...{ ...made, language, countries },
    });
    const listed = { said: { groups: ['ar' as const], places: [], notIn: [] }, years: 0 };
    const sayOf = (all: readonly ItemSummary[], said: Said): void => {
      for (const one of all) {
        for (const question of questionsOf(one, [one.categoryIds[0] as 'ar'], listed)) {
          cache.set(question, 'number' in question.by ? null : said);
        }
      }
    };
    sayOf(found, ofFilm('ar', ['EG']));
    sayOf(elsewhere, ofFilm('ar', ['EG']));
    sayOf(disagrees, ofFilm('en', []));
    sayOf(several, 'several');
    sayOf(none, null);
    await cache.save();
    const { stdout, all } = runStep();
    // titles, asked, sure, their share, disagrees, several, none, waiting, short name, no list
    expect(row(stdout, 8, 'all')).toEqual([
      '230',
      '100',
      '20',
      '20%',
      '30',
      '40',
      '10',
      '50',
      '60',
      '20',
    ]);
    expect(row(stdout, 8, 'of an Arabic list')).toEqual([
      '170',
      '60',
      '20',
      '33%',
      '30',
      '0',
      '10',
      '50',
      '60',
      '0',
    ]);
    expect(stdout).toContain('sure, in Arabic, and with an Arab country: 20\n');
    expect(stdout).toContain('disagrees, of an Arabic list and in Latin letters: 30\n');
    expect(row(stdout, 9, 'all')).toEqual(['20', '0', '0', '-', '0', '0', '0', '20', '0', '0']);
    expect(all).not.toMatch(PRIVATE);
  }, 60_000);

  it('prints no group under 10, and no word of a title, a list, an index or the log', () => {
    const { stdout, all } = run;
    expect(row(stdout, 0, 'English mark')).toEqual(['<10']);
    expect(stdout).toContain('hour: titles 270, asked 110, matched 60, left <10\n');
    expect(stdout).toContain('another reason: asked 20\n');
    expect(all).not.toMatch(PRIVATE);
    expect(all).not.toContain(state);
  });

  it('gives no share, and no exact sum, that would tell how many a group under 10 has', () => {
    // 20 sure and 1 not: 95 % would say "1".
    expect(row(run.stdout, 1, 'English mark').slice(2, 6)).toEqual(['30', '20', '-', '<10']);
  });

  it('changes no file, not even the part of a save that goes on', () => {
    expect(before.map(([name]) => name)).toContain('titles.bin.part');
    expect(after).toEqual(before);
  });

  it('leaves a broken index out, and stops at broken answers instead of calling them "never asked"', async () => {
    await prepare();
    // Its first block of 500 is good, and its last one isn't.
    await putIndex(B, Array.from({ length: 6 }, () => titles(100, 'Mothwing', 'none')).flat());
    const index = readFileSync(indexFileOf(indexes(), B));
    index.writeUInt8(index.readUInt8(index.length - 6) ^ 1, index.length - 6);
    writeFileSync(indexFileOf(indexes(), B), index);
    const { status, stdout } = runStep();
    expect(status).toBe(0);
    expect(row(stdout, 2, 'all')[0]).toBe('220');
    expect(stdout).toContain('left out (broken, or too old): <10');

    const bytes = readFileSync(answers());
    bytes.writeUInt8(bytes.readUInt8(40) ^ 1, 40);
    writeFileSync(answers(), bytes);
    const broken = runStep();
    expect(broken.status).toBe(1);
    expect(broken.all).toContain('no answer of the cache belongs to a title');
    expect(broken.all).not.toMatch(PRIVATE);
    expect(readFileSync(answers()).equals(bytes)).toBe(true);
  }, 60_000);

  it('does not start without memory, nor where Node lets it write', () => {
    expect(runStep({ freeMb: 300 }).status).toBe(3);
    const program = join(base, 'repo/infra/out/tmdb-share/program.mjs');
    const free = spawnSync(process.execPath, [program, indexes(), answers()], { encoding: 'utf8' });
    expect(free.status).toBe(1);
    expect(free.stderr).toContain('it starts only when Node forbids it to write');
  });
});
