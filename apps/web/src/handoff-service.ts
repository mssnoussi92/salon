// The HandoffService's lazy chunk (US-05a; CORE-17; 04 B7): CORE-17's service over the companion's
// three calls, with Valibot for what comes back. Loaded the first time Receive from my phone
// opens (./handoff.ts), never at start; each opening gets its own receiver.
import {
  createHandoffCalls,
  createHandoffService,
  type HandoffHttp,
  type HandoffReceiver,
  type HandoffServiceDeps,
} from '@salon/core/app';

export interface ReceiverMakerDeps extends Omit<HandoffServiceDeps, 'calls'> {
  readonly http: HandoffHttp;
  /** `/api/v1` on the web (CORE-12). */
  readonly baseUrl: string;
}

/** One service for the page; a new receiver, which asks for a code at once, per call. */
export function receiverMaker(deps: ReceiverMakerDeps): () => HandoffReceiver {
  const { http, baseUrl, ...rest } = deps;
  const service = createHandoffService({ ...rest, calls: createHandoffCalls({ http, baseUrl }) });
  return () => service.receive();
}
