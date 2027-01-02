// The phone-to-TV handoff in the composition root (ADR-0012; CORE-17), both sides in one slot:
// the TV's **Receive from my phone** (US-05a: S04, its QR code's origin, its receiver; in the Android app a
// phone's and a tablet's too, AND-03e) and the phone's, the tablet's and the desktop's **Send to TV**
// (US-05b: S05 and Accounts' entries to it).
// - Both show while the companion says `features.handoff` (CORE-12's capabilities, asked once after
//   the first paint) and accounts can be saved here (salon-library opened). Without the companion
//   (v0.1's 404, staging today) nothing shows (US-05 AC7). `companion.capabilities` is the one
//   source; S05 also says "Asking the home server…" until the root says the answer is in
//   (`answered`, once `CompanionClient.start()` resolved: null before and after a 404 look alike).
// - The QR code opens the send page of the same channel's tailnet origin (`appOrigins.tailnet`).
// - One HandoffService for the page, with Valibot, in a lazy chunk of its own
//   (./handoff-service.ts), loaded the first time S04 opens or S05 sends; each S04 opening gets
//   its own receiver, which S04 disposes when it closes. A chunk that didn't load is asked for
//   again at the next use.
// - After the browser deleted Salon's data (`storage-lost`, 03 §6.5), what is left of the accounts
//   can't open: no received account is matched with them or offered to replace one, and Keep (and
//   S05's "Save it on this phone too") removes them first, as the account form's save does
//   (CORE-17 open point 5).
// - A new account typed on S05 goes through the login form's tools (smart paste and the server's
//   clean-up put what they find in the redactor) and `AccountService.draft` (the draft's
//   credentials too).
// Nothing here holds or logs a credential: the drafts go to the redactor (CORE-11a).
import type { AccountServices, AppLogger, HandoffService } from '@salon/core/app';
import { fail, type AccountId, type AppError, type Result } from '@salon/core/domain';
import {
  derived,
  writable,
  type Clock,
  type CompanionClient,
  type HttpTransport,
  type Lifecycle,
  type ReadableStore,
  type SecretStore,
} from '@salon/core/ports';
import {
  ACCOUNTS_PATH,
  RECEIVE_FROM_FORM,
  RECEIVE_PATH,
  SEND_PATH,
  sendToTvPath,
  WELCOME_PATH,
  type HandoffAvailability,
  type ReceiveDeps,
  type ReceiveEntry,
  type SendToTvDeps,
  type SendToTvEntry,
} from '@salon/ui';
import { nicknameOf, type WebSession } from './session.ts';

/** What the handoff needs of the saved accounts: absent when the browser keeps none. */
export interface HandoffAccounts {
  readonly services: AccountServices;
  readonly secrets: SecretStore;
  /**
   * The web session over them: its start-up problem and Remove all accounts (S04's Keep), the
   * login form's smart paste and server clean-up (S05's new account).
   */
  readonly session: Pick<WebSession, 'problem' | 'saved' | 'pasteReader' | 'cleanServer'>;
}

export interface HandoffPartsDeps {
  readonly companion: Pick<CompanionClient, 'capabilities'>;
  /** The companion's transport (CORE-12's): the handoff's three calls go the same way. */
  readonly http: HttpTransport;
  readonly baseUrl: string;
  readonly accounts: HandoffAccounts | undefined;
  readonly clock: Clock;
  readonly log: AppLogger;
  /** The Android app (AND-03): without a server that answers, Receive leads to where its address is typed. */
  readonly server?: ServerWay;
  /** The Android app too (AND-03e): hidden while the code is typed in a browser, S04 asks as it comes back. */
  readonly lifecycle?: Pick<Lifecycle, 'on'>;
}

export interface ServerWay {
  readonly path: string;
  /** An address is kept. */
  readonly known: boolean;
  readonly silent: ReadableStore<boolean>;
}

/** Send to TV's parts (US-05b): S05's deps and the Accounts manager's entry to it. */
interface SendParts {
  readonly deps: SendToTvDeps;
  readonly entry: SendToTvEntry;
}

export interface HandoffParts {
  /** Receive from my phone on Welcome, Accounts and Home's expiry banner. */
  readonly entry: ReceiveEntry;
  /** The same from the TV add form: Type the details instead goes back to it. */
  readonly formEntry: ReceiveEntry;
  /** `receiveFeature`'s deps, with the routes S04 goes back to. */
  deps(paths: Pick<ReceiveDeps, 'form' | 'welcome' | 'accounts'>): ReceiveDeps;
  /** Send to TV (US-05b); null when the browser keeps no account (nothing saved to send from). */
  readonly send: SendParts | null;
  /** `CompanionClient.start()` resolved: its answer, or its silence, is in `capabilities`. */
  answered(): void;
}

