// Accounts, their secrets and their status (03 §3.4.1, §5.2, §5.6; ADR-0007 §2, §6).
// Contract file (CORE-01): changed only through a contract PR.
import type { SourceType } from './catalogue.ts';
import type { AccountId, IndexId, LibraryKey, SourceKey } from './ids/index.ts';

/**
 * Credentials of one account. They exist in exactly three places: the SecretStore, the active
 * source session in the data worker's memory, and the request being sent (03 §3.1 rule 6).
 * Never in a log, a library record, a route, a fixture or a report.
 */
export interface SourceSecrets {
  readonly username?: string;
  readonly password?: string;
  /** Stalker (Later). */
  readonly mac?: string;
  /** Stalker (Later). */
  readonly token?: string;
}

export const ACCOUNT_STATES = ['active', 'expired', 'banned', 'disabled', 'unknown'] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

/** The result of an account check (`user_info`, ONB-06). Holds no secret. */
export interface AccountStatus {
  readonly state: AccountState;
  /** The provider's own word: in the status chip when `state` is `unknown` (UX §2.3), and in Details. */
  readonly rawState?: string;
  /** Epoch ms; null = no expiry. */
  readonly expiresAt?: number | null;
  readonly isTrial?: boolean;
  readonly maxConnections?: number;
  /**
   * `active_cons`. Shown in Diagnostics (DIAG-01) for information only: the app never decides
   * anything from it, so no account-busy check before a start and no part of ACCOUNT_BUSY (OD-08,
   * G0-13; the owner found it wrong on the QA accounts).
   */
  readonly activeConnections?: number;
  readonly allowedFormats?: readonly string[];
  readonly createdAt?: number;
  readonly serverTimezone?: string;
  /** Server time minus device time (US-09 AC3). */
  readonly clockOffsetMs?: number;
  readonly message?: string;
  readonly checkedAt: number;
}

/**
 * The stored account record (`salon-library/accounts`, 03 §5.2). No secrets: on the web they live
 * in the `secrets` store behind the SecretStore port, in a later APK in the Keystore.
 */
export interface Account {
  readonly id: AccountId;
  readonly sourceType: SourceType;
  readonly nickname: string;
  /** Credential-free configuration, parsed by the SourceFactory of `sourceType` (Xtream: `{ baseUrl }`). */
  readonly config: unknown;
  readonly sourceKey: SourceKey;
  /** The SourceKey at creation; kept by "replace in place" (LIB-05). */
  readonly libraryKey: LibraryKey;
  readonly order: number;
  readonly isActive: boolean;
  readonly status: AccountStatus;
  /** v0.2: the companion's search index for this account. */
  readonly indexRef?: { readonly indexId: IndexId; readonly builtAt: number };
  readonly createdAt: number;
  readonly updatedAt: number;
}
