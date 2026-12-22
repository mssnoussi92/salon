// The HandoffService's lazy chunk (US-05a, US-05b; CORE-17; 04 B7): CORE-17's service over the
// companion's three calls, with Valibot for what comes back. Loaded the first time Receive from my
// phone opens or Send to TV sends (./handoff.ts), never at start; one service for the page, a new
// receiver per S04 opening.
import {
  createHandoffCalls,
  createHandoffService,
  type HandoffService,
  type HandoffServiceDeps,
} from '@salon/core/app';
import type { HttpTransport } from '@salon/core/ports';

export interface WebHandoffDeps extends Omit<HandoffServiceDeps, 'calls'> {
  readonly http: HttpTransport;
  /** `/api/v1` on the web (CORE-12). */
  readonly baseUrl: string;
}

/** The page's HandoffService: `receive()` asks for a code at once; `send` and `sendNew` the phone's. */
export function webHandoffService(deps: WebHandoffDeps): HandoffService {
  const { http, baseUrl, ...rest } = deps;
  return createHandoffService({ ...rest, calls: createHandoffCalls({ http, baseUrl }) });
}
