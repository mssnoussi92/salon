// @salon/platform-web/exchange: what the Android app's transport shares with this one (AND-03): the
// timer, the aborts, the byte guard over the body, `Retry-After`. Not in the package's own index: only
// that transport takes it.
export { Exchange, readBody } from './fetch-transport.ts';
export { retryAfterMs } from './retry-after.ts';
