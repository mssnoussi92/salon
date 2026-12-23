// The export file's format, version 1 (US-41 AC3; 03 §5.4): what makes a file wrong, what is only
// dropped, and the bounds. Placeholders only.
import { describe, expect, it } from 'vitest';
import {
  BACKUP_MAX_ACCOUNTS,
  BACKUP_MAX_RECORDS,
  BACKUP_ROWS,
  BackupFileSchema,
  parseWith,
  type BackupFile,
} from './index.ts';

const LIBRARY = 'xtream:http://provider.example:8080';
const AT = 1_765_130_000_000;

const file = {
  format: 'salon-export',
  schemaVersion: 1,
  exportedAt: '2026-12-07T20:00:00Z',
};
const favourite = {
  itemKey: `${LIBRARY}|movie|12345`,
  kind: 'movie',
  addedAt: AT,
  updatedAt: AT,
  snapshot: { title: 'Example Title' },
};
const position = {
  itemKey: `${LIBRARY}|episode|7`,
  kind: 'episode',
  positionSec: 60,
  watched: false,
  updatedAt: AT,
  snapshot: { title: 'Example Title' },
};
const tick = {
  libraryKey: LIBRARY,
  kind: 'live',
  categoryId: '10',
  visibility: 'hide',
  nameSnapshot: 'example category',
  updatedAt: AT,
};
const account = {
  sourceType: 'xtream',
  nickname: 'Example',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USER', password: 'PASS' },
};

/** The file, then each record with its list's schema, as the import reads them. */
function check(raw: unknown): BackupFile | readonly string[] {
  const parsed = parseWith(BackupFileSchema, raw);
  if (!parsed.ok) return parsed.error;
  const wrong: string[] = [];
  const lists = Object.entries(BACKUP_ROWS).map(([name, schema]) => {
    const rows = parsed.value[name as keyof typeof BACKUP_ROWS].map((row, i) => {
      const one = parseWith(schema, row);
      if (!one.ok) wrong.push(...one.error.map((field) => `${name}.${String(i)}.${field}`));
      return one.ok ? one.value : null;
    });
    return [name, rows.filter((row) => row !== null)];
  });
  return wrong.length > 0
    ? wrong
    : ({ ...parsed.value, ...Object.fromEntries(lists) } as BackupFile);
}
const isFile = (checked: BackupFile | readonly string[]): checked is BackupFile =>
  !Array.isArray(checked);

const read = (parts: object): BackupFile => {
  const checked = check({ ...file, ...parts });
  if (!isFile(checked)) throw new Error(`refused: ${checked.join(', ')}`);
  return checked;
};
const wrong = (parts: object): readonly string[] => {
  const checked = check({ ...file, ...parts });
  return isFile(checked) ? [] : checked;
};

describe('the file', () => {
  it('needs its format, its version and its date; every list may be missing', () => {
    expect(read({})).toEqual({
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: Date.UTC(2026, 11, 7, 20),
      favourites: [],
      progress: [],
      categoryPrefs: [],
      sourcePrefs: [],
      itemPrefs: [],
      settings: {},
      accounts: [],
    });
    expect(wrong({ format: 'other' })).toEqual(['format']);
    expect(wrong({ schemaVersion: 2 })).toEqual(['schemaVersion']);
    for (const exportedAt of [AT, 'yesterday', '2026-99-99T20:00:00Z', '']) {
      expect(wrong({ exportedAt }), String(exportedAt)).toEqual(['exportedAt']);
    }
    expect(wrong({ favourites: {} })).toEqual(['favourites']);
    expect(wrong({ settings: [] })).toEqual(['settings']);
  });

  it('drops fields it does not know, at every level', () => {
    const value = read({
      later: 1,
      favourites: [{ ...favourite, later: 1, snapshot: { ...favourite.snapshot, later: 1 } }],
      accounts: [{ ...account, id: 'x', secrets: { ...account.secrets, later: 'x' } }],
    });
    expect(value).not.toHaveProperty('later');
    expect(value.favourites).toEqual([{ ...favourite, libraryKey: LIBRARY }]);
    expect(value.accounts).toEqual([account]);
  });

  it('leaves out a record marked deleted', () => {
    const value = read({
      favourites: [{ ...favourite, deletedAt: AT }],
      progress: [{ ...position, deletedAt: AT }],
      categoryPrefs: [{ ...tick, deletedAt: AT }],
      sourcePrefs: [{ libraryKey: LIBRARY, updatedAt: AT, deletedAt: AT }],
      itemPrefs: [{ itemKey: favourite.itemKey, updatedAt: AT, deletedAt: AT }],
    });
    expect(value).toMatchObject({ favourites: [], progress: [], categoryPrefs: [] });
    expect(value).toMatchObject({ sourcePrefs: [], itemPrefs: [] });
  });

  it('bounds its lists', () => {
    const accounts = Array.from({ length: BACKUP_MAX_ACCOUNTS + 1 }, () => account);
    expect(wrong({ accounts })).toEqual(['accounts']);
    const itemPrefs = Array.from({ length: BACKUP_MAX_RECORDS + 1 }, () => null);
    expect(wrong({ itemPrefs })).toEqual(['itemPrefs']);
  });
});

