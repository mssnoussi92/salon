// The handoff over HTTP with `inject()` (CMP-02; ADR-0012; US-05 AC4–AC6): read once, ten minutes,
// the poll token, five wrong codes, the limits, and nothing of it in the log. Every value is
// invented. Only the timers and the date are fake: Fastify's own steps run as they are.
import { HANDOFF_MAX_ACCOUNTS } from '@salon/core/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAN_CLIENT,
  TAILNET_CLIENT,
  ask,
  testApp,
  type Ask,
  type TestApp,
} from '../test-support.ts';
import {
  CODE_LIFETIME_MS,
  ENVELOPE_LIMIT,
  MAX_OPEN_CODES,
  MAX_WRONG_CODES,
  WRONG_CODE_WINDOW_MS,
} from './handoff.ts';

/** Draws the digits of the codes: at random, as on the server, unless a test says which. */
const draw = vi.hoisted(() => vi.fn<(max: number) => number>());
vi.mock(import('node:crypto'), async (original) => {
  const actual = await original();
  draw.mockImplementation((max) => actual.randomInt(max));
  return { ...actual, randomInt: draw as unknown as typeof actual.randomInt };
});

const SESSIONS = '/api/v1/handoff/sessions';
const PHONE = TAILNET_CLIENT;
const NOW = 1_797_000_000_000;

let test: TestApp;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
  test = await testApp();
});
afterEach(async () => {
  await test.app.close();
  vi.useRealTimers();
});

interface Session {
  readonly code: string;
  readonly pollToken: string;
  readonly expiresAt: number;
}

const account = (n: number) => ({
  sourceType: 'xtream',
  nickname: `Trial ${String(n)}`,
  config: { baseUrl: `http://provider${String(n)}.example:8080` },
  secrets: { username: `blue-heron-${String(n)}`, password: `quiet-otter-${String(n)}` },
});
/** What a phone sends: `count` accounts, in its order. */
const envelope = (count = 1) => ({
  v: 2,
  enc: 'none',
  accounts: Array.from({ length: count }, (_, i) => account(i + 1)),
});

const post = (options: Ask = {}) =>
  ask(test.app, {
    method: 'POST',
    url: SESSIONS,
    payload: '{}',
    headers: { 'content-type': 'application/json' },
    ...options,
  });
const open = async (): Promise<Session> => (await post()).json<Session>();
const send = (code: string, payload: unknown = envelope(), from = PHONE) =>
  ask(test.app, {
    method: 'PUT',
    url: `${SESSIONS}/${code}`,
    from,
    headers: { 'content-type': 'application/json' },
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
const poll = (code: string, pollToken: string, options: Ask = {}) =>
  ask(test.app, {
    url: `${SESSIONS}/${code}`,
    ...options,
    headers: { 'x-poll-token': pollToken, ...options.headers },
  });
const openCodes = async (): Promise<unknown> =>
  (await ask(test.app, { url: '/api/v1/health' })).json<{ counts: unknown }>().counts;

/** Codes that aren't open, as a mistyping gives them. */
function wrongCodes(count: number, ...openOnes: readonly string[]): readonly string[] {
  const codes = Array.from({ length: count + openOnes.length }, (_, i) => String(100_000 + i));
  return codes.filter((code) => !openOnes.includes(code)).slice(0, count);
}

describe('a code (POST, the TV)', () => {
  it('is 6 digits with a 128-bit token, and says when it ends', async () => {
    const answer = await post();
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['cache-control']).toBe('no-store');
    expect(answer.json()).toEqual({
      code: expect.stringMatching(/^\d{6}$/) as string,
      pollToken: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
      expiresAt: NOW + CODE_LIFETIME_MS,
    });
    const other = await open();
    expect(other.pollToken).not.toBe(answer.json<Session>().pollToken);
  });

  it('keeps its leading zeros, and is never one that is already open', async () => {
    draw.mockReturnValueOnce(42).mockReturnValueOnce(42).mockReturnValueOnce(7);
    expect([(await open()).code, (await open()).code]).toEqual(['000042', '000007']);
  });

  it('is refused while 16 are open; one that ends makes room', async () => {
    const first = await open();
    await vi.advanceTimersByTimeAsync(1_000);
    for (let i = 1; i < MAX_OPEN_CODES; i += 1) expect((await post()).statusCode).toBe(200);
    expect(await openCodes()).toEqual({ handoffCodes: MAX_OPEN_CODES });

    const over = await post();
    expect(over.statusCode).toBe(503);
    expect(over.json()).toEqual({ error: 'too-many-codes' });
    // The open ones still work.
    expect((await poll(first.code, first.pollToken)).statusCode).toBe(204);

    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS - 1_000);
    expect(await openCodes()).toEqual({ handoffCodes: MAX_OPEN_CODES - 1 });
    expect((await post()).statusCode).toBe(200);
  });

  it('takes a small JSON body and nothing else', async () => {
    const large = await post({ payload: JSON.stringify({ note: 'x'.repeat(1024) }) });
    expect(large.statusCode).toBe(413);
    expect((await post({ headers: { 'content-type': 'text/plain' } })).statusCode).toBe(415);
  });
});

