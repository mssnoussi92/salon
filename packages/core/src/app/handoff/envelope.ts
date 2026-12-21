// The handoff's bodies as this build reads and writes them (CORE-17; ADR-0012 §1, §3; OD-16): the
// envelope, version 2, with 1 to 20 accounts in the phone's order, and the TV's session.
// Only until the contract PR `CORE-01c`: `HandoffEnvelope` in core/ports and `HandoffEnvelopeSchema`
// in core/schemas are still version 1, with one `account`, which nothing ever sent. When it lands,
// the envelope's type and schema here go (the companion's copy too, CMP-02), and ./calls.ts takes
// the port's. The shapes are ADR-0012's, word for word.
import * as v from 'valibot';
import { SOURCE_TYPES, type SourceSecrets, type SourceType } from '../../domain/index.ts';
import { SourceSecretsSchema } from '../../schemas/index.ts';

/** The saved accounts Salon supports (US-06 AC2), so the phone's "All" always fits (ADR-0012 §6). */
export const HANDOFF_MAX_ACCOUNTS = 20;

/** One account in a handoff. */
export interface HandoffAccountV2 {
  readonly sourceType: SourceType;
  readonly nickname?: string;
  /** Credential-free: the source type parses it (ONB-02). */
  readonly config: unknown;
  readonly secrets: SourceSecrets;
}

/** What the phone sends: in the companion's memory only, read once, never logged. */
export interface HandoffEnvelopeV2 {
  readonly v: 2;
  readonly enc: 'none';
  readonly accounts: readonly HandoffAccountV2[];
}

export const HandoffEnvelopeV2Schema = v.object({
  v: v.literal(2),
  enc: v.literal('none'),
  accounts: v.pipe(
    v.array(
      v.object({
        sourceType: v.picklist(SOURCE_TYPES),
        nickname: v.exactOptional(v.string()),
        config: v.unknown(),
        secrets: SourceSecretsSchema,
      }),
    ),
    v.minLength(1),
    v.maxLength(HANDOFF_MAX_ACCOUNTS),
  ),
});

/** Six digits: what the TV shows and the phone's person types. */
export const HANDOFF_CODE = /^\d{6}$/;

/** `HandoffSession` (core/ports/companion.ts). */
export const HandoffSessionSchema = v.object({
  code: v.pipe(v.string(), v.regex(HANDOFF_CODE)),
  pollToken: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.number(),
});
