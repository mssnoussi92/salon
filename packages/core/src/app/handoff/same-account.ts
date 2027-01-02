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

/** The saved accounts on some servers. */
export interface SavedThere {
  /** By identity: the first in Accounts' order for each. */
  readonly known: ReadonlyMap<string, AccountId>;
  /**
   * Their secrets are gone, or can't be read now (AND-03b). Nobody can tell whose they were, and the
   * login may be fine at the next start: they match nothing, and only a person may replace one.
   */
  readonly lost: ReadonlySet<AccountId>;
}

export async function savedOn(
  servers: ReadonlySet<SourceKey>,
  deps: Pick<HandoffServiceDeps, 'session' | 'account' | 'secrets'>,
): Promise<SavedThere> {
  const known = new Map<string, AccountId>();
  const lost = new Set<AccountId>();
  for (const { id } of deps.session.accounts.get()) {
    const server = deps.account(id)?.sourceKey;
    if (server === undefined || !servers.has(server)) continue;
    const stored = await deps.secrets.get(id).catch(() => undefined);
    if (!holdsSecrets(stored)) lost.add(id);
    const identity = identityOf(server, stored?.username);
    if (identity !== null && !known.has(identity)) known.set(identity, id);
  }
  return { known, lost };
}
