// The search index's calls to the companion (CORE-01e, CORE-16; ADR-0011 §1, §2; 03 §3.4.8, §4.4,
// §6.2): ask for a build, ask how it goes, stop it, search, and read the titles that meet a filter
// (US-64). When to call them is core/app/search's to say, and core/app/smart's. `items` is the data
// worker's (CMP-05: core/data/index-pages.ts). `shelves` is the rail's of films and series (US-74).
//
// - None is ever retried here. A search and a page of titles have 3 s, the others 10 s, and an actor's
//   titles 12 (US-75): the home server may have to ask the film database who that is. `ensure` can
//   be asked again at any time: the companion joins a build that runs, and answers `ready` when the
//   index is fresh.
// - Every refusal, no answer and an answer that isn't an index's: COMPANION_UNAVAILABLE, with
//   `httpStatus` when something answered. A device that knows it is offline says DEVICE_OFFLINE.
// - With `retryAfterMs`, the refusal means "later", not "not there": on `ensure`, a 503 while
//   another account's build runs. A 409 is `ensure`'s alone: the provider's server had its build of the
//   day, and `retryAfterMs` is what is left of it (`onceADay`). A 404 on `status` and `search`: nobody
//   has built that index, or it is gone. On `titles` and `shelves` it may also be there without what a
//   filter asks (a file of format 1). A 503 on `titles` with a `person` is the film database's.
// - `ensure` sends the account's login. Nothing here logs, and an error names fields, never values.
import type { Result } from '../../domain/index.ts';
import type { CompanionClient, IndexStatus } from '../../ports/index.ts';
import {
  IndexStatusSchema,
  parseWith,
  SearchResultsSchema,
  ShelvesSchema,
  TitlesPageSchema,
} from '../../schemas/index.ts';
import {
  createAsking,
  FILM_DATABASE_TIMEOUT_MS,
  type AskingDeps,
  type Guards,
  type Parse,
  type Question,
} from './asking.ts';

/** A status is about 200 B. */
const BUILDS = { timeoutMs: 10_000, maxBytes: 16_000 } as const;
/**
 * The companion's answer is under 50 KB (ADR-0011 §2), but for one title that is larger alone: a page
 * of titles has it all the same. After 3 s the opened categories answer a search, and a smart category
 * goes on without the account.
 */
const SEARCH = { timeoutMs: 3_000, maxBytes: 256 * 1024 } as const;
/** As a page of titles, and the time that the actors' calls have. */
const WITH_PERSON = { ...SEARCH, timeoutMs: FILM_DATABASE_TIMEOUT_MS } as const;

export type IndexCallsDeps = AskingDeps;

/** `CompanionClient.index` (core/ports) but `items`. */
export type IndexCalls = Omit<CompanionClient['index'], 'items'>;

const statusOf = (body: unknown): Result<IndexStatus, readonly string[]> =>
  parseWith(IndexStatusSchema, body);

export function createIndexCalls(deps: IndexCallsDeps): IndexCalls {
  const { post, get, ask, read } = createAsking(deps);

  /** A question to one index, that its signal can take back. */
  async function askIndex<T>(
    question: Question,
    signal: AbortSignal | undefined,
    parse: Parse<T>,
    guards: Guards = SEARCH,
  ): Promise<T> {
    return read(await ask({ ...question, ...(signal && { signal }) }, guards), parse);
  }

  return {
    async ensure({ type, config, secrets, onceADay }) {
      const source = { type, config, secrets, ...(onceADay === undefined ? {} : { onceADay }) };
      const question = post('/index/builds', source, 'index-ensure');
      return read(await ask(question, BUILDS), statusOf);
    },
    async status(indexId) {
      return read(await ask(get(`/index/${indexId}`, 'index-status'), BUILDS), statusOf);
    },
    async cancel(indexId) {
      await ask(post(`/index/builds/${indexId}/cancel`, {}, 'index-cancel'), BUILDS);
    },
    search: (indexId, request, signal) =>
      askIndex(post(`/index/${indexId}/search`, request, 'index-search'), signal, (body) =>
        parseWith(SearchResultsSchema, body),
      ),
    titles: (indexId, request, signal) =>
      askIndex(
        post(`/index/${indexId}/titles`, request, 'index-titles'),
        signal,
        (body) => parseWith(TitlesPageSchema, body),
        request.where?.person === undefined ? SEARCH : WITH_PERSON,
      ),
    shelves: (indexId, request, signal) =>
      askIndex(post(`/index/${indexId}/shelves`, request, 'index-shelves'), signal, (body) =>
        parseWith(ShelvesSchema, body),
      ),
  };
}
