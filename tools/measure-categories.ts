// tools/measure-categories: how much of real category names Salon's rules read (US-72 PR 1; ADR-0024
// §8). For the orchestrator, on the owner's computer, over a private file:
//
//   node tools/measure-categories.ts <file> [--unread <file>]
//
// It prints numbers and our own rules' phrases, never a word of a name, not in an error either: what
// is wrong is said by its place in the file. `--unread` writes what no rule knew to a file of its own,
// for the one person who may read it. Both files must be outside every git repository, so that no name
// is ever committed (AGENTS.md rules 1 and 2).
//
// The input is a JSON array, one entry a list. The kind and the name are enough, and a name then counts
// once; the rest is for the servers of each entry and the two signals that count voices (`MeasuredList`):
//   { "kind": "live" | "films" | "series", "name": "…",
//     "id": "…", "account": "…", "server": "…", "items": ["…"] }
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
// By its path: a script of the root has no dependency on a package, and needs no install for it.
import {
  CATALOGUE_KINDS,
  measureReading,
  readCategory,
  unreadIn,
  type CatalogueKind,
  type MeasuredList,
  type ReadingReport,
  type SignalCount,
} from '../packages/core/src/domain/index.ts';

const USAGE = 'usage: node tools/measure-categories.ts <file> [--unread <file>]';

/** Its message is ours, without a word of the input: `main` prints it. */
class Refusal extends Error {}

/** The core's own words, and those a person writes. */
const KIND_OF: Readonly<Record<string, CatalogueKind>> = {
  live: 'live',
  movie: 'movie',
  movies: 'movie',
  film: 'movie',
  films: 'movie',
  series: 'series',
};

/** Where a file is, or would be: its links followed. A link to nothing is refused, not followed. */
function locate(file: string): string {
  const path = resolve(file);
  if (existsSync(path)) return realpathSync(path);
  if (lstatSync(path, { throwIfNoEntry: false }) !== undefined || !existsSync(dirname(path))) {
    throw new Refusal('there is no such file or folder');
  }
  return join(realpathSync(dirname(path)), basename(path));
}

/** In a repository, or in one of its worktrees, where `.git` is a file. Ignored files too. */
function isInRepository(path: string): boolean {
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    if (existsSync(join(folder, '.git'))) return true;
    if (folder === dirname(folder)) return false;
  }
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

function listOf(entry: unknown, at: number): MeasuredList {
  const wrong = (what: string) => new Refusal(`entry ${String(at + 1)}: ${what}`);
  if (typeof entry !== 'object' || entry === null) throw wrong('it is no object');
  const { kind: said, name, id, account, server, items } = entry as Record<string, unknown>;
  const kind = isText(said) && Object.hasOwn(KIND_OF, said) ? KIND_OF[said] : undefined;
  if (kind === undefined) throw wrong('`kind` is live, films or series');
  if (!isText(name)) throw wrong('`name` is a text');
  if (![id, account, server].every((value) => value === undefined || isText(value))) {
    throw wrong('`id`, `account` and `server` are texts');
  }
  if (items !== undefined && !isTexts(items)) throw wrong('`items` is a list of texts');
  return { kind, name, id, account, server, items } as MeasuredList;
}

function read(path: string): readonly MeasuredList[] {
  let entries: unknown;
  try {
    entries = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // The parser's own message quotes the file.
    throw new Refusal('the input can’t be read as JSON');
  }
  if (!Array.isArray(entries)) throw new Refusal('the input is no JSON array');
  return entries.map(listOf);
}

const TITLES: Readonly<Record<CatalogueKind, string>> = {
  live: 'LIVE TV',
  movie: 'FILMS',
  series: 'SERIES',
};
const LARGEST = 12;

const share = (part: number, whole: number): string =>
  `${String(part)} (${whole === 0 ? '0' : ((100 * part) / whole).toFixed(1)} %)`;

function signalLine(name: string, needs: string, count: SignalCount): string {
  const { given, tried, right, wouldPlace } = count;
  return given === 0
    ? `    ${name}: not tried, the file gives no ${needs}`
    : `    ${name}: would place ${String(wouldPlace)}; right in ${share(right, tried)} of the ${String(tried)} whose name says it`;
}

