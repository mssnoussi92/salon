// Copies of films and series in several accounts, for the tests of the cards (CORE-20). Placeholders
// only (AGENTS.md rule 2): provider1.example, invented titles. Imported by tests only.
import {
  fail,
  itemKeyOf,
  itemTitleOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Episode,
  type ErrorCode,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
} from '../../../domain/index.ts';
import type { LoadOpts } from '../../../data/index.ts';
import type { CatalogueService } from '../../catalogue.ts';
import { accountOf } from '../sources.test-support.ts';
import type { AccountCatalogues, AccountItem, TitleKind } from '../types.ts';
import { createCardJoin, keyCopies } from './join.ts';
import type { TitleCard } from './types.ts';

/** Accounts 1 to 3, in the accounts' order, each on a server of its own. */
export const [A, B, C] = [1, 2, 3].map((n) => accountOf(n).id) as [AccountId, AccountId, AccountId];

const libraryOf = (n: number): LibraryKey =>
  libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: `provider${String(n)}.example`,
      port: 8080,
    }),
  );

interface CopyOptions extends Partial<Omit<ItemSummary, 'kind' | 'name'>> {
  readonly kind?: TitleKind;
  /** The tags of its category. */
  readonly tags?: readonly LangTag[];
  /** The server's number, when it isn't the account's: two accounts on one server. */
  readonly server?: number;
}

/** The IDs count up, so two copies are never one stream by accident. */
let lastId = 0;

/** Account `n`'s copy of a film (or of a series), as its list gives it: with its clean title. */
export function copy(n: number, name: string, o: CopyOptions = {}): AccountItem {
  const { kind = 'movie', tags = [], id = String(++lastId), server = n, year, ...rest } = o;
  const libraryKey = libraryOf(server);
  return {
    accountId: accountOf(n).id,
    libraryKey,
    itemKey: itemKeyOf(libraryKey, kind, id),
    langHint: tags,
    item: { kind, id, name, ...itemTitleOf(name, year), categoryIds: ['7'], ...rest },
  };
}

/** The cards of the accounts' lists, each given whole. */
export function cardsOf(...lists: readonly (readonly AccountItem[])[]): readonly TitleCard[] {
  const join = createCardJoin();
  for (const list of lists) {
    join.add(keyCopies(list));
    join.endAccount();
  }
  return join.cards();
}

/** Each card by the raw names of its copies. */
export const namesOf = (cards: readonly TitleCard[]): string[][] =>
  cards.map(({ sources }) => sources.map(({ item }) => item.name));

/** The one card of `copies`, all of one title. */
export function cardOf(first: AccountItem, ...others: readonly AccountItem[]): TitleCard {
  return { key: 'card', sources: [first, ...others] };
}

/** Season 2's episode `number` of a series: its ID is the series', then `0`, then its number. */
export const episodeOf = ({ item }: AccountItem, number: number, season = 2): Episode => ({
  id: `${item.id}${season === 2 ? '' : String(season)}0${String(number)}`,
  seriesId: item.id,
  season,
  number,
  container: 'mkv',
});

/** What was asked of the accounts' series, in order. */
interface Asked extends LoadOpts {
  readonly accountId: AccountId;
  readonly seriesId: string;
  readonly maxAgeMs?: number;
}

/**
 * The accounts' series lists, as `AccountCatalogues` gives them; a series that the test didn't list is
 * a request that failed. No cache: `asked` has every question, with its lane.
 */
export function fakeSeriesLists() {
  const lists = new Map<string, readonly Episode[] | ErrorCode>();
  const asked: Asked[] = [];
  const held = new Map<string, Promise<void>>();
  const keyOf = (accountId: AccountId, seriesId: string): string => `${accountId}|${seriesId}`;
  const catalogues: Pick<AccountCatalogues, 'of'> = {
    of: (accountId) =>
      ({
        async seriesDetail(seriesId: string, o: LoadOpts & { readonly maxAgeMs?: number } = {}) {
          asked.push({ accountId, seriesId, ...o });
          const aborted = new Promise<never>((_, reject) => {
            const leave = (): void => reject(fail('UNKNOWN', 'load-detail'));
            if (o.signal?.aborted === true) leave();
            else o.signal?.addEventListener('abort', leave, { once: true });
          });
          await Promise.race([held.get(keyOf(accountId, seriesId)), aborted]);
          const found = lists.get(keyOf(accountId, seriesId)) ?? 'PROVIDER_DOWN';
          if (typeof found === 'string') throw fail(found, 'load-detail');
          const data = { id: seriesId, seasons: [], episodes: found, fetchedAt: 1 };
          return { data, fetchedAt: 1, stale: false, origin: 'cache' as const };
        },
      }) as unknown as CatalogueService,
  };
  return {
    catalogues,
    asked,
    /** Season 2 of a series: the episodes of these numbers. */
    has(series: AccountItem, ...numbers: readonly number[]): void {
      const episodes = numbers.map((number) => episodeOf(series, number));
      lists.set(keyOf(series.accountId, series.item.id), episodes);
    },
    fails(series: AccountItem, code: ErrorCode): void {
      lists.set(keyOf(series.accountId, series.item.id), code);
    },
    /** The series' list doesn't answer from now on, until the function it gives is called. */
    hold({ accountId, item }: AccountItem): () => void {
      let go = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        go = resolve;
      });
      held.set(keyOf(accountId, item.id), gate);
      return () => go();
    },
  };
}
