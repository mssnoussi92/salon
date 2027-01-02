// What the tests of the search share (CMP-03b): finished indexes of a few invented titles.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  itemTitleOf,
  type CatalogueKind,
  type Category,
  type IndexId,
  type ItemSummary,
} from '@salon/core/domain';
import type { SearchRequest } from '@salon/core/ports';
import { fillIndexFile, type FillOrder } from './fill-file.ts';
import { createIndexFileMaker } from './index-file.ts';
import { FORMAT_WITHOUT_FACTS, type FileHeader } from './rows.ts';
import type { IndexFiles } from './types.ts';

export const category = (
  kind: CatalogueKind,
  id: string,
  langTags: Category['langTags'] = [],
): Category => ({ kind, id, name: `${kind} ${id}`, order: 0, adult: false, langTags });

/** A title as a source reads it from this name, in category 1. */
export const item = (
  kind: CatalogueKind,
  id: string,
  name: string,
  more: Partial<ItemSummary> = {},
): ItemSummary => ({
  kind,
  id,
  name,
  ...(kind === 'live' ? { title: name } : itemTitleOf(name)),
  categoryIds: ['1'],
  ...more,
});

/** Puts an index of these titles in the folder, as a build does. */
export async function putIndex(
  files: IndexFiles,
  indexId: IndexId,
  items: readonly ItemSummary[],
  { builtAt = 1_798_000_000_000, categories = [] as readonly Category[] } = {},
): Promise<void> {
  const maker = createIndexFileMaker(categories);
  for (const one of items) maker.add(one.kind as CatalogueKind, one);
  await files.keep(indexId, await maker.write(files.begin(indexId), builtAt));
}

/**
 * The film database goes over an index, as in a stretch: `known` says what it knows of each title.
 * Nothing: the file gets the two lists of the rail all the same.
 */
export async function sortIndex(
  files: IndexFiles,
  dir: string,
  indexId: IndexId,
  known: FillOrder['known'] = () => undefined,
): Promise<void> {
  const end = await fillIndexFile({
    ...{ dir, indexId, known, now: () => Date.now(), signal: new AbortController().signal },
    unbroken: (make) => make(),
  });
  if (end === 'stopped' || !end.ok) throw new Error('sortIndex: the file is not read');
  const { builtAt, written } = end.value;
  if (written !== undefined) await files.fill(indexId, { builtAt, ...written });
}

/** A file's header, and what follows it. */
function takenApart(path: string): { header: FileHeader; content: Buffer } {
  const bytes = readFileSync(path);
  const end = bytes.indexOf('\n');
  const header = JSON.parse(bytes.toString('utf8', 0, end)) as FileHeader;
  return { header, content: bytes.subarray(end + 1) };
}

const putTogether = (path: string, header: object, ...content: Buffer[]): void => {
  writeFileSync(path, Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`), ...content]));
};

const sumOf = (sizes: readonly number[]): number => sizes.reduce((all, size) => all + size, 0);

/** A list beside the facts, two bytes a title, in the order of the rows. Undefined: it has none. */
export function pairsIn(path: string, name: string): readonly number[] | undefined {
  const { header, content } = takenApart(path);
  const lists = Object.entries(header.facts ?? {});
  const place = lists.findIndex(([list]) => list === name);
  if (place < 0) return undefined;
  const from = sumOf([...header.matcher, ...lists.slice(0, place).map(([, size]) => size)]);
  const list = gunzipSync(content.subarray(from, from + (lists[place]?.[1] ?? 0)));
  return Array.from({ length: list.length / 2 }, (_, row) => list.readUInt16LE(row * 2));
}

/** The file with a list that a later release puts beside the facts. */
export function withList(path: string, name: string, list: Uint8Array): void {
  const { header, content } = takenApart(path);
  const facts = header.facts ?? {};
  const at = sumOf([...header.matcher, ...Object.values(facts)]);
  const member = gzipSync(list);
  const later = { ...header, facts: { ...facts, [name]: member.byteLength } };
  putTogether(path, later, content.subarray(0, at), member, content.subarray(at));
}

/** The file without these lists beside the facts, as a release that doesn't know them leaves it. */
export function withoutLists(path: string, names: readonly string[]): void {
  const { header, content } = takenApart(path);
  let at = sumOf(header.matcher);
  const kept = [content.subarray(0, at)];
  const facts: Record<string, number> = {};
  for (const [name, size] of Object.entries(header.facts ?? {})) {
    if (!names.includes(name)) {
      facts[name] = size;
      kept.push(content.subarray(at, at + size));
    }
    at += size;
  }
  putTogether(path, { ...header, facts }, ...kept, content.subarray(at));
}

/**
 * The file without the day of the film database's facts in it: a companion where that is off takes the
 * others away, and one where it is on would write them again.
 */
export function withoutFilledAt(path: string): void {
  const { header, content } = takenApart(path);
  const { filledAt, ...others } = header;
  if (filledAt === undefined) throw new Error('withoutFilledAt: it says none');
  putTogether(path, others, content);
}

/** The file without the rules that made it, as before CHORE-SEARCH-17: whole otherwise. */
export function withoutRules(path: string): void {
  const { header, content } = takenApart(path);
  const { rules, ...others } = header;
  if (rules === undefined) throw new Error('withoutRules: it says none');
  putTogether(path, others, content);
}

/** The file as the release before US-72's PR 5 left it: rules that say nothing of a list's name. */
export function withoutThemes(path: string): void {
  const { header, content } = takenApart(path);
  const { themes, ...rules } = header.rules ?? {};
  if (themes === undefined) throw new Error('withoutThemes: it says none');
  putTogether(path, { ...header, rules }, content);
}

/**
 * The file as the release before the facts left it, staging's own: format 1, and rules that say
 * nothing of the genres. index-format.test.ts holds it to what that release wrote (F7).
 */
export function asFormat1(path: string): void {
  const { header, content } = takenApart(path);
  const { rules, facts, ...others } = header;
  if (rules === undefined || facts === undefined) throw new Error('asFormat1: it is no format 2');
  const { titles, languages } = rules;
  const from = sumOf(header.matcher);
  const to = from + sumOf(Object.values(facts));
  const old = { ...others, format: FORMAT_WITHOUT_FACTS, rules: { titles, languages } };
  putTogether(path, old, content.subarray(0, from), content.subarray(to));
}

/** A search in every kind that hides nothing. */
export const searchFor = (q: string, more: Partial<SearchRequest> = {}): SearchRequest => ({
  q,
  kinds: ['live', 'movie', 'series'],
  excludeCategoryIds: {},
  includeAdultItems: false,
  limitPerKind: 50,
  ...more,
});
