// The accounts' indexes on the companion (CORE-16; DESIGN.md §4; ADR-0011 §5; US-37 AC3; OD-23 item
// 2): the one place that asks for a build, follows it and stops it. builds.ts says whose turn it is
// and what an answer changes; this makes the calls, waits, and keeps what it learns.
//
// - Only while Search is open, or a smart category (US-64, OD-27), or Movies or Series (OD-30): from `follow` to `leave`, one call
//   at a time, never beside a stream. "Search is open" is said of each below.
// - A build is this device's from the moment `ensure` is sent. One that may still run is stopped when
//   something starts here, Search open or closed; nothing waits for that, the start least of all.
// - A login is read for one `ensure` and goes with it: it is in no field here.
// - Logs carry a code and a time: whose build it was, its index ID or its host never (rule 12).
import {
  appError,
  toAppError,
  type AccountId,
  type AppError,
  type ErrorCode,
  type IndexId,
  type SourceSecrets,
  type SourceType,
} from '../../domain/index.ts';
import { derived, writable, type IndexStatus, type Unsubscribe } from '../../ports/index.ts';
import { holdsSecrets } from '../accounts/rules.ts';
import { outOf } from '../sources/taking-part.ts';
import {
  afterAnswer,
  afterEnsureFailed,
  afterGone,
  afterLeft,
  afterStatusFailed,
  afterStopped,
  isDayUsed,
  isPlaying,
  mayHaveStarted,
  nextCall,
  planOf,
  refOfStatus,
  type IndexFacts,
} from './builds.ts';
import { SEARCH_LIMITS } from './limits.ts';
import type {
  AccountIndexes,
  AccountIndexesDeps,
  BuildPhase,
  BuildPlan,
  IndexRef,
  IndexScreen,
  SearchLimits,
} from './types.ts';

/** The one source whose whole lists the companion reads (`IndexBuildRequestSchema`). */
const INDEXABLE: SourceType = 'xtream';

/** Nobody has refused anything. */
const NO_ANSWER: readonly ErrorCode[] = ['COMPANION_UNAVAILABLE', 'DEVICE_OFFLINE'];

/** A build this device asked for, that may still run. */
interface Asked {
  readonly accountId: AccountId;
  /** The companion has ended it by then (`Clock.monotonic`). */
  readonly until: number;
}

