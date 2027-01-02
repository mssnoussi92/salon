// The index builds' types (CMP-03a; ADR-0011 §1; DESIGN.md beside this file): what the API says,
// what the main thread and the build's worker say to each other, and the parts the module is made of.
import type { BlockList } from 'node:net';
import type { AppError, CatalogueKind, IndexId, SourceSecrets } from '@salon/core/domain';
import type { IndexStatus, LogFields } from '@salon/core/ports';
import type { XtreamConfig } from '@salon/core/sources/xtream';
import type { EndSwitch } from './worker-end.ts';

/**
 * The body of `POST /builds`: what a device gives `CompanionClient.index.ensure`, as it is. Its
 * `config` has passed the source's own parser.
 */
export interface BuildRequest {
  readonly type: 'xtream';
  readonly config: XtreamConfig;
  readonly secrets: SourceSecrets;
}

/** In this order. No percentage: a list's size is known only once it is there. */
export const BUILD_STEPS = ['categories', 'live', 'movie', 'series', 'saving'] as const;
export type BuildStep = (typeof BUILD_STEPS)[number];

/** The worker's share of the memory (QA-15 §8; ADR-0011 §6; bounded-worker.ts). */
export const HEAP_MB = { old: 150, young: 24 } as const;

/**
 * What the API answers: the contract's status (CORE-01e). `builtAt` and `counts` are the last good
 * file's: with them the index can be searched, whatever the state.
 */
export type IndexAnswer = IndexStatus;

export type TitleCounts = Readonly<Record<CatalogueKind, number>>;

/**
 * What the worker starts with (`workerData`). Once it has started, this is the only copy of the
 * login in the process, and it ends with the worker. No other type below has room for one.
 */
export interface BuildInput extends BuildRequest {
  /** `<indexId>.part`, beside the finished files; the main thread renames it, or removes it. */
  readonly partFile: string;
  /** The index in a log line: the first 8 characters of its ID, as in the main thread's own lines. */
  readonly index: string;
  /** The household's own networks, never asked whatever a name resolves to (address.ts). */
  readonly ownNetworks: readonly BlockList[];
  /** Only for the `dev` instance: the mock provider is on this laptop. */
  readonly allowLoopback: boolean;
  /**
   * The last good file's: a kind that had titles and comes back empty fails the build. Absent for
   * a first build, and when that file is a week old (DESIGN.md §9).
   */
  readonly last?: TitleCounts;
}

/** As the worker gets it. */
export interface WorkerInput extends BuildInput {
  /** How it is ended without taking the process with it (worker-end.ts). */
  readonly endSwitch: EndSwitch;
}

export type BuildEnd =
  | (IndexFile & {
      readonly ok: true;
      /** Broken entries, and titles that hold the login: left out. */
      readonly skipped: number;
    })
  | { readonly ok: false; readonly error: AppError };

/** The worker speaks, the main thread listens: to stop a build it ends the worker (DESIGN.md §6). */
export type WorkerMessage = BuildNews | { readonly type: 'end'; readonly end: BuildEnd };

/** What a build says while it runs. */
export type BuildNews =
  | { readonly type: 'step'; readonly step: BuildStep }
  /**
   * The source's own log lines, with the login already masked: only the worker knows it. The main
   * thread writes them, behind the companion's redactor.
   */
  | {
      readonly type: 'log';
      readonly level: 'info' | 'warn';
      readonly message: string;
      readonly fields: LogFields;
    };

export interface RunningBuild {
  /**
   * Settles once the worker has ended, never before; `stopped` after `stop()`. Never rejects. Unless
   * it ended well, the part file is gone by then.
   */
  readonly ended: Promise<BuildEnd | 'stopped'>;
  readonly stop: () => void;
}

/** run-build.ts in the companion; a fake in the tests of the builds. */
export type StartBuild = (input: BuildInput, onStep: (step: BuildStep) => void) => RunningBuild;

/**
 * Why a file gives no index. `unreadable` is the disk's word, the file itself may be good; the other
 * two never get better, and the file can go.
 */
export type FileProblem = 'unreadable' | 'other-format' | 'broken';

/** Why an open index has no titles to give. `replaced`: its file was written again, and is as good. */
export type ReadProblem = FileProblem | 'replaced';

