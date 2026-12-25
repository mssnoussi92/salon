// One build of an index (CMP-03a; DESIGN.md §5, §9; ADR-0011 §1): the provider in, the part file
// out. It runs in the worker (index-worker.ts), and is a function of what it is given: the tests run
// it on the mock provider.
//
// One request after another, through the devices' own Xtream source and scheduler: the three
// category lists, then each whole list. Any of them that fails, fails the build, and the last good
// file stays. No text goes into the file with the account's host in it, or the login.
import { createLogger } from '@salon/core/app';
import { createRequestScheduler } from '@salon/core/data';
import {
  CATALOGUE_KINDS,
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  fail,
  splitSourceKey,
  toAppError,
  type AppError,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type OperationId,
} from '@salon/core/domain';
import type { Clock, HttpTransport, Logger } from '@salon/core/ports';
import { createXtreamProvider, holdsSecret } from '@salon/core/sources/xtream';
import { countFact, noFactCounts } from './facts.ts';
import { checkCategories, createIndexFileMaker } from './index-file.ts';
import { hostHider, withoutHost } from './rows.ts';
import type { BuildEnd, BuildInput, BuildNews, BuildStep } from './types.ts';
import type { Unbroken } from './worker-end.ts';

/** What the build itself needs of the worker's input: the rest is the guard's. */
export type BuildOrder = Omit<BuildInput, 'ownNetworks' | 'allowLoopback'>;

export interface BuildDeps {
  /** The guard (outbound.ts): the only way to the provider. */
  readonly transport: HttpTransport;
  readonly clock: Clock;
  readonly say: (news: BuildNews) => void;
  /** How much memory is left, in bytes: before the matcher's rows are made (weigh.ts). */
  readonly room: () => number;
  /** For each gzip stream of the file: the worker must not be ended in the middle of one. */
  readonly unbroken: Unbroken;
}

/** A shorter user name or password can be an ordinary word, and is no reason to hide a title. */
const SHORTEST_HIDDEN_LOGIN = 8;

/** `%C3%A9` as `é`; bytes that are no text stay as they are. */
function decodedOnce(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/** Says whether a text holds the login, as it is or percent-encoded, once or more. */
function loginFinder(secrets: BuildInput['secrets']): (text: string) => boolean {
  const login = Object.values(secrets).filter(({ length }) => length >= SHORTEST_HIDDEN_LOGIN);
  return (text) => {
    for (let form = text; ;) {
      if (holdsSecret(form, login)) return true;
      const decoded = form.replace(/(?:%[0-9a-f]{2})+/gi, decodedOnce);
      if (decoded === form) return false;
      form = decoded;
    }
  };
}

const textsOf = (entry: object): string[] =>
  Object.values(entry)
    .flat()
    .filter((value) => typeof value === 'string');

/** Node's words for a disk with no room, or no room for this user. */
const NO_ROOM: readonly unknown[] = ['ENOSPC', 'EDQUOT'];

/** A failure as it leaves the worker: its code, never a message, which can hold a path or a URL. */
function errorOf(caught: unknown, op: OperationId): AppError {
  const { code } = Object(caught) as { code?: unknown };
  return toAppError(NO_ROOM.includes(code) ? fail('STORAGE_FULL', op) : caught, op);
}

/** Never rejects. On a failure the part file may be there: run-build.ts removes it. */
export async function buildIndex(
  { config, secrets, partFile, index, last }: BuildOrder,
  { transport, clock, say, room, unbroken }: BuildDeps,
): Promise<BuildEnd> {
  let op: OperationId = 'load-categories';
  let skipped = 0;

  // The login and the host are masked here: nobody outside the worker knows them.
  const logger = createLogger({ thread: 'worker', clock });
  logger.onEntry(({ level, message, fields = {} }) => {
    say({ type: 'log', level: level === 'info' ? 'info' : 'warn', message, fields });
  });
  const log: Logger = {
    ...logger,
    warn(message, fields) {
      // The one place where the source says how many broken entries it left out of a list.
      if (fields?.['code'] === 'DATA_PARTIAL') skipped += Number(fields['skipped']);
      logger.warn(message, fields);
    },
  };
  const step = (name: BuildStep): void => {
    say({ type: 'step', step: name });
  };

  /** An empty answer is one a panel in trouble gives too: it must not replace a good list. */
  const checkIsThere = (kind: CatalogueKind, found: number): void => {
    if (found === 0 && (last?.[kind] ?? 0) > 0) throw fail('UNKNOWN', op, { details: 'no-title' });
  };

  try {
    const http = createRequestScheduler({ transport, clock, log });
    const source = createXtreamProvider({ config, secrets }, { http, clock, log, role: 'server' });
    const host = splitSourceKey(source.sourceKey)?.host ?? '';
    logger.setSecrets([...source.secretsForRedaction(), host]);
    const hide = hostHider(source.sourceKey);
    const holdsLogin = loginFinder(secrets);

    step('categories');
    const kinds: CatalogueKind[] = [];
    const categories: Category[] = [];
    for (const kind of CATALOGUE_KINDS) {
      const listed = await source.listCategories(kind);
      checkIsThere(kind, listed.length);
      if (listed.length > 0) kinds.push(kind);
      // Now, and not only when the file is written: no list of titles is asked for in vain.
      checkCategories([...categories, ...listed]);
      for (const category of listed) {
        if (textsOf(category).some(holdsLogin)) {
          skipped += 1;
          continue;
        }
        const name = hide(category.name);
        const langTags = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES).tags;
        categories.push({ ...category, name, langTags });
      }
    }

    /** The item as a file may hold it: undefined when it names the login. */
    const cleaned = (item: ItemSummary): ItemSummary | undefined => {
      const { image = '', ...others } = item;
      // Its genre isn't looked at: the file has no text of it, and "Aventure" can be a user name.
      if (textsOf({ ...others, genre: '' }).some(holdsLogin)) return undefined;
      return withoutHost(holdsLogin(image) ? others : item, hide);
    };

    op = 'load-category';
    const maker = createIndexFileMaker(categories, room, unbroken);
    let titles = 0;
    for (const kind of kinds) {
      step(kind);
      let found = 0;
      const counts = noFactCounts();
      for await (const page of source.listAllItems?.(kind) ?? []) {
        for (const given of page) {
          const item = cleaned(given);
          if (item === undefined) {
            skipped += 1;
            continue;
          }
          countFact(counts, item, maker.add(kind, item));
          found += 1;
        }
      }
      checkIsThere(kind, found);
      titles += found;
      // What the lists are worth (US-64): only staging's log can say it, and only in numbers.
      if (kind !== 'live' && found > 0) log.info('index titles read', { index, kind, ...counts });
    }
    if (titles === 0) throw fail('UNKNOWN', op, { details: 'no-title' });

    step('saving');
    return { ok: true, ...(await maker.write(partFile, clock.now())), skipped };
  } catch (caught) {
    return { ok: false, error: errorOf(caught, op) };
  }
}
