// Specifications of the index builds (CMP-03a's DESIGN PR; ADR-0011 §1, §6; ADR-0010 §3; US-37 AC3,
// AC4). What the types promise is checked now; each `it.todo` becomes a test of the same name in the
// pull request its section names (DESIGN.md §12), on the mock provider and invented names. The
// identity, the states, the addresses and the rows have theirs already, beside their files.
import type { AppError, CatalogueKind, IndexId } from '@salon/core/domain';
import type { CompanionClient, IndexStatus } from '@salon/core/ports';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { FILE_FORMAT, ITEMS_PER_BLOCK, type FileHeader } from './rows.ts';
import {
  BUILD_STEPS,
  type BuildEnd,
  type BuildInput,
  type BuildRequest,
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
    expectTypeOf<ReturnType<IndexBuilds['ask']>>().toEqualTypeOf<IndexAnswer>();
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
      'format' | 'builtAt' | 'counts' | 'categories' | 'matcher' | 'items'
    >();
    expectTypeOf<Parameters<IndexFiles['partFileOf']>>().toEqualTypeOf<[IndexId]>();
  });

  it('begin with format 1, and a block that is a page of CMP-05 (ADR-0011 §7)', () => {
    expect(FILE_FORMAT).toBe(1);
    expect(ITEMS_PER_BLOCK).toBe(500);
  });

  it('has the steps in the order a build takes them', () => {
    expect(BUILD_STEPS).toEqual(['categories', 'live', 'movie', 'series', 'saving']);
  });
});

describe('PR 1, the file: index-file.ts (DESIGN.md §5)', () => {
  it.todo('F1 the first line alone says when it was built, how many titles, and each category');
  it.todo('F2 an engine opened from a file finds what one made from the same rows finds');
  it.todo('F3 a title is read from its own block, and no other block is opened');
  it.todo('F4 is written beside, mode 0600, and never seen half written under its own name');
  it.todo('F5 another format, a cut file or sizes that do not add up: no index, never a crash');
  it.todo('F6 `tail -n +2 <file> | zcat` reads it to the end');
  it.todo('F7 other words or tags from the same names fail this test until FILE_FORMAT is raised');
});

describe('PR 2, the guard: outbound.ts (DESIGN.md §8)', () => {
  it.todo('G1 connects to the address it checked, though the name gives another one next time');
  it.todo('G2 refuses a name when one of its IPv4 addresses may not be connected to');
  it.todo('G3 refuses an address in the URL, however it is written: decimal, octal, hex, IPv6');
  it.todo('G4 asks for /player_api.php with GET over http or https, and nothing else, ever');
  it.todo('G5 follows 3 redirects at most, each checked like the first URL, its path too');
  it.todo('G6 gives up at 100 MB of text, however small it was on the wire');
  it.todo(
    'G7 gives up after 90 s for a whole list and 10 s for a small answer, trickling or silent',
  );
  it.todo('G8 reads gzip and plain answers, and characters cut between two chunks');
  it.todo('G9 has one connection open at a time, and none once an answer is read');
  it.todo('G10 a refused address looks like an unreachable provider, and no error names it');
  it.todo('G11 reaches the mock provider as `dev`, and never as `prod` or `staging`');
  it.todo(
    'G12 reaches a name with a public IPv4 and any IPv6 address over IPv4; one with only IPv6 is unreachable',
  );
});

describe('PR 3, the build: build.ts, index-worker.ts, run-build.ts (DESIGN.md §6, §9)', () => {
  it.todo('B1 asks for the categories, then one whole list after another, and opens no stream');
  it.todo('B2 does not ask for the list of a kind that has no category, and counts 0');
  it.todo('B3 tells its steps in order, the last one before the file is written');
  it.todo(
    'B4 leaves no host and no login of 8 characters or more in the unzipped file, whatever the panel put in its texts',
  );
  it.todo('B5 leaves out a title that holds the login, and counts it');
  it.todo('B6 gives each category its language tags and the number of its titles');
  it.todo('B7 fails as a whole when one list fails, with that failure, and leaves no part');
  it.todo('B8 answers each failure of the table with its code');
  it.todo('B9 fails when the provider has no title at all: an empty answer replaces no good index');
  it.todo(
    'B10 a catalogue too large for the worker fails that build, and the companion answers on',
  );
  it.todo('B11 refuses to start when its heap could grow past its limit');
  it.todo('B12 stops within a second, in the middle of a list too, and closes its connection');
  it.todo('B13 stops by itself after 5 minutes');
  it.todo('B14 has no environment variable, and what it prints goes nowhere');
  it.todo('B15 masks the login in the lines it sends to the log');
  it.todo('B16 runs from the built bundle, where it is one file of its own');
});

describe('PR 4, the module: builds.ts, index-files.ts, module.ts (DESIGN.md §2, §3, §10, §11)', () => {
  it.todo('M1 202 with the index ID at once, each step while it runs, then ready with its counts');
  it.todo('M2 a second device that asks for the same account joins: the provider is asked once');
  it.todo('M3 another account gets 503 build-running with Retry-After, and nothing of it is kept');
  it.todo('M4 an index of less than 6 h is ready, and the provider is not asked');
  it.todo('M5 a failure is answered for 5 minutes with its code, then the next request builds');
  it.todo('M6 cancel: 204, the state is failed with no error, and the older index is still there');
  it.todo(
    'M7 cancel for an unknown index, a finished one or one being saved: 204, nothing changes',
  );
  it.todo('M8 400 for another source type, a bad address or no login, naming the fields only');
  it.todo('M9 10 requests for a build a minute from one device, the next one is refused');
  it.todo('M10 404 for an index nobody built, and for what is no index ID');
  it.todo('M11 the login and the host are in no file, name, log line, answer or health report');
  it.todo('M12 at the start: finished files are known, parts and other formats are removed');
  it.todo('M13 a file unused for 30 days goes; a build asked for or a search starts them again');
  it.todo('M14 over the disk budget the longest unused goes first, never the one just built');
  it.todo('M15 the companion stops at once during a build, and leaves no part');
  it.todo('M16 a missing folder, budget or key stops the start, naming the variable only');
  it.todo('M17 health counts the finished indexes and the running build');
  it.todo('M18 the capabilities say searchIndex false until there is a search (CMP-03b)');
});
