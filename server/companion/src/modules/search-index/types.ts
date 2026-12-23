// The index builds' types (CMP-03a; ADR-0011 §1; DESIGN.md beside this file): what the API says,
// what the main thread and the build's worker say to each other, and the parts the module is made of.
import type { BlockList } from 'node:net';
import type {
  AppError,
  CatalogueKind,
  ErrorCode,
  IndexId,
  SourceSecrets,
} from '@salon/core/domain';
import type { IndexStatus, LogFields } from '@salon/core/ports';
import type { XtreamConfig } from '@salon/core/sources/xtream';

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

/** The worker's share of the memory (QA-15 §8; ADR-0011 §6), and what V8 makes of it. */
export const HEAP_MB = { old: 150, young: 24 } as const;
export const HEAP_LIMIT_BYTES = (HEAP_MB.old + HEAP_MB.young) * 1024 * 1024;

/**
 * What the API answers: the contract's status and two fields it doesn't have yet (docs/briefs/
 * CMP-03a.md §3). `builtAt` and `counts` are the last good file's: with them the index can be
 * searched, whatever the state.
 */
export interface IndexAnswer extends IndexStatus {
  /** While `building`. */
  readonly step?: BuildStep;
  /** When `failed`; absent when a device stopped the build. */
  readonly error?: ErrorCode;
}

export type TitleCounts = Readonly<Record<CatalogueKind, number>>;

/**
 * What the worker starts with (`workerData`). Once it has started, this is the only copy of the
 * login in the process, and it ends with the worker. No other type below has room for one.
 */
export interface BuildInput extends BuildRequest {
  /** `<indexId>.part`, beside the finished files; the main thread renames it, or removes it. */
  readonly partFile: string;
  /** The household's own networks, never asked whatever a name resolves to (address.ts). */
  readonly ownNetworks: readonly BlockList[];
  /** Only for the `dev` instance: the mock provider is on this laptop. */
  readonly allowLoopback: boolean;
  /** The last good file's: a kind that had titles and comes back empty fails the build. */
  readonly last?: TitleCounts;
}

export type BuildEnd =
  | {
      readonly ok: true;
      readonly builtAt: number;
      readonly counts: TitleCounts;
      /** Broken entries, and titles that hold the login: left out. */
      readonly skipped: number;
    }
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

/** What is known of a finished file without reading its titles: from its first line. */
export interface IndexFile {
  readonly builtAt: number;
  readonly counts: TitleCounts;
}

/** The folder of finished files (index-files.ts). Its first lines are read once, at the start. */
export interface IndexFiles {
  get(indexId: IndexId): IndexFile | undefined;
  partFileOf(indexId: IndexId): string;
  /** The part becomes the index's file, in place of the one before. */
  keep(indexId: IndexId, file: IndexFile): Promise<void>;
  /** A build asked for, a search or a page: the 30 days start again. */
  used(indexId: IndexId): void;
  /** Removes what 30 days, the disk budget or another format rule out; says how many files. */
  sweep(): Promise<number>;
  count(): number;
}

/** The module's middle: one build at a time, and the answers (builds.ts, with rules.ts). */
export interface IndexBuilds {
  /** Throws ApiError 503 `build-running` while another account's build runs. */
  ask(request: BuildRequest): IndexAnswer;
  answerFor(indexId: IndexId): IndexAnswer | undefined;
  stop(indexId: IndexId): void;
  /** The companion stops: so does the build, and its part is removed. */
  close(): Promise<void>;
}
