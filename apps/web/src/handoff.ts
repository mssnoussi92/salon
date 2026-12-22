// The phone-to-TV login's slot in the root (US-05b; CORE-17; ADR-0012 §11; 03 §4.7): whether the
// companion offers the handoff, CORE-17's HandoffService made the first time a screen asks, and
// what Send to TV (S05) and the Accounts manager's entry to it take.
// - `available` is `unknown` until `/capabilities` is in (CORE-12 asks once, after the first paint),
//   then `yes` when the companion offers the handoff, `no` without one (v0.1's 404, no answer, a
//   body that doesn't validate) or when it doesn't offer it. Nothing about the handoff shows before
//   `yes` (US-05 AC7).
// - The service and the companion calls are a lazy chunk (./handoff-parts.ts, 04 B7): Valibot's
//   envelope schema comes with it, and a staging without the companion never downloads it. A load
//   that failed is tried again at the next ask.
// - A new account typed on S05 goes through the login form's tools (smart paste and the server's
//   clean-up put what they find in the redactor) and `AccountService.draft` (the draft's
//   credentials too): nothing typed there is ever logged.
import type { HandoffService } from '@salon/core/app';
import { derived, writable, type ReadableStore, type ServerCapabilities } from '@salon/core/ports';
import {
  ACCOUNTS_PATH,
  sendToTvPath,
  WELCOME_PATH,
  type HandoffAvailability,
  type SendToTvDeps,
  type SendToTvEntry,
} from '@salon/ui';
import type { HandoffPartsDeps } from './handoff-parts.ts';
import { nicknameOf, type WebSession } from './session.ts';

export interface HandoffSlotDeps extends HandoffPartsDeps {
  /** The login form's smart paste and server clean-up (the saved session's). */
  readonly session: Pick<WebSession, 'parsePaste' | 'cleanServer'>;
}

export interface HandoffSlot {
  readonly available: ReadableStore<HandoffAvailability>;
  /** `/capabilities` answered, or didn't (null): once, after `CompanionClient.start()`. */
  settle(capabilities: ServerCapabilities | null): void;
  /** The HandoffService; its chunk loads at the first call. */
  load(): Promise<HandoffService>;
  /** Send to TV's (US-05b). */
  readonly send: SendToTvDeps;
  /** The Accounts manager's top action and menu entry (US-05b). */
  readonly entry: SendToTvEntry;
}

export function createHandoffSlot(deps: HandoffSlotDeps): HandoffSlot {
  const { services, session, clock } = deps;
  const known = writable<HandoffAvailability>('unknown');
  const available: ReadableStore<HandoffAvailability> = {
    get: () => known.get(),
    subscribe: (listener) => known.subscribe(listener),
  };
  let made: Promise<HandoffService> | null = null;
  const load = (): Promise<HandoffService> => {
    if (made === null) {
      const loading = import('./handoff-parts.ts').then((m) => m.createHandoff(deps));
      made = loading;
      loading.catch(() => {
        if (made === loading) made = null;
      });
    }
    return made;
  };
  return {
    available,
    settle(capabilities) {
      known.set(capabilities?.features.handoff === true ? 'yes' : 'no');
    },
    load,
    send: {
      available,
      accounts: services.session.accounts,
      sender: load,
      form: {
        draft: (fields) =>
          services.accounts.draft('xtream', {
            baseUrl: fields.server,
            username: fields.username,
            password: fields.password,
          }),
        parsePaste: (text) => session.parsePaste(text),
        cleanServer: (text) => session.cleanServer(text),
        nickname: (server) => nicknameOf(server, clock.now()),
      },
      manage: ACCOUNTS_PATH,
      welcome: WELCOME_PATH,
    },
    entry: {
      shown: derived([available], ([now]) => now === 'yes'),
      path: sendToTvPath,
    },
  };
}
