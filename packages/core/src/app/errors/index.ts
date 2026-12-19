// The error taxonomy (US-51a; DIAG-03, SEC-02; 03 §6.1): code + op → condition and actions, and
// the Details line. The words are the UI's (`ui/features/errors`). The busy start's retry, as the
// player tells it (US-51b).
export { watchBusyRetry, type BusyRefusal, type BusyRetryWatch } from './busy-retry.ts';
export { errorDetailsOf } from './details.ts';
export {
  describeError,
  ERROR_ACTIONS,
  ERROR_CONDITIONS,
  ERROR_TABLE,
  placeOf,
  type AutoRetry,
  type ErrorAction,
  type ErrorCondition,
  type ErrorContext,
  type ErrorDescription,
  type ErrorFacts,
  type ErrorPlace,
  type ErrorRow,
} from './table.ts';
