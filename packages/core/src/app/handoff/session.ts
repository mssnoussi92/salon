// The TV's session as the companion gives it (CORE-17; ADR-0012 §1): the six digits it shows and
// the token it polls with. The envelope is the core's: `HandoffEnvelope` (core/ports) and
// `HandoffEnvelopeSchema` (core/schemas), one of each for the phone, the TV and the companion.
import * as v from 'valibot';

/** Six digits: what the TV shows and the phone's person types. */
export const HANDOFF_CODE = /^\d{6}$/;

/** `HandoffSession` (core/ports/companion.ts). */
export const HandoffSessionSchema = v.object({
  code: v.pipe(v.string(), v.regex(HANDOFF_CODE)),
  pollToken: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.number(),
});
