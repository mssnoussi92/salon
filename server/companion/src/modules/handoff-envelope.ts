// The handoff's envelope, version 2 (ADR-0012 §3, OD-16): 1 to 20 accounts in the phone's order.
// Only until the contract PR `CORE-01c`: `HandoffEnvelopeSchema` in core/schemas still has version
// 1 with one `account`, which nothing ever sent. When it changes, this file and the `valibot` line
// of package.json go, and handoff.ts imports the core's schema and type.
import { SOURCE_TYPES } from '@salon/core/domain';
import { SourceSecretsSchema } from '@salon/core/schemas';
import * as v from 'valibot';

/** The saved accounts Salon supports (US-06 AC2), so the phone's "All" always fits. */
export const HANDOFF_MAX_ACCOUNTS = 20;

/** Unknown keys are dropped. `config` is the source type's own; the TV parses it (ONB-02). */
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

export type HandoffEnvelopeV2 = v.InferOutput<typeof HandoffEnvelopeV2Schema>;
