// The film database beside the indexes (CMP-06; US-73; ADR-0024 §9), as the index module has it: its
// passes when SALON_TMDB is 1, and nothing left of it when it isn't.
import type { Clock, Logger } from '@salon/core/ports';
import type { CompanionConfig } from '../../config.ts';
import type { TmdbKey } from '../../tmdb-key.ts';
import type { IndexFiles, RunningBuild, StartBuild } from '../search-index/types.ts';
import { dropOldAnswers } from './cache.ts';
import { tmdbFolder } from './folder.ts';
import { createPasses, type Passes } from './passes.ts';
import { createStartStretch, type StartStretch } from './run-stretch.ts';

export interface FilmDatabaseDeps {
  readonly config: Pick<CompanionConfig, 'index'>;
  /** Undefined: SALON_TMDB is off. */
  readonly key: TmdbKey | undefined;
  /** This release's About names TMDB, as its terms ask: else nothing is asked (tmdb-notice.ts). */
  readonly hasNotice: boolean;
  readonly files: IndexFiles;
  readonly clock: Clock;
  readonly log: Pick<Logger, 'info' | 'warn'>;
  readonly startStretch?: StartStretch;
}

export type FilmDatabase = Omit<Passes, 'open'> & { readonly open: () => Promise<void> };

export function createFilmDatabase(deps: FilmDatabaseDeps): FilmDatabase {
  const { config, hasNotice, files, clock, log } = deps;
  const { startStretch = createStartStretch({ clock, files }) } = deps;
  const folder = tmdbFolder(config);
  if (deps.key === undefined) {
    const done = Promise.resolve();
    return {
      /** Taken away, or never there: what came from it goes. */
      async open() {
        try {
          await folder.remove();
          await files.forgetFilled();
        } catch {
          // It starts all the same: the phone's transfer needs no disk. The next start tries again.
          log.warn('the film database is off, and something of it is still on the disk');
        }
      },
      pause: () => done,
      resume: () => undefined,
      close: () => done,
    };
  }
  const key = hasNotice ? deps.key : { ...deps.key, read: () => undefined };
  const { cacheFile, hasCache } = folder;
  const { dir } = config.index;
  const passes = createPasses({
    ...{ clock, key, dir, cacheFile, hasCache, files, startStretch, log },
    dropOldAnswers: () => dropOldAnswers(cacheFile, () => clock.now()),
  });
  return {
    ...passes,
    open() {
      folder.make();
      passes.open();
      return Promise.resolve();
    },
  };
}

/** A build that starts once the film database has given the machine back. */
export function startAfterPause(
  startBuild: StartBuild,
  pause: () => Promise<void>,
  forget: (partFile: string) => Promise<void>,
): StartBuild {
  return (input, onStep) => {
    let build: RunningBuild | undefined;
    let isStopped = false;
    const ended = pause().then(async () => {
      if (isStopped) {
        await forget(input.partFile);
        return 'stopped' as const;
      }
      build = startBuild(input, onStep);
      return build.ended;
    });
    return {
      ended,
      stop() {
        isStopped = true;
        build?.stop();
      },
    };
  };
}
