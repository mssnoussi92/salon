// The indexes as the other-sources finder knows them (CORE-21). The question's patience is
// index-search.ts's, tested with Search (search-service.test.ts); how the finder uses the answers is in
// ../sources/finder.by-title.test.ts.
import { describe, expect, it } from 'vitest';
import { NOW, RecordingLogger, testClock } from '../../data/catalogue.test-support.ts';
import { fail, type Account, type IndexId } from '../../domain/index.ts';
import type { SearchRequest, SearchResults, ServerCapabilities } from '../../ports/index.ts';
import { DOES_NOT_SEARCH, id, indexOf, SEARCHES } from './account-indexes.test-support.ts';
import { createTitleIndex } from './title-index.ts';

const REQUEST: SearchRequest = {
  ...{ q: 'larkhollow', kinds: ['movie'], excludeCategoryIds: {} },
  ...{ includeAdultItems: false, limitPerKind: 50 },
};
const NOTHING: SearchResults = { scope: 'full', groups: {} };

function setup(capabilities: ServerCapabilities | null = SEARCHES) {
  const refs = new Map<string, NonNullable<Account['indexRef']>>([
    [id(1), { indexId: indexOf(1), builtAt: NOW }],
  ]);
  const said = { capabilities, status: 0 };
  const asked: IndexId[] = [];
  /** Runs while the companion answers. */
  let meanwhile = (): void => undefined;
  const index = createTitleIndex({
    index: {
      async search(indexId) {
        asked.push(indexId);
        await Promise.resolve();
        meanwhile();
        if (said.status === 0) return NOTHING;
        throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus: said.status });
      },
    },
    capabilities: { get: () => said.capabilities },
    account: (account) => {
      const indexRef = refs.get(account);
      return indexRef === undefined ? undefined : { indexRef };
    },
    forget: (account) => refs.delete(account),
    clock: testClock(),
    log: new RecordingLogger(),
  });
  return {
    ...{ index, refs, said, asked },
    during(run: () => void): void {
      meanwhile = run;
    },
    ask: (n: number) => index.search(id(n), REQUEST, new AbortController().signal),
  };
}

describe('createTitleIndex', () => {
  it('knows an account’s index once a companion that searches has answered', async () => {
    const t = setup(null);
    expect(t.index.refOf(id(1))).toBeNull();
    expect(await t.ask(1)).toBe('no-index');
    t.said.capabilities = DOES_NOT_SEARCH;
    expect(t.index.refOf(id(1))).toBeNull();
    t.said.capabilities = SEARCHES;
    expect(t.index.refOf(id(1))).toEqual({ indexId: indexOf(1), builtAt: NOW });
    expect(await t.ask(1)).toEqual(NOTHING);
    expect(t.asked).toEqual([indexOf(1)]);
  });

  it('an account that has none is not asked', async () => {
    const t = setup();
    expect(t.index.refOf(id(2))).toBeNull();
    expect(await t.ask(2)).toBe('no-index');
    expect(t.asked).toEqual([]);
  });

  it('an index that is gone is forgotten, unless another has been built meanwhile', async () => {
    const t = setup();
    t.said.status = 404;
    const next = { indexId: indexOf(7), builtAt: NOW };
    t.during(() => t.refs.set(id(1), next));
    expect(await t.ask(1)).toBe('no-index');
    expect(t.index.refOf(id(1))).toEqual(next);
    t.during(() => undefined);
    expect(await t.ask(1)).toBe('no-index');
    expect(t.index.refOf(id(1))).toBeNull();
  });
});
