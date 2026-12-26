// One build at a time, and what every request about an index is told (CMP-03a; DESIGN.md §3, §9, §11;
// US-37 AC3, AC4). rules.ts decides; this keeps the facts: the build that runs, and the ones that
// ended badly a moment ago. In memory, so a restart forgets them. No login is among them.
import { appError, type IndexId } from '@salon/core/domain';
import type { Logger } from '@salon/core/ports';
import { xtreamSourceKey } from '@salon/core/sources/xtream';
import type { AddressRule } from './address.ts';
import { indexIdOf, loginMarkOf, serverMarkOf } from './identity.ts';
import { answerOf, lastCountsOf, onAsked, REST_MS, type IndexFacts } from './rules.ts';
import type {
  BuildEnd,
  BuildRequest,
  BuildStep,
  IndexBuilds,
  IndexFiles,
  ServerDays,
  StartBuild,
} from './types.ts';

export const CLEAN_EVERY_MS = 24 * 60 * 60_000;

export interface IndexBuildsDeps {
  /** This instance's own (SALON_INDEX_HMAC_KEY_FILE). */
  readonly key: Buffer;
  readonly rule: AddressRule;
  readonly files: IndexFiles;
  readonly days: ServerDays;
  readonly startBuild: StartBuild;
  /** A build is over, whatever its end, and the next one may start. `built`: its index, when it's new. */
  readonly onOver?: (built: IndexId | undefined) => void;
  readonly now: () => number;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

interface Running {
  readonly indexId: IndexId;
  step: BuildStep;
  readonly from: number;
  /** Whose build it is, for the rest after a refusal: an HMAC. */
  readonly login: string;
  /** Its provider's server: an HMAC. */
  readonly server: string;
}

type LastEnd = NonNullable<IndexFacts['lastEnd']> & {
  /** After AUTH_REFUSED: the login it was for, the only one that rests. */
  readonly login?: string;
};

export function createIndexBuilds(deps: IndexBuildsDeps): IndexBuilds {
  const { key, rule, files, days, startBuild, onOver, now, log } = deps;
  let running: (Running & { readonly stop: () => void; readonly done: Promise<void> }) | undefined;
  const lastEnds = new Map<IndexId, LastEnd>();
  let daily: NodeJS.Timeout | undefined;

  const factsOf = (indexId: IndexId): IndexFacts & { readonly lastEnd: LastEnd | undefined } => ({
    running,
    file: files.get(indexId),
    lastEnd: lastEnds.get(indexId),
  });

  function rest(indexId: IndexId, end: LastEnd): void {
    lastEnds.set(indexId, end);
    // The rule reads the time too; this forgets the login's HMAC.
    setTimeout(() => {
      if (lastEnds.get(indexId) === end) lastEnds.delete(indexId);
    }, REST_MS).unref();
  }

  async function clean(justBuilt?: IndexId): Promise<readonly IndexId[]> {
    try {
      return await files.sweep(justBuilt);
    } catch {
      log.warn('index clean-up failed');
      return [];
    }
  }

  async function finish(run: Running, ended: Promise<BuildEnd | 'stopped'>): Promise<void> {
    const { indexId, login, server, from } = run;
    let end = await ended;
    let bytes = 0;
    if (end !== 'stopped' && end.ok) {
      try {
        bytes = await files.keep(indexId, end);
      } catch {
        end = { ok: false, error: appError('UNKNOWN', 'load-category', { details: 'not-kept' }) };
      }
    }
    const at = now();
    const line = { index: indexId.slice(0, 8), ok: end !== 'stopped' && end.ok, ms: at - from };
    if (end === 'stopped') {
      rest(indexId, { at });
      log.info('index build ended', { ...line, step: run.step, stopped: true });
    } else if (end.ok) {
      lastEnds.delete(indexId);
      // Whoever asked for it, there is an index of today.
      days.use(server);
      log.info('index build ended', { ...line, ...end.counts, skipped: end.skipped, bytes });
    } else {
      const { code, details, httpStatus: status } = end.error;
      rest(indexId, { at, error: code, ...(code === 'AUTH_REFUSED' ? { login } : {}) });
      log.warn('index build ended', { ...line, step: run.step, code, details, status });
    }
    // Before the next build can start: its part is none that was left behind.
    const built = line.ok ? indexId : undefined;
    await clean(built);
    running = undefined;
    onOver?.(built);
  }

  function begin(
    { indexId, login, server }: Pick<Running, 'indexId' | 'login' | 'server'>,
    request: BuildRequest,
  ): void {
    const index = indexId.slice(0, 8);
    log.info('index build started', { index });
    const run: Running = { indexId, step: 'categories', from: now(), login, server };
    const last = lastCountsOf(files.get(indexId), now());
    const { ended, stop } = startBuild(
      { ...request, ...rule, ...last, index, partFile: files.begin(indexId) },
      (step) => {
        run.step = step;
      },
    );
    running = Object.assign(run, { stop, done: finish(run, ended) });
  }

  return {
    async open() {
      days.open();
      const at = now();
      // A build that ended the process would do it again (DESIGN.md §6): it rests like any other.
      for (const indexId of await clean()) rest(indexId, { at, error: 'UNKNOWN' });
      daily = setInterval(() => {
        if (running === undefined) void clean();
      }, CLEAN_EVERY_MS).unref();
    },

    ask(request, { onceADay } = { onceADay: false }) {
      const { config, secrets } = request;
      const sourceKey = xtreamSourceKey(config);
      const indexId = indexIdOf(key, sourceKey, secrets.username ?? '');
      const login = loginMarkOf(key, secrets);
      files.used(indexId);
      const known = factsOf(indexId);
      const isOther = known.lastEnd?.login !== undefined && known.lastEnd.login !== login;
      const facts = isOther ? { ...known, lastEnd: undefined } : known;
      const decision = onAsked(indexId, facts, now());
      if (decision === 'answer') return answerOf(indexId, facts, now());
      const server = serverMarkOf(key, sourceKey);
      // Before "later": to wait for the build that runs would be for nothing.
      const dayLeftMs = onceADay ? days.leftOf(server) : 0;
      if (dayLeftMs > 0) return { dayLeftMs };
      if (decision === 'refuse') return undefined;
      // However it ends: a film that stops it doesn't give the day back.
      if (onceADay) days.use(server);
      begin({ indexId, login, server }, request);
      return answerOf(indexId, factsOf(indexId), now());
    },

    answerFor: (indexId) => answerOf(indexId, factsOf(indexId), now()),

    async stop(indexId) {
      // While it saves there is nothing left to spare the provider.
      if (running?.indexId !== indexId || running.step === 'saving') return;
      running.stop();
      await running.done;
    },

    count: () => (running === undefined ? 0 : 1),

    async close() {
      clearInterval(daily);
      running?.stop();
      await running?.done;
    },
  };
}
