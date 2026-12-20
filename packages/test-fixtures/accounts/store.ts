// A FixtureStore for one account catalogue (QA-02b): what the responder (src/xtream/responder.ts)
// reads to answer `player_api.php` for that account's panel. The account answers and the error
// pages are the hand-written ones, with the account's own user name and password in `user_info`;
// every category, list, detail and short EPG comes from the catalogue, never from the standard
// fixtures or QA-04's catalogue; the `huge` scenario's body is the base store's.
// No Node built-ins here: the base store is injected (nodeFixtureStore on Node).
import type { FixtureParams, XtreamAction } from '../src/xtream/constants.ts';
import type { FixtureStore } from '../src/xtream/responder.ts';
import { MOCK_ACCOUNT_CATALOGUES, type MockCatalogueName } from './catalogues.ts';
import { accountAnswer } from './xtream.ts';

export interface AccountFixtureStoreOptions {
  /** Reads `account/` and `errors/` fixtures and builds the huge body. */
  readonly base: FixtureStore;
  /** The clock of the short EPG. Default `Date.now`. */
  readonly now?: () => number;
}

/** `account/active.json` and the others, with this account's credentials in `user_info`. */
function withCredentials(text: string, username: string, password: string): string {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || !('user_info' in value)) return text;
  const user = value.user_info;
  if (typeof user !== 'object' || user === null || !('username' in user)) return text;
  return `${JSON.stringify({ ...value, user_info: { ...user, username, password } }, null, 2)}\n`;
}

/** A value as body pieces: one per list item, as nodeFixtureStore sends them. */
function toPieces(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [JSON.stringify(value)];
  if (value.length === 0) return ['[]'];
  const pieces = value.map((item, i) => `${i === 0 ? '[' : ','}${JSON.stringify(item)}`);
  pieces.push(']');
  return pieces;
}

export function accountFixtureStore(
  name: MockCatalogueName,
  options: AccountFixtureStoreOptions,
): FixtureStore {
  const catalogue = MOCK_ACCOUNT_CATALOGUES[name];
  const { username, password } = catalogue.credentials;
  const now = options.now ?? Date.now;
  return {
    file(path: string): string | undefined {
      if (path.startsWith('errors/')) return options.base.file(path);
      if (!path.startsWith('account/')) return undefined;
      const text = options.base.file(path);
      return text === undefined ? undefined : withCredentials(text, username, password);
    },
    generated(action: XtreamAction, params: FixtureParams): readonly string[] | undefined {
      const value = accountAnswer(catalogue, action, params, now());
      return value === undefined ? undefined : toPieces(value);
    },
    huge: () => options.base.huge(),
  };
}