describe('from the phone to the TV', () => {
  it('delivers one account, once, then forgets it (US-05 AC4)', async () => {
    const { code, pollToken } = await open();
    const waiting = await poll(code, pollToken);
    expect(waiting.statusCode).toBe(204);
    expect(waiting.body).toBe('');

    const sent = await send(code);
    expect(sent.statusCode).toBe(204);
    expect(sent.body).toBe('');

    const received = await poll(code, pollToken);
    expect(received.statusCode).toBe(200);
    expect(received.headers['cache-control']).toBe('no-store');
    expect(received.json()).toEqual(envelope());

    expect(await openCodes()).toEqual({ handoffCodes: 0 });
    const again = await poll(code, pollToken);
    expect(again.statusCode).toBe(404);
    expect(again.json()).toEqual({ error: 'unknown-code' });
    expect((await send(code)).statusCode).toBe(404);
  });

  it("delivers several accounts in the phone's order (OD-16)", async () => {
    const { code, pollToken } = await open();
    expect((await send(code, envelope(3))).statusCode).toBe(204);
    const received = (await poll(code, pollToken)).json<ReturnType<typeof envelope>>();
    expect(received).toEqual(envelope(3));
    expect(received.accounts.map(({ nickname }) => nickname)).toEqual([
      'Trial 1',
      'Trial 2',
      'Trial 3',
    ]);
  });

  it('keeps two codes apart', async () => {
    const [one, two] = [await open(), await open()];
    await send(two.code, envelope(2));
    expect((await poll(one.code, one.pollToken)).statusCode).toBe(204);
    expect((await poll(two.code, two.pollToken)).json()).toEqual(envelope(2));
    expect((await poll(one.code, one.pollToken)).statusCode).toBe(204);
  });

  it('takes one envelope per code: a second one is refused, and changes nothing', async () => {
    const { code, pollToken } = await open();
    await send(code, envelope(2));
    const second = await send(code, envelope(1));
    expect(second.statusCode).toBe(410);
    expect(second.json()).toEqual({ error: 'code-used' });
    expect((await poll(code, pollToken)).json()).toEqual(envelope(2));
  });
});

describe('ten minutes (US-05 AC4)', () => {
  it('ends an unused code', async () => {
    const { code, pollToken } = await open();
    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS - 1);
    expect((await poll(code, pollToken)).statusCode).toBe(204);
    await vi.advanceTimersByTimeAsync(1);
    expect((await poll(code, pollToken)).statusCode).toBe(404);
    expect((await send(code)).statusCode).toBe(404);
    expect(await openCodes()).toEqual({ handoffCodes: 0 });
  });

  it('deletes accounts nobody read, and sending starts no new ten minutes', async () => {
    const { code, pollToken } = await open();
    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS - 1);
    expect((await send(code)).statusCode).toBe(204);
    await vi.advanceTimersByTimeAsync(1);
    expect((await poll(code, pollToken)).statusCode).toBe(404);
    expect(await openCodes()).toEqual({ handoffCodes: 0 });
  });

  it("leaves nothing of a read code behind that could end a later one's life", async () => {
    draw.mockReturnValueOnce(482_913);
    const first = await open();
    await send(first.code);
    await poll(first.code, first.pollToken);
    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS / 2);
    draw.mockReturnValueOnce(482_913);
    const second = await open();
    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS / 2);
    expect((await poll(second.code, second.pollToken)).statusCode).toBe(204);
  });
});

describe('the poll token', () => {
  it('is needed to read, and a wrong one is answered like an unknown code', async () => {
    const { code, pollToken } = await open();
    const other = await open();
    await send(code);
    const [unknown = ''] = wrongCodes(1, code, other.code);
    for (const answer of [
      await poll(code, other.pollToken),
      await poll(code, `${pollToken}0`),
      await poll(code, ''),
      await ask(test.app, { url: `${SESSIONS}/${code}` }),
      await poll(unknown, pollToken),
    ]) {
      expect(answer.statusCode).toBe(404);
      expect(answer.json()).toEqual({ error: 'unknown-code' });
    }
    // None of them took the accounts.
    expect((await poll(code, pollToken)).json()).toEqual(envelope());
  });

  it("doesn't let a HEAD take the accounts", async () => {
    const { code, pollToken } = await open();
    await send(code);
    expect((await poll(code, pollToken, { method: 'HEAD' })).statusCode).toBe(404);
    expect((await poll(code, pollToken)).statusCode).toBe(200);
  });
});