describe('what a record can not do without', () => {
  it.each([
    ['no key', { itemKey: undefined }],
    ['a key that is not one', { itemKey: 'movie|1' }],
    ['a key with a login', { itemKey: 'xtream:http://USER:PASS@provider.example:8080|movie|1' }],
    ['an ID that would leave its place in an address', { itemKey: `${LIBRARY}|movie|../x` }],
    ['a very long ID', { itemKey: `${LIBRARY}|movie|${'1'.repeat(65)}` }],
    ['a kind the key does not name', { kind: 'series' }],
    ['a date before 1970', { addedAt: -1 }],
    ['a date after the last one', { updatedAt: 9e15 }],
    ['a date as text', { updatedAt: '2026-12-07' }],
    ['no snapshot', { snapshot: undefined }],
    ['no title', { snapshot: { name: 'Example' } }],
    ['a snapshot that is a list', { snapshot: [] }],
  ])('a favourite with %s', (_, change) => {
    const [path] = wrong({ favourites: [favourite, { ...favourite, ...change }] });
    expect(path).toMatch(/^favourites\.1/);
  });

  it.each([
    ['live', { itemKey: `${LIBRARY}|live|7`, kind: 'live' }],
    ['a negative position', { positionSec: -1 }],
    ['an endless position', { positionSec: Infinity }],
    ['no watched mark', { watched: undefined }],
  ])('a position with %s', (_, change) => {
    expect(wrong({ progress: [{ ...position, ...change }] })[0]).toMatch(/^progress\.0/);
  });

  it('a tick, languages, tracks and an account', () => {
    expect(wrong({ categoryPrefs: [{ ...tick, visibility: 'maybe' }] })).toHaveLength(1);
    expect(wrong({ categoryPrefs: [{ ...tick, categoryId: '' }] })).toHaveLength(1);
    const contentLanguages = { fr: true };
    expect(
      wrong({ sourcePrefs: [{ libraryKey: LIBRARY, contentLanguages, updatedAt: AT }] }).length,
    ).toBeGreaterThan(0);
    const itemPrefs = [{ itemKey: favourite.itemKey, audioTrack: { index: -1 }, updatedAt: AT }];
    expect(wrong({ itemPrefs })).toEqual(['itemPrefs.0.audioTrack.index']);
    expect(wrong({ accounts: [{ ...account, sourceType: 'other' }] })).toEqual([
      'accounts.0.sourceType',
    ]);
  });
});

describe('what only dresses a record is dropped when it is not right', () => {
  it('in a snapshot', () => {
    const snapshot = {
      title: 'Example Title',
      name: 5,
      image: 'javascript:alert(1)',
      backdrop: `http://img.example/${'x'.repeat(2048)}`,
      year: '2020',
      num: Infinity,
      seriesId: '../x',
      durationSec: 0,
      container: 'mkv?x=1',
      categoryIds: ['1', 2, 'x'.repeat(65)],
      langTags: ['fr', 'klingon'],
      adult: 'yes',
    };
    expect(read({ favourites: [{ ...favourite, snapshot }] }).favourites[0]?.snapshot).toEqual({
      title: 'Example Title',
      categoryIds: ['1'],
      langTags: ['fr'],
    });
  });

  it.each([
    'http://USER:PASS@img.example/1.jpg',
    'http://USER@img.example',
    'http:///USER:PASS@img.example/1.jpg',
    'http:\\\\USER:PASS@img.example/1.jpg',
    'http://img.example\\@USER',
    ' http://img.example/1.jpg',
    'http://',
    '//img.example/1.jpg',
    'data:image/png;base64,AAAA',
  ])('a picture at %s', (image) => {
    const snapshot = { title: 'Example Title', image };
    const [kept] = read({ favourites: [{ ...favourite, snapshot }] }).favourites;
    expect(kept?.snapshot).toEqual({ title: 'Example Title' });
  });

  it('keeps everything that is right', () => {
    const snapshot = {
      title: 'Example Title',
      name: 'EN - Example Title (2020) 4K',
      image: 'http://img.example/1.jpg',
      backdrop: 'https://img.example/2.jpg',
      year: 2020,
      num: 7,
      seriesId: '7',
      durationSec: 6000,
      container: 'mkv',
      categoryIds: ['1'],
      langTags: ['fr', 'dub-ar'],
      adult: true,
    };
    const extra = { durationSec: 3000, seriesId: '7', season: 0, episode: 3 };
    const value = read({ progress: [{ ...position, ...extra, snapshot }] });
    expect(value.progress).toEqual([{ ...position, ...extra, snapshot, libraryKey: LIBRARY }]);
  });

  it('a position’s numbers, and an order this build does not know', () => {
    const bad = { durationSec: -5, seriesId: 7, season: 'one', episode: null };
    expect(read({ progress: [{ ...position, ...bad }] }).progress).toEqual([
      { ...position, libraryKey: LIBRARY },
    ]);
    const sort = { movie: 'a-z', series: 'by-mood', other: 'a-z' };
    const [prefs] = read({
      sourcePrefs: [{ libraryKey: LIBRARY, sort, updatedAt: AT }],
    }).sourcePrefs;
    expect(prefs?.sort).toEqual({ movie: 'a-z' });
  });

  it('cuts a text that is too long, never through a character', () => {
    const title = `${'x'.repeat(499)}\u{1f600}\u{1f600}`;
    const [cut] = read({ favourites: [{ ...favourite, snapshot: { title } }] }).favourites;
    expect(cut?.snapshot.title).toBe('x'.repeat(499));
    const [long] = read({
      categoryPrefs: [{ ...tick, nameSnapshot: 'x'.repeat(9000) }],
    }).categoryPrefs;
    expect(long?.nameSnapshot).toHaveLength(500);
  });
});

it('no key of a file reaches a prototype', () => {
  const text = JSON.stringify({ ...file, favourites: [favourite] }).replace(
    /\{/g,
    '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},',
  );
  const checked = check(JSON.parse(text));
  if (!isFile(checked)) throw new Error(checked.join(', '));
  const [first] = checked.favourites;
  expect(first).toEqual({ ...favourite, libraryKey: LIBRARY });
  expect(Object.getPrototypeOf(first)).toBe(Object.prototype);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});
