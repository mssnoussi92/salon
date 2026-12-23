// A category that the byte guard refused, read from the account's index on the companion (CMP-05;
// ADR-0004 §7; ADR-0011 §7; US-26 AC5). The CatalogueRepository asks for it once the provider's
// answer passed the profile's `maxCategoryBytes`, and on each visit while the oversize marker lasts.
//
// - The whole category at once, page after page, because the grid sorts, filters and walks a whole
//   list. Never more titles than the guard lets through itself (AGENTS.md rule 5): the first page
//   tells how many there are.
// - undefined means that the refusal stands, and the screen says what it says today: no index is
//   known for the account (no request is sent then), the companion has none or doesn't answer, or
//   the category is too long. Nothing here asks for a build.
// - The index can be older than the category: the list is as the index has it. When a new build takes
//   over between two pages, a title they both have counts once.
// - On the raw transport, not the RequestScheduler: that one holds the provider's four places.
// The pages have `source.invalid` where the account's host was: it is put back here. Logs carry
// codes, the kind, the category's ID and counts.
import {
  fail,
  splitSourceKey,
  toAppError,
  type CatalogueKind,
  type IndexId,
  type ItemSummary,
  type OperationId,
  type SourceKey,
} from '../domain/index.ts';
import {
  MB,
  type CategoryItemsPage,
  type CompanionClient,
  type HttpTransport,
  type LogFields,
  type Logger,
  type SourceCallOpts,
} from '../ports/index.ts';
import { SOURCE_HOST, withOwnHost } from '../search/source-host.ts';

const OP: OperationId = 'load-category';
/** The most that the companion gives: what it keeps together in the file (ADR-0011 §7). */
const PAGE_ITEMS = 500;
const PAGES_AT_ONCE = 4;
const PAGE_TIMEOUT_MS = 10_000;
/** A page is 110 to 200 KB. */
const MAX_PAGE_BYTES = 2 * MB;
/** What a provider's answer has for each film (ADR-0004 §7): the guard's limit, in titles. */
const BYTES_PER_TITLE = 340;

/** Where an account's index is: the companion, and the index's ID there (`Account.indexRef`). */
export interface IndexPlace {
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web. */
  readonly baseUrl: string;
  readonly indexId: IndexId;
}

/** A refused category's titles, or undefined: the refusal stands. */
export type ListRefused = (
  kind: CatalogueKind,
  categoryId: string,
  o: Pick<SourceCallOpts, 'signal'>,
) => Promise<ItemSummary[] | undefined>;

export interface IndexPagesDeps {
  /** The raw transport. */
  readonly http: Pick<HttpTransport, 'send'>;
  /** The account's index as it is known now. */
  readonly place: () => IndexPlace | undefined;
  readonly sourceKey: SourceKey;
  /** The profile's `limits.maxCategoryBytes`. */
  readonly maxCategoryBytes: number;
  readonly log: Pick<Logger, 'info'>;
}

/**
 * The companion is ours and of this build, so its answer is only told apart from another server's
 * page: a schema would cost more of the first download than all of this file.
 */
function isPage(body: unknown): body is CategoryItemsPage {
  const { items, total } = Object(body) as Partial<Record<keyof CategoryItemsPage, unknown>>;
  return Array.isArray(items) && Number.isSafeInteger(total);
}

/** `CompanionClient.index.items`. COMPANION_UNAVAILABLE for an answer that is no page. */
export function createIndexItems(
  http: Pick<HttpTransport, 'send'>,
  baseUrl: string,
): CompanionClient['index']['items'] {
  return async (indexId, kind, categoryId, { offset, limit }, signal) => {
    const category = `${kind}/${encodeURIComponent(categoryId)}`;
    const response = await http.send({
      url: `${baseUrl}/index/${indexId}/categories/${category}/items?offset=${offset}&limit=${limit}`,
      timeoutMs: PAGE_TIMEOUT_MS,
      maxBytes: MAX_PAGE_BYTES,
      retry: 'never',
      endpoint: 'index-items',
      op: OP,
      ...(signal === undefined ? {} : { signal }),
    });
    const { status: httpStatus } = response;
    const text = await response.text();
    const page: unknown = httpStatus === 200 ? JSON.parse(text) : undefined;
    if (!isPage(page)) throw fail('COMPANION_UNAVAILABLE', OP, { httpStatus });
    return page;
  };
}

export function createIndexPages(deps: IndexPagesDeps): ListRefused {
  const { http, log } = deps;
  const maxTitles = Math.floor(deps.maxCategoryBytes / BYTES_PER_TITLE);
  const host = splitSourceKey(deps.sourceKey)?.host ?? SOURCE_HOST;

  return async (kind, categoryId, { signal }) => {
    const place = deps.place();
    if (place === undefined) return undefined;
    const itemsOf = createIndexItems(http, place.baseUrl);
    const pageAt = (offset: number): Promise<CategoryItemsPage> =>
      itemsOf(place.indexId, kind, categoryId, { offset, limit: PAGE_ITEMS }, signal);
    /** `titles`: it was read. Only `total`: it isn't there, or is too long. `code`: no answer. */
    const say = (fields: LogFields): void => {
      const message = 'a category too large was asked of the index';
      log.info(message, { kind, id: categoryId, ...fields });
    };
    try {
      const first = await pageAt(0);
      const { total } = first;
      if (total === 0 || total > maxTitles) {
        say({ total });
        return undefined;
      }
      const pages = [first];
      const offsets: number[] = [];
      for (let offset = PAGE_ITEMS; offset < total; offset += PAGE_ITEMS) offsets.push(offset);
      while (offsets.length > 0) {
        pages.push(...(await Promise.all(offsets.splice(0, PAGES_AT_ONCE).map(pageAt))));
      }
      const titles = new Map<string, ItemSummary>();
      for (const { items } of pages) {
        for (const item of items) titles.set(item.id, withOwnHost(item, host));
      }
      say({ total, titles: titles.size });
      return [...titles.values()];
    } catch (caught) {
      if (signal?.aborted !== true) {
        const { code, httpStatus = null } = toAppError(caught, OP);
        say({ code, httpStatus });
      }
      return undefined;
    }
  };
}
