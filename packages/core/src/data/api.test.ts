// Type-level tests of the Data API (CORE-01). `pnpm typecheck` proves them.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { AccountId, Category, ItemSummary, SourceSecrets } from '../domain/index.ts';
import type { ItemKey, ItemPrefs, LibraryKey } from '../domain/index.ts';
import type { PlaybackSource, SourceCapabilities, Unsubscribe } from '../ports/index.ts';
import type {
  CacheRef,
  Cached,
  CatalogueRepository,
  DataClient,
  LibraryRepository,
  Revalidated,
} from './index.ts';

describe('the Data API (03 §3.4.3; ADR-0008)', () => {
  it('serves cached data with its age, and one category per call', () => {
    expectTypeOf<ReturnType<CatalogueRepository['categories']>>().toEqualTypeOf<
      Promise<Cached<Category[]>>
    >();
    expectTypeOf<ReturnType<CatalogueRepository['items']>>().toEqualTypeOf<
      Promise<Cached<ItemSummary[]>>
    >();
    expectTypeOf<CatalogueRepository>().not.toHaveProperty('allItems');
  });

  it('revalidation events say which list changed', () => {
    const event: Revalidated = {
      ref: { store: 'items', kind: 'movie', categoryId: '123' },
      changed: true,
    };
    expect(event.ref.store).toBe('items');
    const missing = { store: 'items', kind: 'movie' } as const;
    // @ts-expect-error: an items event names its category
    const ref: CacheRef = missing;
    expect(ref.store).toBe('items');
    expectTypeOf<ReturnType<CatalogueRepository['onRevalidated']>>().toEqualTypeOf<Unsubscribe>();
  });

  it('secrets go in once, with openSession; stream URLs come back only from resolvePlayback', () => {
    expectTypeOf<
      Parameters<DataClient['openSession']>[0]['secrets']
    >().toEqualTypeOf<SourceSecrets>();
    expectTypeOf<Parameters<DataClient['closeSession']>>().toEqualTypeOf<[AccountId]>();
    expectTypeOf<ReturnType<DataClient['resolvePlayback']>>().toEqualTypeOf<
      Promise<PlaybackSource>
    >();
  });

  it('now/next can be aborted when its rows scroll away (03 §4.3, §6.2)', () => {
    expectTypeOf<Parameters<CatalogueRepository['nowNext']>[1]>().toEqualTypeOf<
      { readonly signal?: AbortSignal } | undefined
    >();
  });

  it('openSession tells the shell what the source can do (FeatureModule.requires.source)', () => {
    expectTypeOf<ReturnType<DataClient['openSession']>>().toEqualTypeOf<
      Promise<SourceCapabilities>
    >();
  });

  it('progress can be removed one by one or cleared; track choices are kept per item', () => {
    expectTypeOf<Parameters<LibraryRepository['removeProgress']>>().toEqualTypeOf<[ItemKey]>();
    expectTypeOf<Parameters<LibraryRepository['clearProgress']>>().toEqualTypeOf<[LibraryKey]>();
    expectTypeOf<ReturnType<LibraryRepository['itemPrefs']>>().toEqualTypeOf<
      Promise<ItemPrefs | undefined>
    >();
  });

  it('the library has no sync methods yet (ADR-0007 §5)', () => {
    expectTypeOf<LibraryRepository>().not.toHaveProperty('changesSince');
    expectTypeOf<LibraryRepository>().not.toHaveProperty('applyRemote');
  });
});