export function createAccountIndexes(deps: AccountIndexesDeps): AccountIndexes {
  const { index, capabilities, clock, log } = deps;
  const limits: SearchLimits = { ...SEARCH_LIMITS, ...deps.limits };
  const available = derived([capabilities], ([said]) => said?.features.searchIndex === true);
  const playing = derived([deps.playback], ([state]) => isPlaying(state));
  const plan = writable<BuildPlan>([]);
  const asked = new Map<IndexId, Asked>();
  /** When this device last stopped a build of the account. */
  const stoppedAt = new Map<AccountId, number>();
  /** When the login of the account's last `ensure` was read (`Clock.monotonic`). */
  const loginAt = new Map<AccountId, number>();
  /** What the accounts' queue hasn't written yet. */
  const unwritten = new Map<AccountId, { readonly ref: IndexRef | null }>();
  /** Whose accounts these are. */
  let screen: IndexScreen | undefined;
  let isOpen = false;
  let isCalling = false;
  let isAskingWhether = false;
  let nextTimer: Unsubscribe | undefined;
  let whetherTimer: Unsubscribe | undefined;

  function refOf(id: AccountId): IndexRef | null {
    const waiting = unwritten.get(id);
    return waiting === undefined ? (deps.account(id)?.indexRef ?? null) : waiting.ref;
  }

  function mayBuild(id: AccountId): boolean {
    const view = deps.accounts.get().find((one) => one.id === id);
    return view !== undefined && outOf(view) === null && deps.account(id)?.sourceType === INDEXABLE;
  }

  /** The accounts whose last build was refused: by their provider, or for today. */
  const refused = new Set<AccountId>();
  /** One that a film stopped, or that got no answer, is asked for another time. */
  function noteRefusals(builds: BuildPlan): void {
    for (const { accountId, phase } of builds) {
      const isRefused =
        phase.at === 'gave-up' &&
        phase.error !== undefined &&
        (phase.dayLeftMs !== undefined || !NO_ANSWER.includes(phase.error));
      if (isRefused) refused.add(accountId);
      else refused.delete(accountId);
    }
  }

  /** What the last answer says of the account's index, null for none, once for the same one. */
  function remember(id: AccountId, ref: IndexRef | null): void {
    const known = refOf(id);
    if (known?.indexId === ref?.indexId && known?.builtAt === ref?.builtAt) return;
    if (deps.account(id) === undefined) return;
    const entry = { ref };
    // Known at once: the queue may be busy with a switch, and Search reads it with the plan.
    unwritten.set(id, entry);
    const written = (): void => {
      if (unwritten.get(id) === entry) unwritten.delete(id);
    };
    deps.keep(id, ref, loginAt.get(id) ?? 0).then(written, written);
  }

  const phaseOf = (id: AccountId): BuildPhase | undefined =>
    plan.get().find((one) => one.accountId === id)?.phase;

  /** The plan after an answer about this account, and a line when its build has ended. */
  function change(id: AccountId, next: BuildPlan): void {
    const before = phaseOf(id);
    plan.set(next);
    const after = phaseOf(id);
    if (before?.at === 'running' && after?.at === 'rest') {
      log.info('search: a build is ready', { ms: clock.now() - before.since });
    } else if (before?.at !== 'gave-up' && after?.at === 'gave-up') {
      log.warn('search: a build is given up', { code: after.error });
    }
  }

  /** Something plays: every build of this device that may run is stopped, and rests. */
  function stopBuilds(): void {
    const now = clock.now();
    for (const [indexId, { accountId, until }] of [...asked]) {
      if (until < clock.monotonic()) {
        asked.delete(indexId);
        continue;
      }
      // One whose `cancel` got no answer stays in the list: the next start sends it again.
      index.cancel(indexId).then(
        () => asked.delete(indexId),
        (caught: unknown) => {
          log.warn('search: a build may run on', { code: toAppError(caught, 'search').code });
        },
      );
      stoppedAt.set(accountId, now);
      plan.set(afterStopped(plan.get(), accountId, now, limits));
    }
  }

  function noteAsked(accountId: AccountId, indexId: IndexId): void {
    asked.set(indexId, { accountId, until: clock.monotonic() + limits.longestBuildMs });
  }

  function ensureFailed(id: AccountId, error: AppError): void {
    change(id, afterEnsureFailed(plan.get(), id, error, clock.now(), limits));
  }

  async function ensure(id: AccountId): Promise<void> {
    const readAt = clock.monotonic();
    let secrets: SourceSecrets | undefined;
    try {
      secrets = await deps.secrets.get(id);
    } catch (caught) {
      ensureFailed(id, toAppError(caught, 'search'));
      return;
    }
    // Search has closed meanwhile, or something has started: not sent, and its turn stays.
    if (!isOpen || playing.get()) return;
    const account = deps.account(id);
    if (account === undefined || !mayBuild(id)) {
      plan.set(afterLeft(plan.get(), id));
      return;
    }
    if (!holdsSecrets(secrets)) {
      ensureFailed(id, appError('STORAGE_LOST', 'search'));
      return;
    }
    const known = refOf(id);
    // Nobody asked for a section's: the companion holds OD-30's limit for the whole house.
    const isSections = screen === 'section';
    let status: IndexStatus;
    try {
      status = await index.ensure({
        ...{ type: account.sourceType, config: account.config, secrets },
        ...(isSections ? { onceADay: true as const } : {}),
      });
    } catch (caught) {
      const error = toAppError(caught, 'search');
      // A person asks now, in Search or a smart category, and is never refused by that limit: the
      // account's turn stays, and goes without the part.
      if (isDayUsed(error) && isSections && screen !== 'section') return;
      // The same login gives the same ID. Without one, that build can't be stopped (DESIGN.md §4).
      if (known !== null && mayHaveStarted(error)) noteAsked(id, known.indexId);
      ensureFailed(id, error);
      if (playing.get()) stopBuilds();
      return;
    }
    loginAt.set(id, readAt);
    remember(id, refOfStatus(status));
    if (status.state === 'building') noteAsked(id, status.indexId);
    if (status.state === 'building' && playing.get()) stopBuilds();
    else change(id, afterAnswer(plan.get(), id, status, clock.now(), limits));
  }

  async function askHow(id: AccountId, indexId: IndexId): Promise<void> {
    /** Not when Search has closed meanwhile, or a start has stopped the build. */
    const isFollowed = (): boolean => {
      const phase = phaseOf(id);
      return phase?.at === 'running' && phase.indexId === indexId;
    };
    if (deps.account(id) === undefined) {
      plan.set(afterLeft(plan.get(), id));
      return;
    }
    let status: IndexStatus;
    try {
      status = await index.status(indexId);
    } catch (caught) {
      const error = toAppError(caught, 'search');
      if (error.httpStatus === 404) {
        asked.delete(indexId);
        remember(id, null);
      }
      if (isFollowed()) {
        change(id, afterStatusFailed(plan.get(), id, error, clock.now(), limits));
      }
      return;
    }
    remember(id, refOfStatus(status));
    if (status.state !== 'building') asked.delete(indexId);
    else if (isFollowed()) noteAsked(id, indexId);
    if (isFollowed()) change(id, afterAnswer(plan.get(), id, status, clock.now(), limits));
  }

  /** The next call of the plan, now or when its time comes. */
  function next(): void {
    nextTimer?.();
    nextTimer = undefined;
    if (!isOpen || isCalling || playing.get() || !available.get()) return;
    const now = clock.now();
    const call = nextCall(plan.get(), now);
    if (call === null) return;
    if (call.at > now) {
      nextTimer = clock.after(call.at - now, next);
      return;
    }
    isCalling = true;
    const ended = (): void => {
      isCalling = false;
      next();
    };
    const { accountId } = call;
    (call.call === 'ensure' ? ensure(accountId) : askHow(accountId, call.indexId)).then(
      ended,
      ended,
    );
  }

  /** Is there a companion now? Until it says yes, or Search closes. */
  function askWhether(): void {
    whetherTimer = undefined;
    if (!isOpen || isAskingWhether || capabilities.get() !== null) return;
    isAskingWhether = true;
    const answered = (): void => {
      isAskingWhether = false;
      if (!isOpen || capabilities.get() !== null) return;
      whetherTimer = clock.after(limits.companionAwayMs, askWhether);
    };
    deps.askCapabilities().then(answered, answered);
  }

  function leave(): void {
    isOpen = false;
    nextTimer?.();
    whetherTimer?.();
    nextTimer = undefined;
    whetherTimer = undefined;
    plan.set([]);
  }

  const stops = [
    playing.subscribe((isOn) => {
      if (isOn) stopBuilds();
      else next();
    }),
    available.subscribe(next),
    plan.subscribe(noteRefusals),
  ];

  return {
    available,
    plan: { get: () => plan.get(), subscribe: (listener) => plan.subscribe(listener) },
    refOf,
    canBeMade: (id) => mayBuild(id) && !refused.has(id),
    follow(ids, { by = 'search', without } = {}) {
      if (isOpen && screen !== by) leave();
      const isOpening = !isOpen;
      isOpen = true;
      screen = by;
      const facts = ids.map((accountId): IndexFacts => {
        const stopped = stoppedAt.get(accountId);
        return {
          accountId,
          ref: without?.has(accountId) === true ? null : refOf(accountId),
          mayBuild: mayBuild(accountId),
          ...(stopped === undefined ? {} : { stoppedAt: stopped }),
        };
      });
      plan.set(planOf(facts, clock.now(), limits, plan.get()));
      if (isOpening) askWhether();
      next();
    },
    leave(by = 'search') {
      if (screen === by) leave();
    },
    async look(ids) {
      const building = new Set<AccountId>();
      for (const id of ids) {
        const known = refOf(id);
        if (known === null) continue;
        try {
          const status = await index.status(known.indexId);
          // Not when another answer has said more meanwhile.
          if (refOf(id) === known) remember(id, refOfStatus(status) ?? known);
          if (status.state === 'building') building.add(id);
        } catch (caught) {
          if (toAppError(caught, 'search').httpStatus !== 404) throw caught;
          if (refOf(id) === known) remember(id, null);
        }
      }
      return building;
    },
    gone(id, indexId) {
      if (refOf(id)?.indexId !== indexId) return;
      remember(id, null);
      if (mayBuild(id)) change(id, afterGone(plan.get(), id, clock.now()));
      next();
    },
    dispose() {
      leave();
      for (const stop of stops) stop();
    },
  };
}