describe('five wrong codes a minute (US-05 AC5)', () => {
  const mistype = async (count: number, code: string, from = PHONE) => {
    for (const wrong of wrongCodes(count, code)) {
      expect((await send(wrong, envelope(), from)).statusCode).toBe(404);
    }
  };

  it('blocks the address for a minute after the fifth, for the right code too', async () => {
    const { code, pollToken } = await open();
    await mistype(MAX_WRONG_CODES, code);
    const blocked = await send(code);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'rate-limited' });
    expect(blocked.headers['retry-after']).toBe('60');
    expect((await poll(code, pollToken)).statusCode).toBe(204);

    await vi.advanceTimersByTimeAsync(WRONG_CODE_WINDOW_MS - 1);
    expect((await send(code)).statusCode).toBe(429);
    // Trying while blocked doesn't make it longer.
    await vi.advanceTimersByTimeAsync(1);
    expect((await send(code)).statusCode).toBe(204);
  });

  it('counts each address alone, two tailnet devices by their IPv6 addresses too', async () => {
    const { code } = await open();
    await mistype(MAX_WRONG_CODES, code, 'fd7a:115c:a1e0::1');
    expect((await send(code, envelope(), 'fd7a:115c:a1e0::1')).statusCode).toBe(429);
    await mistype(MAX_WRONG_CODES - 1, code, 'fd7a:115c:a1e0::2');
    expect((await send(code, envelope(), 'fd7a:115c:a1e0::2')).statusCode).toBe(204);
  });

  it('counts the last minute, not the wrong codes of the whole evening', async () => {
    const { code } = await open();
    await mistype(MAX_WRONG_CODES - 1, code);
    await vi.advanceTimersByTimeAsync(WRONG_CODE_WINDOW_MS / 2);
    // They still count: one more is the fifth.
    await mistype(1, code);
    expect((await send(code)).statusCode).toBe(429);
    // A minute from the fifth, not from an earlier one (#46's review).
    await vi.advanceTimersByTimeAsync(WRONG_CODE_WINDOW_MS - 1);
    expect((await send(code)).statusCode).toBe(429);

    await vi.advanceTimersByTimeAsync(1);
    // One every 20 s: never five within a minute.
    for (let i = 0; i < 2 * MAX_WRONG_CODES; i += 1) {
      await mistype(1, code);
      await vi.advanceTimersByTimeAsync(WRONG_CODE_WINDOW_MS / 3);
    }
    expect((await send(code)).statusCode).toBe(204);
  });

  it('holds when the wrong codes come all at once', async () => {
    const { code } = await open();
    const answers = await Promise.all(wrongCodes(20, code).map((wrong) => send(wrong)));
    const statuses = answers.map(({ statusCode }) => statusCode);
    expect(statuses.filter((status) => status === 404)).toHaveLength(MAX_WRONG_CODES);
    expect(statuses.filter((status) => status === 429)).toHaveLength(20 - MAX_WRONG_CODES);
  });

  it('counts wrong codes only: not a poll, a used code or a body it refuses', async () => {
    const { code, pollToken } = await open();
    const used = await open();
    await send(used.code);
    for (let i = 0; i < MAX_WRONG_CODES; i += 1) {
      const [wrong = ''] = wrongCodes(1, code, used.code);
      expect((await poll(wrong, pollToken, { from: PHONE })).statusCode).toBe(404);
      expect((await send(used.code)).statusCode).toBe(410);
      expect((await send(wrong, { v: 1 })).statusCode).toBe(400);
    }
    expect((await send(code)).statusCode).toBe(204);
  });

  it.each(['12345', '1234567', 'abcdef', '%20'])('takes %j for a wrong code', async (code) => {
    expect((await send(code)).statusCode).toBe(404);
  });
});