/** `#/send` or `#/send?…`: the one route a load reads from the address (the TV's QR code). */
export function opensSend(hash: string): boolean {
  const route = `#${SEND_PATH}`;
  return hash === route || hash.startsWith(`${route}?`);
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

/**
 * This device keeps no account (ADR-0012 §8.1). Not after the browser deleted Salon's data, nor with
 * any other start-up problem: then what is saved isn't known, or keeping removes what is left.
 */
export function keepsNone(accounts: HandoffAccounts): boolean {
  const { services, session } = accounts;
  return session.problem.get() === null && services.session.accounts.get().length === 0;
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

/** S05 and its entries over the saved accounts and the page's one HandoffService. */
function sendParts(
  accounts: HandoffAccounts,
  available: ReadableStore<boolean>,
  answered: ReadableStore<boolean>,
  service: () => Promise<HandoffService>,
  clock: Clock,
): SendParts {
  const { services, session } = accounts;
  const availability: ReadableStore<HandoffAvailability> = derived(
    [available, answered],
    ([on, known]) => (on ? 'yes' : known ? 'no' : 'unknown'),
  );
  return {
    deps: {
      available: availability,
      accounts: services.session.accounts,
      sender: service,
      form: {
        draft: (fields) =>
          services.accounts.draft('xtream', {
            baseUrl: fields.server,
            username: fields.username,
            password: fields.password,
          }),
        pasteReader: () => session.pasteReader(),
        cleanServer: (text) => session.cleanServer(text),
        nickname: (server) => nicknameOf(server, clock.now()),
      },
      manage: ACCOUNTS_PATH,
      welcome: WELCOME_PATH,
    },
    entry: { shown: available, path: sendToTvPath },
  };
}

/** To `path` while the handoff is there; to the server's address while there is none, or it is silent. */
function throughServer(
  path: string,
  handoff: ReadableStore<boolean>,
  { path: address, known, silent }: ServerWay,
): ReceiveEntry {
  return {
    get path() {
      return handoff.get() ? path : address;
    },
    available: derived([handoff, silent], ([on, isSilent]) => on || !known || isSilent),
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
  const known = writable(false);
  let made: Promise<HandoffService> | null = null;
  const service = (op: 'receive-handoff' | 'send-handoff'): Promise<HandoffService> => {
    // Never offered without saved accounts (`available`): the helper isn't there for this page.
    if (accounts === undefined) return Promise.reject(fail('COMPANION_UNAVAILABLE', op));
    if (made === null) {
      const saved = accounts.services.accounts;
      const loading = import('./handoff-service.ts').then((m) =>
        m.webHandoffService({
          http: deps.http,
          baseUrl: deps.baseUrl,
          accounts: {
            draft: saved.draft.bind(saved),
            validate: saved.validate.bind(saved),
            keepAll: keepingAfterLoss(accounts),
          },
          session: matchable(accounts),
          noAccounts: () => keepsNone(accounts),
          account: accounts.services.account,
          secrets: accounts.secrets,
          clock: deps.clock,
          log: deps.log,
          ...(import.meta.env.SALON_ANDROID &&
            deps.lifecycle !== undefined && { lifecycle: deps.lifecycle }),
        }),
      );
      made = loading;
      // A chunk that didn't load is asked for again at the next use.
      loading.catch(() => {
        if (made === loading) made = null;
      });
    }
    return made;
  };
  const receive = async () => (await service('receive-handoff')).receive();
  return {
    entry: { path: RECEIVE_PATH, available },
    formEntry: { path: RECEIVE_FROM_FORM, available },
    ...(import.meta.env.SALON_ANDROID &&
      accounts !== undefined &&
      deps.server !== undefined && {
        entry: throughServer(RECEIVE_PATH, available, deps.server),
        formEntry: throughServer(RECEIVE_FROM_FORM, available, deps.server),
      }),
    deps: (paths) => ({ available, tailnet, receive, ...paths }),
    send:
      accounts === undefined
        ? null
        : sendParts(accounts, available, known, () => service('send-handoff'), deps.clock),
    answered: () => known.set(true),
  };
}
