// The AccountService (CORE-11a; 03 §3.4.4, §4.2): what a form asks of a draft at once, and the queue
// of account changes. The changes themselves are in account-changes.ts, a lazy part (docs/04 B7): a
// start only reads the accounts. The root loads it once the first screen has the focus (`loadChanges`),
// so a press finds it there, with the home server gone too.
//
// - Every change runs in the session's queue, one at a time, in the order of the calls: a change that
//   waits for the part holds its place.
// - A part that doesn't load fails that change as any other failure does, before it has touched
//   anything, and the next change asks for it again.
// - One that hasn't come 10 s after the press fails that change the same way, so what waits behind it
//   in the queue, a switch of account too, goes on. The change given up is never made late. A browser
//   doesn't ask twice for a file it still waits for: the next press has it once it comes, asks again
//   once it is refused, and until then gives up after 10 s too.
import { fail, type OperationId } from '../../domain/index.ts';
import type { AccountChanges } from './account-changes.ts';
import { maskHost } from './countdown.ts';
import { failAs } from './rules.ts';
import type { AccountServicesDeps, SessionCore } from './session-service.ts';
import { sourceOf } from './sources.ts';
import type { AccountService, KeptAccounts } from './types.ts';

/** How long a press waits for its part: as long as an account check waits for the provider (03 §6.2). */
const PART_TIMEOUT_MS = 10_000;

const noop = (): void => undefined;

export interface AccountServiceParts {
  readonly accounts: AccountService;
  /** Loads the changes ahead of a press. Never rejects: the press asks again. */
  readonly loadChanges: () => Promise<void>;
}

export function createAccountService(
  deps: AccountServicesDeps,
  core: SessionCore,
): AccountServiceParts {
  const { state, sources } = core;
  const take = async (): Promise<AccountChanges> =>
    (await import('./account-changes.ts')).createAccountChanges(deps, core);
  /** One for the page's life: it remembers the drafts that passed their check. */
  let loading: Promise<AccountChanges> | undefined;
  const load = (): Promise<AccountChanges> =>
    (loading ??= take().catch((caught: unknown) => {
      loading = undefined;
      throw caught;
    }));
  const changes = (op: OperationId): Promise<AccountChanges> =>
    new Promise((resolve, reject) => {
      const stop = deps.clock.after(PART_TIMEOUT_MS, () => {
        reject(fail('UNKNOWN', op));
      });
      load()
        .finally(stop)
        .then(resolve, (caught: unknown) => {
          reject(failAs(caught, op));
        });
    });

  /**
   * One change in the queue. Its wait for the part starts at the press, not at its turn: the waits of
   * several presses don't add up in front of what comes behind them.
   */
  const change = <T>(op: OperationId, run: (made: AccountChanges) => Promise<T>): Promise<T> => {
    const part = changes(op);
    part.catch(noop); // Said at its turn.
    return state.serial(async () => run(await part));
  };

  return {
    loadChanges: () => load().then(noop, noop),
    accounts: {
      draft(sourceType, form) {
        const source = sourceOf(sources, sourceType);
        if (source === undefined) {
          return { ok: false, error: [{ field: 'sourceType', code: 'invalid' }] };
        }
        const split = source.split(form);
        if (!split.ok) return split;
        state.noteTyped(split.value.secrets);
        return { ok: true, value: { sourceType, ...split.value } };
      },
      hostChange(id, draft) {
        const account = state.get(id);
        const read = sourceOf(sources, draft.sourceType)?.read(draft.config) ?? null;
        if (account === undefined || read === null || read.sourceKey === account.sourceKey) {
          return null;
        }
        return { from: maskHost(account.sourceKey), to: maskHost(read.sourceKey) };
      },
      validate: async (draft, signal) => (await changes('check-account')).validate(draft, signal),
      save: (draft, status, nickname) =>
        change('save-account', (made) => made.save(draft, status, nickname)),
      replace: (id, draft, o) => change('replace-account', (made) => made.replace(id, draft, o)),
      keepAll(items) {
        const part = changes('save-account').then(
          (made) => () => made.keepAll(items),
          // It never rejects for an account: none of them is kept.
          (caught: unknown) => (): Promise<KeptAccounts> => {
            const { error } = failAs(caught, 'save-account');
            const kept = items.map(() => ({ ok: false, error }) as const);
            return Promise.resolve({ kept, opened: null, openError: null });
          },
        );
        return state.serial(async () => (await part)());
      },
      join: (write) => change('import', (made) => made.join(write)),
      rename: (id, nickname) => change('rename-account', (made) => made.rename(id, nickname)),
      remove: (id) => change('remove-account', (made) => made.remove(id)),
      removeAll: () => change('remove-all-accounts', (made) => made.removeAll()),
      clearCache: () => change('clear-cache', (made) => made.clearCache()),
    },
  };
}
