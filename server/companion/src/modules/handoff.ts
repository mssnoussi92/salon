// The phone-to-TV handoff (CMP-02; ADR-0012, SRV-19, US-05 AC4–AC6; 03 §4.7): the TV opens a code,
// the phone sends its accounts to that code, the TV's next poll takes them, once.
// - In memory only: this map, for 10 minutes at most. A restart loses the open codes, by design.
// - Never logged: a refusal names fields, and a log line has the route's template (log.ts).
// - Reading needs the poll token, which only the TV has. A guessed code can only send, and the TV
//   checks and shows every account before it keeps one.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { HandoffSession } from '@salon/core/ports';
import { ApiError } from '../errors.ts';
import { HandoffEnvelopeV2Schema, type HandoffEnvelopeV2 } from './handoff-envelope.ts';
import type { CompanionModule } from './module.ts';

/** How long a code lives, and the longest an account stays here (ADR-0012 §6). */
export const CODE_LIFETIME_MS = 10 * 60_000;
/** 20 accounts with every field at its limit are about 24 KB. */
export const ENVELOPE_LIMIT = 32 * 1024;
/** Together at most 512 KB of envelopes. A household opens one or two. */
export const MAX_OPEN_CODES = 16;
/** US-05 AC5: after this many wrong codes within a minute, the address waits a minute. */
export const MAX_WRONG_CODES = 5;
export const WRONG_CODE_WINDOW_MS = 60_000;

interface OpenCode {
  readonly pollToken: Buffer;
  /** null until the phone has sent. */
  envelope: HandoffEnvelopeV2 | null;
  readonly expiry: NodeJS.Timeout;
}

/** Counts wrong codes per client address, exactly (a whole tailnet is one IPv6 /64). */
function createWrongCodes(now: () => number) {
  const byAddress = new Map<string, { times: readonly number[]; forget: NodeJS.Timeout }>();
  return {
    /** From the fifth wrong code within a minute until a minute after it. */
    isBlocked: (address: string): boolean =>
      (byAddress.get(address)?.times.length ?? 0) >= MAX_WRONG_CODES,

    /** A blocked address isn't counted any further, so its entry ends a minute after the fifth. */
    count(address: string): void {
      const at = now();
      const before = byAddress.get(address);
      clearTimeout(before?.forget);
      const recent = (before?.times ?? []).filter((time) => at - time < WRONG_CODE_WINDOW_MS);
      const forget = setTimeout(() => byAddress.delete(address), WRONG_CODE_WINDOW_MS).unref();
      byAddress.set(address, { times: [...recent, at], forget });
    },
  };
}

function isToken(expected: Buffer, given: string | readonly string[] | undefined): boolean {
  const bytes = Buffer.from(typeof given === 'string' ? given : '');
  return bytes.length === expected.length && timingSafeEqual(bytes, expected);
}

export const handoff: CompanionModule = {
  name: 'handoff',
  feature: 'handoff',
  routes(app, { now, counts }) {
    const open = new Map<string, OpenCode>();
    const wrongCodes = createWrongCodes(now);
    counts.set('handoffCodes', () => open.size);

    // The TV asks for a code. Its body is an empty object (the JSON type is the CSRF guard), and
    // nothing reads it.
    app.post('/sessions', (): HandoffSession => {
      if (open.size >= MAX_OPEN_CODES) throw new ApiError(503, 'too-many-codes');
      let code: string;
      do code = String(randomInt(1_000_000)).padStart(6, '0');
      while (open.has(code));
      const pollToken = randomBytes(16).toString('hex');
      open.set(code, {
        pollToken: Buffer.from(pollToken),
        envelope: null,
        expiry: setTimeout(() => open.delete(code), CODE_LIFETIME_MS).unref(),
      });
      return { code, pollToken, expiresAt: now() + CODE_LIFETIME_MS };
    });

    // The phone sends. The limit is checked and counted here in one step, so requests sent at the
    // same moment can't all pass it; the body is checked before and says nothing about the code.
    app.put<{ Params: { code: string }; Body: HandoffEnvelopeV2 }>(
      '/sessions/:code',
      { bodyLimit: ENVELOPE_LIMIT, schema: { body: HandoffEnvelopeV2Schema } },
      (request, reply) => {
        if (wrongCodes.isBlocked(request.ip)) {
          reply.header('retry-after', WRONG_CODE_WINDOW_MS / 1000);
          throw new ApiError(429, 'rate-limited');
        }
        const session = open.get(request.params.code);
        if (session === undefined) {
          wrongCodes.count(request.ip);
          throw new ApiError(404, 'unknown-code');
        }
        // Sent twice, or by two phones: the first one counts, and the TV hasn't read it yet.
        if (session.envelope !== null) throw new ApiError(410, 'code-used');
        session.envelope = request.body;
        return reply.code(204).send();
      },
    );

    // The TV polls, every 2 s. A wrong token gets the answer of an unknown code, so asking here
    // tells nobody which codes are open; that is why it isn't counted as a wrong code either. No
    // HEAD: Fastify would run this for it, and the accounts would be gone without being read.
    app.get<{ Params: { code: string } }>(
      '/sessions/:code',
      { exposeHeadRoute: false },
      (request, reply) => {
        const { code } = request.params;
        const session = open.get(code);
        if (session === undefined || !isToken(session.pollToken, request.headers['x-poll-token'])) {
          throw new ApiError(404, 'unknown-code');
        }
        if (session.envelope === null) return reply.code(204).send();
        clearTimeout(session.expiry);
        open.delete(code);
        return session.envelope;
      },
    );
  },
};
