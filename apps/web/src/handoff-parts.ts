// The phone-to-TV login's parts (US-05b; CORE-17; ADR-0012), a lazy chunk the slot (./handoff.ts)
// loads at the first ask: the companion's three handoff calls through the main thread's fetch
// transport, at the same origin's `/api/v1` (no new host, US-58 AC1), and the HandoffService over
// the saved accounts (CORE-11a) and the SecretStore (CORE-08). The code is in a URL and the poll
// token in a header: neither is logged; the logger masks every draft's credentials.
import {
  createHandoffCalls,
  createHandoffService,
  type AccountServices,
  type HandoffService,
} from '@salon/core/app';
import type { Clock, HttpTransport, Logger, SecretStore } from '@salon/core/ports';

export interface HandoffPartsDeps {
  readonly services: Pick<AccountServices, 'accounts' | 'session' | 'account'>;
  readonly secrets: Pick<SecretStore, 'get'>;
  /** The companion's transport (CORE-12's): the browser fetch on the main thread. */
  readonly http: HttpTransport;
  /** `Platform.companionBaseUrl()`: `/api/v1`. */
  readonly baseUrl: string;
  readonly clock: Clock;
  readonly log: Logger;
}

export function createHandoff(deps: HandoffPartsDeps): HandoffService {
  const { services } = deps;
  return createHandoffService({
    calls: createHandoffCalls({ http: deps.http, baseUrl: deps.baseUrl }),
    accounts: services.accounts,
    session: services.session,
    account: services.account,
    secrets: deps.secrets,
    clock: deps.clock,
    log: deps.log,
  });
}
