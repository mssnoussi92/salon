// tools/measure-categories (US-72 PR 1; ADR-0024 §8; PRD US-72 AC13): what it prints, what it writes,
// and what it refuses. The count itself is in packages/core/src/domain/salon/salon.test.ts. Every name
// is invented; the repositories are empty folders with a `.git`.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADULT_KEYWORD_RULES,
  CONTENT_LANGUAGE_RULES,
  foldWords,
  GENRE_RULES,
  MATCH_RULES,
  THEME_RULES,
} from '../packages/core/src/domain/index.ts';
import { NAMES } from '../packages/core/src/domain/salon/names.test-support.ts';
import { main } from './measure-categories.ts';

let folder = '';
let input = '';
let printed = '';

beforeEach(() => {
  folder = mkdtempSync(join(realpathSync(tmpdir()), 'measure-categories-'));
  input = join(folder, 'names.json');
  printed = '';
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((text) => {
      printed += String(text);
      return true;
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

const give = (lists: unknown, file = input): string => {
  writeFileSync(file, typeof lists === 'string' ? lists : JSON.stringify(lists));
  return file;
};
const KINDS = { live: 'live', movie: 'films', series: 'series' } as const;

describe('what it prints', () => {
  it('M1 no word of an input name is in what the tool prints', () => {
    const lists = NAMES.map(({ kind, name }, at) => ({
      kind: KINDS[kind],
      name: at % 2 === 0 ? name : `${name} Zorblax`,
      account: 'Quexill',
      server: 'Murnow',
      items: ['FR - Plimsey', 'Vantor'],
    }));
    expect(main([give(lists), '--unread', join(folder, 'unread.json')])).toBe(0);
    const ours = new Set(
      foldWords(
        JSON.stringify([
          THEME_RULES,
          GENRE_RULES,
          MATCH_RULES,
          CONTENT_LANGUAGE_RULES,
          ADULT_KEYWORD_RULES,
        ]),
      ),
    );
    const words = foldWords(JSON.stringify(lists.map((one) => Object.values(one))));
    const theirs = new Set(words.filter((word) => !ours.has(word) && !/^\d+$/.test(word)));
    // The table has words that no rule knows, so this looks for something.
    for (const word of [
      'zorblax',
      'example',
      'زوربلاكس',
      'quexill',
      'murnow',
      'plimsey',
      'vantor',
    ]) {
      expect(theirs).toContain(word);
    }
    expect(foldWords(printed).filter((word) => theirs.has(word))).toEqual([]);
    expect(printed).toContain('LIVE TV: ');
    expect(printed).toContain('  Sport: ');
  });

  it('takes the simplest list, and says what it could not try', () => {
    const lists = [
      { kind: 'live', name: 'FR | SPORT' },
      { kind: 'films', name: 'FR | ACTION 2026' },
      { kind: 'movie', name: 'EXAMPLE' },
      { kind: 'films', name: 'EXAMPLE' },
      { kind: 'series', name: 'Documentaries' },
    ];
    expect(main([give(lists)])).toBe(0);
    for (const line of [
      'Rules: languages ',
      'The file has 5 entries',
      'FILMS: 2 lists, 0 of them adult',
      '  a language 1 (50.0 %), a theme 1 (50.0 %), a year 1 (50.0 %), a country 0 (0.0 %)',
      '  none of the four 1 (50.0 %)',
      '    its own titles or channels: not tried, the file gives no items',
      '    the account’s other lists: not tried, the file gives no account',
      '    live/fr/sport: 1, 0',
      '    series/unsaid/documentary: 1, 0',
    ]) {
      expect(printed).toContain(line);
    }
    expect(printed).toMatch(/ {2}read in \d+\.\d ms/);
    expect(printed).not.toContain('--unread');
  });

  it('says how a signal did', () => {
    const items = Array.from({ length: 10 }, () => 'FR - Example');
    const lists = [
      { kind: 'films', name: 'FR | Action', items },
      { kind: 'films', name: 'Action', items },
    ];
    expect(main([give(lists)])).toBe(0);
    expect(printed).toContain('titles or channels: would place 1; right in 1 (100.0 %) of the 1 ');
  });

  it('says what is wrong without a word of the file, nor its name', () => {
    const wrong: readonly (readonly [unknown, string])[] = [
      ['[{"kind":"live","name":"Zorblax"', 'the input can’t be read as JSON'],
      ['Zorblax', 'the input can’t be read as JSON'],
      [{ kind: 'live', name: 'Zorblax' }, 'the input is no JSON array'],
      [['Zorblax'], 'entry 1: it is no object'],
      [
        [
          { kind: 'live', name: 'A' },
          { kind: 'Zorblax', name: 'A' },
        ],
        'entry 2: `kind` is',
      ],
      [[{ kind: 'toString', name: 'Zorblax' }], 'entry 1: `kind` is'],
      [[{ kind: 'live', title: 'Zorblax' }], 'entry 1: `name` is'],
      [[{ kind: 'live', name: 'Zorblax', id: 7 }], 'entry 1: `id`, `account` and'],
      [[{ kind: 'live', name: 'Zorblax', items: [7] }], 'entry 1: `items` is'],
    ];
    const file = join(folder, 'Zorblax.json');
    for (const [content, why] of wrong) {
      printed = '';
      expect(main([give(content, file)]), why).toBe(2);
      expect(printed).toContain(`measure-categories: ${why}`);
      expect(printed).not.toMatch(/zorblax/i);
    }
  });
});

describe('the files', () => {
  it('M2 the unread words go to a file, refused inside a git repository', () => {
    const lists = [
      { kind: 'films', name: 'EXAMPLE+' },
      { kind: 'live', name: 'FR | Example Plus' },
    ];
    const unread = join(folder, 'unread.json');
    expect(main([give(lists), '--unread', unread])).toBe(0);
    expect(JSON.parse(readFileSync(unread, 'utf8'))).toEqual({
      lists: [{ kind: 'movie', name: 'EXAMPLE+' }],
      words: [
        { word: 'example', lists: 2 },
        { word: 'plus', lists: 1 },
      ],
    });
    expect(statSync(unread).mode & 0o777).toBe(0o600);
    expect(printed).toContain('For --unread: 1 lists and 2 words that no rule knows');

    // A repository, and a worktree of one, where `.git` is a file: at the top and deep inside.
    const repository = join(folder, 'repository');
    const worktree = join(folder, 'worktree');
    for (const top of [repository, worktree]) mkdirSync(join(top, 'a/b'), { recursive: true });
    mkdirSync(join(repository, '.git'));
    writeFileSync(join(worktree, '.git'), 'gitdir: elsewhere\n');
    symlinkSync(join(repository, 'a'), join(folder, 'link'));
    for (const inside of [repository, join(repository, 'a/b'), worktree, join(folder, 'link')]) {
      printed = '';
      expect(main([input, '--unread', join(inside, 'unread.json')]), inside).toBe(2);
      expect(printed).toBe(
        'measure-categories: the file for --unread is inside a git repository\n',
      );
      expect(statSync(join(inside, 'unread.json'), { throwIfNoEntry: false })).toBeUndefined();

      printed = '';
      expect(main([give(lists, join(inside, 'names.json'))]), inside).toBe(2);
      expect(printed).toBe('measure-categories: the input is inside a git repository\n');
    }
    // A link of its own that leads into one, to a file or to none yet.
    symlinkSync(join(repository, 'names.json'), join(folder, 'names-link.json'));
    expect(main([join(folder, 'names-link.json')])).toBe(2);
    symlinkSync(join(repository, 'none.json'), join(folder, 'none-link.json'));
    expect(main([input, '--unread', join(folder, 'none-link.json')])).toBe(2);
    expect(statSync(join(repository, 'none.json'), { throwIfNoEntry: false })).toBeUndefined();
  });

  it('refuses to write over the input, a file that is not there, and other words', () => {
    give([]);
    expect(main([input, '--unread', input])).toBe(2);
    expect(readFileSync(input, 'utf8')).toBe('[]');
    for (const args of [
      [],
      [input, input],
      [input, '--other'],
      [input, '--unread'],
      [join(folder, 'none.json')],
      [join(folder, 'none/none.json')],
      [folder],
    ]) {
      printed = '';
      expect(main(args), args.join(' ')).toBe(2);
      expect(printed).toMatch(/^measure-categories: .+\n$/);
      expect(printed).not.toContain(folder);
    }
  });
});