/** What is printed: numbers and our own words. `ms`: the time to read the names of each kind. */
function reportLines(
  { rules, kinds, entries, phrases }: ReadingReport,
  ms: Readonly<Record<CatalogueKind, number>>,
  given: number,
): readonly string[] {
  const lines = [
    `Rules: languages ${String(rules.languages)}, themes ${String(rules.themes)}`,
    `The file has ${String(given)} entries; the same list counts once`,
  ];
  for (const kind of CATALOGUE_KINDS) {
    const count = kinds[kind];
    const of = (part: number): string => share(part, count.lists - count.adult);
    lines.push(
      '',
      `${TITLES[kind]}: ${String(count.lists)} lists, ${String(count.adult)} of them adult and in no other number`,
      `  a language ${of(count.both + count.language)}, a theme ${of(count.both + count.theme)}, a year ${of(count.year)}, a country ${of(count.country)}`,
      `  a language and a theme ${of(count.both)}, a language alone ${of(count.language)}, a theme alone ${of(count.theme)}, neither ${of(count.neither)}`,
      `  none of the four ${of(count.nothing)}`,
      `  no language, so for a signal to place: ${of(count.theme + count.neither)}`,
      signalLine('the Arabic letters of its name', 'such name', count.signals.letters),
      signalLine('its own titles or channels', 'items', count.signals.items),
      signalLine('the account’s other lists', 'account', count.signals.account),
      `  the ${String(LARGEST)} largest entries: lists, servers (0: not said)`,
      ...entries
        .filter(({ id }) => id.startsWith(`${kind}/`))
        .slice(0, LARGEST)
        .map(({ id, lists, servers }) => `    ${id}: ${String(lists)}, ${String(servers)}`),
      `  read in ${ms[kind].toFixed(1)} ms`,
    );
  }
  const read = Object.entries(phrases).sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1));
  lines.push('', 'Our phrases, and in how many lists each was read:');
  lines.push(...read.map(([phrase, count]) => `  ${phrase}: ${String(count)}`));
  return lines;
}

function timeOf(lists: readonly MeasuredList[], kind: CatalogueKind): number {
  const names = lists.filter((list) => list.kind === kind).map(({ name }) => name);
  const start = performance.now();
  for (const name of names) readCategory(name, kind);
  return performance.now() - start;
}

function run(args: readonly string[]): readonly string[] {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { unread: { type: 'string' } },
    });
  } catch {
    throw new Refusal(USAGE);
  }
  const [file, ...more] = parsed.positionals;
  if (file === undefined || more.length > 0) throw new Refusal(USAGE);
  const input = locate(file);
  const output = parsed.values.unread === undefined ? undefined : locate(parsed.values.unread);
  if (isInRepository(input)) throw new Refusal('the input is inside a git repository');
  if (output !== undefined && isInRepository(output)) {
    throw new Refusal('the file for --unread is inside a git repository');
  }
  if (output === input) throw new Refusal('--unread would write over the input');

  const lists = read(input);
  const ms = {
    live: timeOf(lists, 'live'),
    movie: timeOf(lists, 'movie'),
    series: timeOf(lists, 'series'),
  };
  const lines = reportLines(measureReading(lists, new Date().getFullYear()), ms, lists.length);
  if (output === undefined) return lines;
  const unread = unreadIn(lists);
  writeFileSync(output, `${JSON.stringify(unread, null, 1)}\n`, { mode: 0o600 });
  return [
    ...lines,
    '',
    `For --unread: ${String(unread.lists.length)} lists and ${String(unread.words.length)} words that no rule knows`,
  ];
}

/** The command line. Returns the exit code: 0 counted, 2 refused. */
export function main(args: readonly string[]): number {
  try {
    process.stdout.write(`${run(args).join('\n')}\n`);
    return 0;
  } catch (error) {
    // Node's own messages name files and quote what they hold.
    const why = error instanceof Refusal ? error.message : 'it failed';
    process.stderr.write(`measure-categories: ${why}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
