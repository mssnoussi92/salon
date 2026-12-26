// What the types of the index builds promise (CMP-03a; ADR-0011 §1, §6; ADR-0010 §3; US-37 AC3, AC4).
// The specifications are tests beside their files. DESIGN.md §13: F1 to F9 (index-file, format), G1 to
// G12 (outbound), B1 to B17 (build, run-build), M1 to M21 (module, builds, rules, index-files, and the
// companion's config). §12: R1 to R12 (residents), S1 to S16 (search, module). The facts of format 2
// (US-64; core/app/smart/DESIGN.md §3): N1 to N8 (index-file, module, format, rules, build). Its route
// (§5 there): P1 to P8 (titles, module, bench); CMP-05's pages have a P1 to P8 of their own.
import type { AppError, CatalogueKind, IndexId } from '@salon/core/domain';
import type { CompanionClient, IndexStatus } from '@salon/core/ports';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { FILE_FORMAT, ITEMS_PER_BLOCK, type FileHeader } from './rows.ts';
import {
  BUILD_STEPS,
  type BuildEnd,
  type BuildInput,
  type BuildRequest,
  type DayUsed,
  type IndexAnswer,
  type IndexBuilds,
  type IndexFiles,
  type RunningBuild,
  type StartBuild,
  type TitleCounts,
  type WorkerMessage,
} from './types.ts';

describe('the types (DESIGN.md §2, §5, §6)', () => {
  it('answer what the contract says, and take the account it sends', () => {
    expectTypeOf<IndexAnswer>().toExtend<IndexStatus>();
    expectTypeOf<ReturnType<IndexBuilds['ask']>>().toEqualTypeOf<
      IndexAnswer | DayUsed | undefined
    >();
    expectTypeOf<BuildRequest>().toExtend<Parameters<CompanionClient['index']['ensure']>[0]>();
    expectTypeOf<TitleCounts>().toEqualTypeOf<Readonly<Record<CatalogueKind, number>>>();
  });

  it('let the login into the worker and nothing out of it but steps, log lines and the end', () => {
    expectTypeOf<BuildInput>().toExtend<BuildRequest>();
    expectTypeOf<Parameters<StartBuild>[0]>().toEqualTypeOf<BuildInput>();
    expectTypeOf<WorkerMessage['type']>().toEqualTypeOf<'step' | 'log' | 'end'>();
    expectTypeOf<Extract<BuildEnd, { ok: false }>['error']>().toEqualTypeOf<AppError>();
    expectTypeOf<RunningBuild['ended']>().resolves.toEqualTypeOf<BuildEnd | 'stopped'>();
  });

  it('give a file no place for an account, and a file is found by its index ID alone', () => {
    expectTypeOf<keyof FileHeader>().toEqualTypeOf<
      | 'format'
      | ('builtAt' | 'filledAt' | 'rules' | 'counts')
      | ('categories' | 'matcher' | 'facts' | 'items')
    >();
    expectTypeOf<Parameters<IndexFiles['begin']>>().toEqualTypeOf<[IndexId]>();
  });

  it('are at format 2, and a block is a page of CMP-05 (ADR-0011 §7)', () => {
    expect(FILE_FORMAT).toBe(2);
    expect(ITEMS_PER_BLOCK).toBe(500);
  });

  it('has the steps in the order a build takes them', () => {
    expect(BUILD_STEPS).toEqual(['categories', 'live', 'movie', 'series', 'saving']);
  });
});
