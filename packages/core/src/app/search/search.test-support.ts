// Accounts, categories and hits for the search's tests (CORE-16). Placeholders only (AGENTS.md
// rule 2): provider.example, invented titles. Imported by tests only.
import type { AccountId, CatalogueKind, Category, LangTag } from '../../domain/index.ts';
import type { SearchHit } from '../../ports/index.ts';
import { accountOf } from '../sources/sources.test-support.ts';
import { foundItemOf, type AnsweringAccount, type FoundItem } from './found.ts';

/** Accounts 1 to 3 in the accounts' order. */
export const [A, B, C] = [1, 2, 3].map((n) => accountOf(n).id) as [AccountId, AccountId, AccountId];

export const answering = (
  n: number,
  adultCategoryIds: readonly string[] = [],
): AnsweringAccount => {
  const { id, libraryKey, sourceKey } = accountOf(n);
  return { accountId: id, libraryKey, sourceKey, adultCategoryIds: new Set(adultCategoryIds) };
};

interface HitOptions {
  readonly id?: string;
  readonly rank?: number;
  readonly addedAt?: number;
  readonly langTags?: readonly LangTag[];
  readonly year?: number;
}

/** The IDs count up, so two hits are never one stream by accident. */
let lastId = 0;

export function hit(kind: CatalogueKind, name: string, o: HitOptions = {}): SearchHit {
  const { id = String(++lastId), rank = 0, langTags = [], ...rest } = o;
  return { kind, id, name, title: name, categoryIds: ['7'], langTags, rank, ...rest };
}

/** An account's answer. */
export const answerOf = (n: number, hits: readonly SearchHit[]): FoundItem[] =>
  hits.map((one) => foundItemOf(answering(n), one));

export const category = (kind: CatalogueKind, id: string, adult = false): Category => ({
  kind,
  id,
  name: `Category ${id}`,
  order: 0,
  adult,
  langTags: [],
});
