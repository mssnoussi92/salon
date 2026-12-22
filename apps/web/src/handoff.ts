// The TV's side of the phone-to-TV handoff in the composition root (US-05a; ADR-0012; CORE-17):
// whether **Receive from my phone** shows, the QR code's origin, and S04's receiver.
// - It shows while the companion says `features.handoff` (CORE-12's capabilities, asked once after
//   the first paint) and accounts can be saved here (salon-library opened). Without the companion
//   (v0.1's 404, staging today) nothing shows (US-05 AC7).
// - The QR code opens the send page of the same channel's tailnet origin (`appOrigins.tailnet`).
// - The HandoffService, with Valibot, is a lazy chunk of its own (./handoff-service.ts), loaded the
//   first time S04 opens; each opening gets its own receiver, which S04 disposes when it closes.
// - After the browser deleted Salon's data (`storage-lost`, 03 §6.5), what is left of the accounts
//   can't open: no received account is matched with them or offered to replace one, and Keep
//   removes them first, as the account form's save does (CORE-17 open point 5).
// Nothing here holds or logs a credential: the receiver's drafts go to the redactor (CORE-11a).
import type { AccountServices, AppLogger, HandoffReceiver } from '@salon/core/app';
import { fail, type AccountId, type AppError, type Result } from '@salon/core/domain';
import {
  derived,
  type Clock,
  type CompanionClient,
  type HttpTransport,
  type ReadableStore,
  type SecretStore,
} from '@salon/core/ports';
import { RECEIVE_FROM_FORM, RECEIVE_PATH, type ReceiveDeps, type ReceiveEntry } from '@salon/ui';
import type { WebSession } from './session.ts';

/** What the handoff needs of the saved accounts: absent when the browser keeps none. */
export interface HandoffAccounts {
  readonly services: AccountServices;
  readonly secrets: SecretStore;
  /** The web session over them: its start-up problem and Remove all accounts. */
  readonly session: Pick<WebSession, 'problem' | 'saved'>;
}

export interface HandoffPartsDeps {
  readonly companion: Pick<CompanionClient, 'capabilities'>;
  /** The companion's transport (CORE-12's): the handoff's three calls go the same way. */
  readonly http: HttpTransport;
  readonly baseUrl: string;
  readonly accounts: HandoffAccounts | undefined;
  readonly clock: Clock;
  readonly log: AppLogger;
}

export interface HandoffParts {
  /** Receive from my phone on Welcome, Accounts and Home's expiry banner. */
  readonly entry: ReceiveEntry;
  /** The same from the TV add form: Type the details instead goes back to it. */
  readonly formEntry: ReceiveEntry;
  /** `receiveFeature`'s deps, with the routes S04 goes back to. */
  deps(paths: Pick<ReceiveDeps, 'form' | 'welcome' | 'accounts'>): ReceiveDeps;
}

/**
 * The accounts the receiver matches with: none while the leftovers of a deleted store are listed
 * (they can't open; Keep removes them).
 */
export function matchable(accounts: HandoffAccounts): Pick<AccountServices['session'], 'accounts'> {
  const { session } = accounts.services;
  return {
    accounts: derived([session.accounts, accounts.session.problem], ([list, problem]) =>
      problem === 'storage-lost' ? [] : list,
    ),
  };
}

type KeepAll = AccountServices['accounts']['keepAll'];

/** Keep: the leftovers of a deleted store go first; if they can't, nothing is kept, and why. */
export function keepingAfterLoss(accounts: HandoffAccounts): KeepAll {
  const { services, session } = accounts;
  return async (chosen) => {
    if (session.problem.get() === 'storage-lost' && services.session.accounts.get().length > 0) {
      const removed = await session.saved.removeAll();
      if (removed.kind === 'failed') {
        const kept: Result<AccountId, AppError>[] = chosen.map(() => ({
          ok: false,
          error: removed.error,
        }));
        return { kept, opened: null, openError: null };
      }
    }
    return services.accounts.keepAll(chosen);
  };
}

export function handoffParts(deps: HandoffPartsDeps): HandoffParts {
  const { companion, accounts } = deps;
  const available: ReadableStore<boolean> = derived(
    [companion.capabilities],
    ([capabilities]) => accounts !== undefined && capabilities?.features.handoff === true,
  );
  const tailnet: ReadableStore<string | null> = derived(
    [companion.capabilities],
    ([capabilities]) => capabilities?.appOrigins.tailnet ?? null,
  );
  let service: Promise<() => HandoffReceiver> | null = null;
  const receive = async (): Promise<HandoffReceiver> => {
    // Never offered without saved accounts (`available`): the helper isn't there for this page.
    if (accounts === undefined) throw fail('COMPANION_UNAVAILABLE', 'receive-handoff');
    const saved = accounts.services.accounts;
    service ??= import('./handoff-service.ts').then((m) =>
      m.receiverMaker({
        http: deps.http,
        baseUrl: deps.baseUrl,
        accounts: {
          draft: saved.draft.bind(saved),
          validate: saved.validate.bind(saved),
          keepAll: keepingAfterLoss(accounts),
        },
        session: matchable(accounts),
        account: accounts.services.account,
        secrets: accounts.secrets,
        clock: deps.clock,
        log: deps.log,
      }),
    );
    // A chunk that didn't load is asked for again at the next opening.
    service.catch(() => {
      service = null;
    });
    const make = await service;
    return make();
  };
  return {
    entry: { path: RECEIVE_PATH, available },
    formEntry: { path: RECEIVE_FROM_FORM, available },
    deps: (paths) => ({ available, tailnet, receive, ...paths }),
  };
}
