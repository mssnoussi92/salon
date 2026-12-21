// The handoff's calls (CORE-17; ADR-0012 §1; 03 §6.2): what goes to the companion, and what each
// answer means. A transport the test answers; the real companion answers in
// server/companion/src/modules/handoff-service.test.ts. Placeholders only (rule 2).
import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { fail } from '../../domain/index.ts';
import type { HandoffSession, HttpResponse, HttpTransport } from '../../ports/index.ts';
import { createHandoffCalls, type HandoffHttp, type HandoffRequest } from './calls.ts';
import {
  HANDOFF_MAX_ACCOUNTS,
  HandoffEnvelopeV2Schema,
  HandoffSessionSchema,
  type HandoffEnvelopeV2,
} from './envelope.ts';
import { TOKEN, envelopeOf, sentAccount } from './handoff.test-support.ts';

const SESSION: HandoffSession = { code: '482913', pollToken: TOKEN, expiresAt: 1 };

function answer(
  status: number,
  body: unknown = '',
  extra: Partial<HttpResponse> = {},
): HttpResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, finalUrl: 'http://192.0.2.10', text: () => Promise.resolve(text), ...extra };
}

function setup(...answers: readonly (HttpResponse | Error)[]) {
  const requests: HandoffRequest[] = [];
  const left = [...answers];
  const http: HandoffHttp = {
    send(request) {
      requests.push(request);
      const next = left.shift() ?? fail('PROVIDER_UNREACHABLE', request.op);
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
  };
  return { calls: createHandoffCalls({ http, baseUrl: '/api/v1/' }), requests };
}

const signal = new AbortController().signal;
const envelope = envelopeOf(sentAccount('USER'));
const cut: Partial<HttpResponse> = {
  text: () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'receive-handoff')),
};

describe('the shapes', () => {
  it('the schemas give the types the calls promise, and any platform transport carries them', () => {
    expectTypeOf<v.InferOutput<typeof HandoffEnvelopeV2Schema>>().toExtend<HandoffEnvelopeV2>();
    expectTypeOf<v.InferOutput<typeof HandoffSessionSchema>>().toExtend<HandoffSession>();
    expectTypeOf<HttpTransport>().toExtend<HandoffHttp>();
  });
});

describe('open', () => {
  it('posts an empty JSON object, once, and gives the code and its token', async () => {
    const { calls, requests } = setup(answer(200, SESSION));
    await expect(calls.open()).resolves.toEqual(SESSION);
    expect(requests).toEqual([
      {
        url: '/api/v1/handoff/sessions',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        timeoutMs: 10_000,
        maxBytes: 64_000,
        priority: 'user',
        retry: 'never',
        endpoint: 'handoff-open',
        op: 'receive-handoff',
      },
    ]);
  });

  it.each([
    ['no companion (Caddy’s 404)', answer(404, 'Not found'), { httpStatus: 404 }],
    ['16 codes open', answer(503, { error: 'too-many-codes' }), { httpStatus: 503 }],
    ['too many requests', answer(429, { error: 'rate-limited' }), { httpStatus: 429 }],
    ['a page that isn’t the companion’s', answer(200, '<html>'), { httpStatus: 200 }],
    ['a code of another shape', answer(200, { ...SESSION, code: '4829' }), { httpStatus: 200 }],
    ['no answer', fail('PROVIDER_UNREACHABLE', 'receive-handoff', { details: 'timeout' }), {}],
  ])('says the companion isn’t there on %s', async (_, given, more) => {
    const { calls } = setup(given);
    await expect(calls.open()).rejects.toMatchObject({
      error: { code: 'COMPANION_UNAVAILABLE', op: 'receive-handoff', ...more },
    });
  });

  it('says the device is offline when it is', async () => {
    const { calls } = setup(fail('DEVICE_OFFLINE', 'receive-handoff'));
    await expect(calls.open()).rejects.toMatchObject({ error: { code: 'DEVICE_OFFLINE' } });
  });
});

