// What the tests of the search share (CMP-03b): finished indexes of a few invented titles.
import { readFileSync, writeFileSync } from 'node:fs';
import {
  itemTitleOf,
  type CatalogueKind,
  type Category,
  type IndexId,
  type ItemSummary,
} from '@salon/core/domain';
import type { SearchRequest } from '@salon/core/ports';
import { createIndexFileMaker } from './index-file.ts';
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
  const maker = createIndexFileMaker();
  for (const one of items) maker.add(one.kind as CatalogueKind, one);
  await files.keep(indexId, await maker.write(files.begin(indexId), builtAt, categories));
}

/** The file as a release before rules were written in it left it, staging's own: whole otherwise. */
export function withoutRules(path: string): void {
  const bytes = readFileSync(path);
  const end = bytes.indexOf('\n');
  const { rules, ...header } = JSON.parse(bytes.toString('utf8', 0, end)) as Record<
    string,
    unknown
  >;
  if (rules === undefined) throw new Error('withoutRules: it says none');
  writeFileSync(path, Buffer.concat([Buffer.from(JSON.stringify(header)), bytes.subarray(end)]));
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