/** Which rules made what a file holds, by their `dataVersion`: RULES in rows.ts is today's. */
export interface RuleVersions {
  /** The clean titles (TITLE_RULES). */
  readonly titles: number;
  /** The categories' language tags (CONTENT_LANGUAGE_RULES). */
  readonly languages: number;
  /** The words of the genres (GENRE_RULES). A file of format 1 has no such list, and doesn't say it. */
  readonly genres: number;
  /** What a list's name says of its titles (THEME_RULES). A file of before US-72's PR 5 has no such. */
  readonly themes: number;
}

/** What is known of a finished file without reading its titles: from its first line. */
export interface IndexFile {
  readonly builtAt: number;
  readonly counts: TitleCounts;
  /** Absent from a file of before CHORE-SEARCH-17: made by older rules, whichever. */
  readonly rules?: RuleVersions | undefined;
  /**
   * When facts of the film database were last put in (CMP-06; fill-file.ts); absent: it holds none.
   * With `builtAt` it says which writing of the file this is, and it is what their age counts from.
   */
  readonly filledAt?: number | undefined;
}

/** The folder of finished files (index-files.ts). Each first line is read once. */
export interface IndexFiles {
  /** The same object until the file is written again, by a build or a filling. */
  get(indexId: IndexId): IndexFile | undefined;
  /**
   * Where a build writes. An empty part is there from now on: one that is found at the start says
   * that its build ended the whole process.
   */
  begin(indexId: IndexId): string;
  /** The part becomes the index's file, in place of the one before. Gives its size in bytes. */
  keep(indexId: IndexId, file: IndexFile): Promise<number>;
  /** A build asked for, a search or a page: the 30 days start again. */
  used(indexId: IndexId): void;
  /**
   * A search could not read it. A damaged file goes. What the disk refuses is only forgotten: the
   * next clean-up finds it again, unless a build has put a new one in its place.
   */
  lost(indexId: IndexId, problem: FileProblem): Promise<void>;
  /** Those that can be read, in no order. */
  all(): readonly (readonly [IndexId, IndexFile])[];
  /**
   * What fill-file.ts wrote beside the index's file takes its place, unless a build has put a newer
   * one there since. Its last use and its age stay as they were.
   */
  fill(indexId: IndexId, filled: Pick<IndexFile, 'builtAt' | 'filledAt'>): Promise<void>;
  /**
   * The film database was taken away: every file that holds some of its facts goes. A device that asks
   * has its index built again.
   */
  forgetFilled(): Promise<void>;
  /**
   * Knows the files it finds, and removes what 30 days, the disk budget or another format rule out,
   * but never the one just built; every part, so never call it while a build writes one; and what a
   * filling left behind. Gives the indexes of those parts.
   */
  sweep(justBuilt?: IndexId): Promise<readonly IndexId[]>;
  count(): number;
}

/** Which providers' servers had their build of the day (server-days.ts). A server is its HMAC. */
export interface ServerDays {
  /** Reads what is kept. Before any other call. */
  open(): void;
  /** How long its day still lasts, in ms; 0: it can have a build. */
  leftOf(server: string): number;
  /** Its day begins now, and is on the disk when this returns. */
  use(server: string): void;
}

/** Nothing was started: the server had its build of the day (`onceADay`). */
export interface DayUsed {
  readonly dayLeftMs: number;
}

/** The module's middle: one build at a time, and the answers (builds.ts, with rules.ts). */
export interface IndexBuilds {
  /** Reads the folder, and cleans it once a day from then on. Before any other call. */
  open(): Promise<void>;
  /**
   * undefined: another account's build runs. Nothing of this request is kept then, nor with
   * {@link DayUsed}, the answer in place of a start when nobody asked for the build (`onceADay`).
   */
  ask(request: BuildRequest, o?: { readonly onceADay: boolean }): IndexAnswer | DayUsed | undefined;
  answerFor(indexId: IndexId): IndexAnswer | undefined;
  /** Resolves once the build is gone. One that is being saved, or isn't there, is left alone. */
  stop(indexId: IndexId): Promise<void>;
  /** How many run: 0 or 1. */
  count(): number;
  /** The companion stops: so does the build, and its part is removed. */
  close(): Promise<void>;
}
