// Type-level tests of what @salon/core/app gives ui and features (CORE-01). `pnpm typecheck` proves them.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CatalogueRepository } from '../data/index.ts';
import { derived as portsDerived, writable as portsWritable } from '../ports/index.ts';
import {
  derived,
  writable,
  type CacheRef,
  type Cached,
  type CatalogueService,
  type LoadOpts,
  type Revalidated,
} from './index.ts';

describe('@salon/core/app', () => {
  it('re-exports the store helpers that live in ports', () => {
    expect(writable).toBe(portsWritable);
    expect(derived).toBe(portsDerived);
  });

  it('gives screen models the catalogue and its view types, never clear() or the DataClient', () => {
    expectTypeOf<CatalogueService['items']>().toEqualTypeOf<CatalogueRepository['items']>();
    expectTypeOf<CatalogueService['onRevalidated']>().toEqualTypeOf<
      CatalogueRepository['onRevalidated']
    >();
    expectTypeOf<CatalogueService>().not.toHaveProperty('clear');
    expectTypeOf<CatalogueService>().not.toHaveProperty('searchCached');
    expectTypeOf<Revalidated['ref']>().toEqualTypeOf<CacheRef>();
    expectTypeOf<Cached<number>['stale']>().toEqualTypeOf<boolean>();
    expectTypeOf<LoadOpts['signal']>().toEqualTypeOf<AbortSignal | undefined>();
  });
});
