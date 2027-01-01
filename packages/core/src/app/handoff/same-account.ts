// "The same server and the same user name is the same account" (CORE-17; ADR-0012 §9): what the
// TV matches a received account by, and how the phone never sends one twice. The server is the
// SourceKey (scheme, host, port); the user name is compared exactly, after trimming. An identity
// holds a user name: it stays in the call that compares it, and is never shown or logged.
import type { AccountId, SourceKey, SourceSecrets, SourceType } from '../../domain/index.ts';
import { holdsSecrets } from '../accounts/rules.ts';
import { ACCOUNT_SOURCES, sourceOf } from '../accounts/sources.ts';
import type { AccountDraft, AccountService } from '../accounts/types.ts';
import type { HandoffServiceDeps } from './types.ts';

/**
 * An account's stored or received parts as a login form's draft, cleaned up and checked field by
 * field as one (ONB-02); null when a field is missing or isn't one. Its credentials are masked in
 * every log line from here on (`AccountService.draft`).
 */
export function draftFrom(
  accounts: Pick<AccountService, 'draft'>,
  parts: {
    readonly sourceType: SourceType;
    readonly config: unknown;
    readonly secrets: SourceSecrets | undefined;
  },
): AccountDraft | null {
  const config = typeof parts.config === 'object' ? parts.config : null;
  const made = accounts.draft(parts.sourceType, { ...config, ...parts.secrets });
  return made.ok ? made.value : null;
}

/** The draft's server, or null when its config isn't one of its source type. */
export function serverOf(
  draft: AccountDraft,
  sources: HandoffServiceDeps['sources'] = ACCOUNT_SOURCES,
): SourceKey | null {
  return sourceOf(sources, draft.sourceType)?.read(draft.config)?.sourceKey ?? null;
}

/** The account's identity; null without a user name: such an account matches none. */
export function identityOf(server: SourceKey, username: string | undefined): string | null {
  const user = username?.trim() ?? '';
  return user === '' ? null : `${server} ${user}`;
}

/** An account looked for among the saved ones. */
export interface Wanted {
  readonly server: SourceKey;
  /** `identityOf`. */
  readonly identity: string | null;
}

/**
 * The saved accounts on the servers of `wanted`, by identity: the first in Accounts' order for each.
 * Nobody can tell whose one was when its secrets are gone or can't be read (AND-03b). Alone in that
 * case on its server, it is the one wanted account there that is nobody else's, if there is one only:
 * keeping it repairs the account instead of leaving it dead beside a second one. Otherwise it matches
 * nothing.
 */
export async function savedOn(
  wanted: readonly Wanted[],
  deps: Pick<HandoffServiceDeps, 'session' | 'account' | 'secrets'>,
): Promise<ReadonlyMap<string, AccountId>> {
  const servers = new Set(wanted.map(({ server }) => server));
  const found = new Map<string, AccountId>();
  const lost: { readonly id: AccountId; readonly server: SourceKey }[] = [];
  for (const { id } of deps.session.accounts.get()) {
    const server = deps.account(id)?.sourceKey;
    if (server === undefined || !servers.has(server)) continue;
    const stored = await deps.secrets.get(id).catch(() => undefined);
    if (!holdsSecrets(stored)) lost.push({ id, server });
    const identity = identityOf(server, stored?.username);
    if (identity !== null && !found.has(identity)) found.set(identity, id);
  }
  for (const { id, server } of lost) {
    if (lost.some((other) => other.server === server && other.id !== id)) continue;
    const there = wanted.filter((each) => each.server === server).map((each) => each.identity);
    const [one, ...more] = new Set(there.filter((each) => each !== null && !found.has(each)));
    if (one != null && more.length === 0) found.set(one, id);
  }
  return found;
}