describe('poll', () => {
  it('asks with the token in its header, and nothing has come on a 204', async () => {
    const { calls, requests } = setup(answer(204));
    await expect(calls.poll('482913', TOKEN, signal)).resolves.toBeNull();
    expect(requests).toEqual([
      {
        url: '/api/v1/handoff/sessions/482913',
        method: 'GET',
        headers: { 'X-Poll-Token': TOKEN },
        signal,
        timeoutMs: 5_000,
        maxBytes: 64_000,
        priority: 'user',
        retry: 'never',
        endpoint: 'handoff-poll',
        op: 'receive-handoff',
      },
    ]);
  });

  it('gives the accounts, without what this build doesn’t know', async () => {
    const { calls } = setup(answer(200, { ...envelope, later: 1 }));
    await expect(calls.poll('482913', TOKEN, signal)).resolves.toEqual(envelope);
  });

  it.each([
    ['another version', { ...envelope, v: 3 }, 'v'],
    ['an encryption', { ...envelope, enc: 'x25519-xsalsa20poly1305' }, 'enc'],
    ['no account', { ...envelope, accounts: [] }, 'accounts'],
    [
      '21 accounts',
      envelopeOf(...Array.from({ length: HANDOFF_MAX_ACCOUNTS + 1 }, () => sentAccount('USER'))),
      'accounts',
    ],
    [
      'a password that isn’t text',
      envelopeOf({ ...sentAccount('USER'), secrets: { password: 7 as unknown as string } }),
      'accounts.0.secrets.password',
    ],
  ])('refuses %s, naming the field and nothing of it', async (_, body, details) => {
    const { calls } = setup(answer(200, body));
    await expect(calls.poll('482913', TOKEN, signal)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'receive-handoff', details },
    });
  });

  it.each([
    ['the companion’s 404', answer(404, { error: 'unknown-code' }), 'HANDOFF_CODE_EXPIRED'],
    ['a 410', answer(410, { error: 'code-used' }), 'HANDOFF_CODE_EXPIRED'],
    ['a 404 that isn’t the companion’s', answer(404, 'Not found'), 'COMPANION_UNAVAILABLE'],
    ['Caddy’s 502', answer(502), 'COMPANION_UNAVAILABLE'],
    ['too many requests', answer(429, { error: 'rate-limited' }), 'COMPANION_UNAVAILABLE'],
    ['an answer cut short', answer(200, '', cut), 'COMPANION_UNAVAILABLE'],
  ] as const)('%s: %s', async (_, given, code) => {
    const { calls } = setup(given);
    await expect(calls.poll('482913', TOKEN, signal)).rejects.toMatchObject({ error: { code } });
  });
});

describe('send', () => {
  it('puts the envelope as JSON, once', async () => {
    const { calls, requests } = setup(answer(204));
    await expect(calls.send('482913', envelope)).resolves.toBeUndefined();
    expect(requests).toEqual([
      {
        url: '/api/v1/handoff/sessions/482913',
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
        timeoutMs: 10_000,
        maxBytes: 64_000,
        priority: 'user',
        retry: 'never',
        endpoint: 'handoff-send',
        op: 'send-handoff',
      },
    ]);
  });

  it('is done with the 204, whatever happens to the rest of the answer', async () => {
    const { calls } = setup(answer(204, '', cut));
    await expect(calls.send('482913', envelope)).resolves.toBeUndefined();
  });

  it.each([
    [answer(404, { error: 'unknown-code' }), { code: 'HANDOFF_CODE_EXPIRED', httpStatus: 404 }],
    [answer(410, { error: 'code-used' }), { code: 'HANDOFF_CODE_EXPIRED', httpStatus: 410 }],
    [
      answer(429, { error: 'rate-limited' }, { retryAfterMs: 60_000 }),
      { code: 'HANDOFF_RATE_LIMITED', httpStatus: 429, retryAfterMs: 60_000 },
    ],
    [answer(404, 'Not found'), { code: 'COMPANION_UNAVAILABLE', httpStatus: 404 }],
    [answer(503), { code: 'COMPANION_UNAVAILABLE', httpStatus: 503 }],
    [answer(400, { error: 'invalid-body' }), { code: 'COMPANION_UNAVAILABLE', httpStatus: 400 }],
    [
      fail('PROVIDER_UNREACHABLE', 'send-handoff', { details: 'timeout' }),
      { code: 'COMPANION_UNAVAILABLE', details: 'timeout' },
    ],
  ])('names a refusal by its code (%#)', async (given, error) => {
    const { calls } = setup(given);
    await expect(calls.send('482913', envelope)).rejects.toMatchObject({
      error: { op: 'send-handoff', ...error },
    });
  });
});
