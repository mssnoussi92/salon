// What Sources lists on a page (US-71 AC6; 05 §4.11.7). Placeholders only.
import { appError, itemKeyOf, type ItemSummary } from '@salon/core/domain';
import type { AccountSearch, SourceCandidate } from '@salon/core/app';
import { expect, it } from 'vitest';
import { sourceRows } from './page-sources.ts';
import { ACCOUNT, chosenFilm, OTHER } from './test-support.tsx';

const candidate = (
  account: typeof ACCOUNT,
  item: ItemSummary,
  level: SourceCandidate['level'] = 'exact',
): SourceCandidate => ({
  accountId: account.id,
  item,
  itemKey: itemKeyOf(account.libraryKey, 'movie', item.id),
  level,
  langHint: [],
});
const film = (id: string, name: string) => chosenFilm(id, { name });
const open = candidate(ACCOUNT, film('1', 'Film (2021)'));
const found = (account: typeof ACCOUNT, ...of: readonly SourceCandidate[]): AccountSearch => ({
  state: 'found',
  accountId: account.id,
  candidates: of,
});

it('one copy in each account: the accounts alone', () => {
  expect(
    sourceRows(open, [found(OTHER, candidate(OTHER, film('1', 'Film (2021)')))]),
  ).toMatchObject([
    { kind: 'open', accountId: ACCOUNT.id, name: null },
    { kind: 'copy', accountId: OTHER.id, name: null, label: null },
  ]);
});

it('several copies of one account: each by its own name, right under the one that is open', () => {
  const rows = sourceRows(open, [
    found(ACCOUNT, candidate(ACCOUNT, film('2', 'Film 4K (2021)'))),
    found(OTHER, candidate(OTHER, film('3', 'Film'), 'differs')),
  ]);
  expect(rows).toMatchObject([
    { kind: 'open', name: 'Film (2021)' },
    { kind: 'copy', accountId: ACCOUNT.id, name: 'Film 4K (2021)', label: null },
    // Not a sure match: named, and it says why.
    { kind: 'copy', accountId: OTHER.id, name: 'Film', label: 'version' },
  ]);
});

it('an account without a copy says why in a word', () => {
  const accountId = OTHER.id;
  const words = (
    [
      { state: 'waiting', accountId },
      { state: 'looking', accountId },
      { state: 'not-found', accountId },
      { state: 'not-found', accountId, partly: true },
      { state: 'too-large', accountId },
      { state: 'failed', accountId, error: appError('PROVIDER_DOWN', 'load-category') },
      { state: 'skipped', accountId, why: 'expired' },
      { state: 'skipped', accountId, why: 'no-secrets' },
    ] satisfies readonly AccountSearch[]
  ).map((search) => sourceRows(open, [search])[1]);
  expect(words.map((row) => (row?.kind === 'account' ? row.word : null))).toEqual([
    'looking',
    'looking',
    'not-found',
    'partly',
    'too-large',
    'no-answer',
    'expired',
    'login-missing',
  ]);
});