describe('the envelope (ADR-0012 §3, §6)', () => {
  it('holds 20 accounts with every field at its limit', async () => {
    const { code, pollToken } = await open();
    const full = {
      ...envelope(),
      accounts: Array.from({ length: HANDOFF_MAX_ACCOUNTS }, (_, i) => ({
        sourceType: 'xtream',
        nickname: `${String(i)} ${'n'.repeat(60)}`,
        config: { baseUrl: `http://${'provider.'.repeat(24)}example:8080` },
        secrets: { username: 'u'.repeat(256), password: 'p'.repeat(256) },
      })),
    };
    expect((await send(code, full)).statusCode).toBe(204);
    expect((await poll(code, pollToken)).json()).toEqual(full);
  });

  it('stops at 32 KB', async () => {
    const { code, pollToken } = await open();
    /** A valid envelope of exactly this many bytes. */
    const ofBytes = (bytes: number): string => {
      const text = JSON.stringify(envelope());
      return text + ' '.repeat(bytes - text.length);
    };
    const over = await send(code, ofBytes(ENVELOPE_LIMIT + 1));
    expect(over.statusCode).toBe(413);
    expect(over.json()).toEqual({ error: 'body-too-large' });
    expect((await poll(code, pollToken)).statusCode).toBe(204);
    expect((await send(code, ofBytes(ENVELOPE_LIMIT))).statusCode).toBe(204);
  });

  it.each([
    ['no account', { ...envelope(), accounts: [] }, 'accounts'],
    ['21 accounts', envelope(HANDOFF_MAX_ACCOUNTS + 1), 'accounts'],
    ['version 1', { v: 1, enc: 'none', account: account(1) }, 'v'],
    ['a later version', { ...envelope(), v: 3 }, 'v'],
    ['an encryption nobody knows', { ...envelope(), enc: 'x25519' }, 'enc'],
    [
      'a source type nobody knows',
      { ...envelope(), accounts: [account(1), { ...account(2), sourceType: 'ftp' }] },
      'accounts.1.sourceType',
    ],
    [
      'a password that is not text',
      { ...envelope(), accounts: [{ ...account(1), secrets: { password: 735_194 } }] },
      'accounts.0.secrets.password',
    ],
  ])('refuses %s, names the field and stores nothing', async (_, body, field) => {
    const { code, pollToken } = await open();
    const answer = await send(code, body);
    expect(answer.statusCode).toBe(400);
    const refusal = answer.json<{ error: string; fields: string[] }>();
    expect(refusal.error).toBe('invalid-body');
    expect(refusal.fields).toContain(field);
    expect(answer.body).not.toMatch(/heron|otter|735194/);
    expect((await poll(code, pollToken)).statusCode).toBe(204);
    expect((await send(code)).statusCode).toBe(204);
  });

  it("keeps only the envelope's own fields", async () => {
    const { code, pollToken } = await open();
    const accounts = [{ ...account(1), note: 'extra', secrets: { username: 'USER', pin: '1' } }];
    await send(code, { ...envelope(), accounts, extra: true });
    expect((await poll(code, pollToken)).json()).toEqual({
      ...envelope(),
      accounts: [{ ...account(1), secrets: { username: 'USER' } }],
    });
  });
});

describe('the log (US-05 AC6)', () => {
  it('has a line per request, with nothing of a code, a token, an account or an address', async () => {
    // Fixed codes: a drawn one could be in a line by chance, inside its time.
    draw.mockReturnValueOnce(482_913).mockReturnValueOnce(735_194);
    const { code, pollToken } = await open();
    const other = await open();
    const [wrong = ''] = wrongCodes(1, code, other.code);
    await poll(code, pollToken);
    await send(wrong, envelope(2));
    await send(code, { ...envelope(2), v: 1 });
    await send(code, `{"password":"quiet-otter-1"`);
    await send(code, 'quiet-otter-1'.repeat(ENVELOPE_LIMIT));
    await send(code, envelope(2));
    await send(code, envelope(2));
    await poll(code, other.pollToken);
    expect((await poll(code, pollToken)).statusCode).toBe(200);
    for (let i = 0; i < MAX_OPEN_CODES; i += 1) await post();

    const all = test.lines.join('');
    for (const secret of [
      ...[code, other.code, wrong, pollToken, other.pollToken],
      ...['heron', 'otter', 'provider', 'Trial'],
      ...[LAN_CLIENT, PHONE],
    ]) {
      expect(all).not.toContain(secret);
    }
    const route = `${SESSIONS}/:code`;
    const facts = test.requests().map((line) => [line['method'], line['route'], line['status']]);
    expect(facts.slice(0, 11)).toEqual([
      ['POST', SESSIONS, 200],
      ['POST', SESSIONS, 200],
      ['GET', route, 204],
      ['PUT', route, 404],
      ['PUT', route, 400],
      ['PUT', route, 400],
      ['PUT', route, 413],
      ['PUT', route, 204],
      ['PUT', route, 410],
      ['GET', route, 404],
      ['GET', route, 200],
    ]);
    expect(test.requests().at(-1)).toMatchObject({ status: 503, error: 'too-many-codes' });
  });
});
