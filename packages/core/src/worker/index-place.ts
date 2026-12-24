// Where an account's index is, told to the data worker (CMP-05). The account's record is on the main
// thread and says it (`Account.indexRef`); the worker reads a category too large for the device from
// there. Sent before each call that may need it, so the worker knows it when the call comes: messages
// arrive in their order. It has no `rpc` field, so the RPC ends ignore it, as the boot message.
import type { IndexPlace } from '../data/index.ts';
import type { AccountId } from '../domain/index.ts';

const TAG = 'salonIndexPlace';

interface PlaceMessage {
  readonly [TAG]: 1;
  readonly accountId: AccountId;
  /** Absent: none is known, or not any more. */
  readonly place?: IndexPlace;
}

export const placeMessage = (accountId: AccountId, place?: IndexPlace): PlaceMessage => ({
  [TAG]: 1,
  accountId,
  ...(place === undefined ? {} : { place }),
});

/** Undefined for every other message. Both ends are of one build: nothing more is checked. */
export function readPlace(data: unknown): PlaceMessage | undefined {
  const message = Object(data) as PlaceMessage;
  return message[TAG] === 1 ? message : undefined;
}
