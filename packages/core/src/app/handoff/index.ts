// Phone-to-TV login (CORE-17; ONB-05, SRV-19; ADR-0012; 03 §4.7): the companion's three calls, the
// TV's side (`receive`) and the phone's (`send`, `sendNew`), for one or several accounts at once.
// Nothing here runs without the companion: a screen makes the service only while
// `capabilities.features.handoff` is `true`, in its own lazy chunk (Valibot comes with it).
import { createReceiver } from './receive.ts';
import { createSender } from './send.ts';
import type { HandoffService, HandoffServiceDeps } from './types.ts';

export {
  createHandoffCalls,
  type HandoffCalls,
  type HandoffCallsDeps,
  type HandoffHttp,
  type HandoffRequest,
} from './calls.ts';
export { HANDOFF_MAX_ACCOUNTS, type HandoffAccountV2, type HandoffEnvelopeV2 } from './envelope.ts';
export type {
  HandoffReceiver,
  HandoffService,
  HandoffServiceDeps,
  KeepOutcome,
  NewAccountSent,
  NewAccountToSend,
  ReceivedAccount,
  ReceivedCounts,
  ReceivedResult,
  ReceiveState,
  ReplaceOffer,
  SendOutcome,
  SendProblem,
} from './types.ts';

export function createHandoffService(deps: HandoffServiceDeps): HandoffService {
  return { ...createSender(deps), receive: () => createReceiver(deps) };
}
