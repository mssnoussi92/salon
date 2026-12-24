// @salon/core/sources/xtream (04 §7.2): the Xtream source behind the SourceProvider port
// (ADR-0004). CORE-04a: the factory's pure half (address clean-up, smart paste, sourceKey, the
// config/secrets split). CORE-04b: the provider's account check, category lists and items.
// CORE-04c: details, now/next, resolvePlayback, the listAllItems role guard, and the factory's
// `create()`. Used by the data runtime and core/app (AccountService); never by ui or features
// (depcruise `ui-uses-services-only`). CMP-03a: `holdsSecret`, for the texts of the companion's index
// files.
export {
  MAX_CREDENTIAL_LENGTH,
  parseXtreamConfig,
  splitXtreamAccount,
  xtreamSourceKey,
} from './config.ts';
export type { XtreamAccountParts, XtreamConfig, XtreamSecrets } from './config.ts';
export { xtreamDataFactory, xtreamFactory } from './factory.ts';
export { MAX_PASTE_LENGTH, parseXtreamPaste } from './paste.ts';
export { createXtreamProvider, XTREAM_PAGE_SIZE } from './provider.ts';
export type { XtreamSession } from './provider.ts';
export { MAX_SERVER_INPUT_LENGTH, normaliseServerUrl, SERVER_URL_CHANGES } from './server-url.ts';
export type { CleanServerUrl, FoundCredentials, ServerUrlChange } from './server-url.ts';
export { holdsSecret } from './values.ts';
