// Every rule of the guards (04 §6.7: 100 % of them have a test), over HTTP with `inject()`, for a
// route that reads and one that changes something.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CompanionModule } from '../modules/module.ts';
import {
  LAN_CLIENT,
  LAN_HOST,
  OUTSIDER,
  TAILNET_CLIENT,
  ask,
  testApp,
  type Ask,
  type TestApp,
} from '../test-support.ts';

let test: TestApp;
let reached: number;

const probe: CompanionModule = {
  name: 'probe',
  routes(app) {
    app.get('', () => ({ reached: ++reached }));
    app.put('', () => ({ reached: ++reached }));
  },
};

beforeEach(async () => {
  reached = 0;
  test = await testApp({ modules: [probe] });
});
afterEach(() => test.app.close());

const read = (options: Ask = {}) =>
  ask(test.app, { method: 'GET', url: '/api/v1/probe', ...options });
const change = (options: Ask = {}) =>
  ask(test.app, {
    method: 'PUT',
    url: '/api/v1/probe',
    payload: '{}',
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });

async function expectRefused(
  answer: ReturnType<typeof read>,
  status: number,
  error: string,
): Promise<void> {
  const { statusCode, headers, body } = await answer;
  expect({ statusCode, body: JSON.parse(body) as unknown }).toEqual({
    statusCode: status,
    body: { error },
  });
  expect(headers['cache-control']).toBe('no-store');
  expect(reached).toBe(0);
}

describe('the address (SEC-03, US-58 AC3)', () => {
  it.each([
    LAN_CLIENT,
    TAILNET_CLIENT,
    'fd7a:115c:a1e0::7',
    '::ffff:192.0.2.50',
    // The server's own checks go through Caddy from loopback (salon-activate).
    '127.0.0.1',
    '::1',
  ])('lets %s in', async (from) => {
    expect((await read({ from })).statusCode).toBe(200);
    expect((await change({ from })).statusCode).toBe(200);
  });

  it.each([OUTSIDER, '100.128.0.1', '192.0.3.50', '2001:db8::1', 'unknown', ''])(
    'refuses %j',
    async (from) => {
      if (from === '') {
        // No X-Forwarded-For at all: the connection's own address counts.
        const answer = test.app.inject({
          url: '/api/v1/probe',
          remoteAddress: OUTSIDER,
          headers: { host: LAN_HOST },
        });
        await expectRefused(answer, 403, 'address-not-allowed');
        return;
      }
      await expectRefused(read({ from }), 403, 'address-not-allowed');
      await expectRefused(change({ from }), 403, 'address-not-allowed');
    },
  );

  it('believes only what the trusted proxy says about the client', async () => {
    // A client that writes its own header: Caddy's entry is the last one.
    await expectRefused(read({ from: `${LAN_CLIENT}, ${OUTSIDER}` }), 403, 'address-not-allowed');
    await expectRefused(read({ from: `127.0.0.1, ${OUTSIDER}` }), 403, 'address-not-allowed');
    // A connection that doesn't come from the proxy: its header counts for nothing.
    await expectRefused(read({ remoteAddress: OUTSIDER }), 403, 'address-not-allowed');
  });
});

describe('the Host (DNS rebinding, 03 §7.2)', () => {
  it.each([LAN_HOST, 'salon:8080', 'SALON:8080', 'salon.tailnet.example:8080'])(
    'accepts %s, one of this channel',
    async (host) => {
      expect((await read({ headers: { host } })).statusCode).toBe(200);
    },
  );

  it.each([
    'rebind.example',
    // The other channel: a production page can't use the staging companion.
    '192.0.2.11',
    'salon',
    'salon:8080.rebind.example',
    '127.0.0.1:8788',
  ])('refuses %s', async (host) => {
    await expectRefused(read({ headers: { host } }), 421, 'unknown-host');
    await expectRefused(change({ headers: { host } }), 421, 'unknown-host');
  });

  it('reads the Host itself, not what X-Forwarded-Host says', async () => {
    const headers = { host: 'rebind.example', 'x-forwarded-host': LAN_HOST };
    await expectRefused(read({ headers }), 421, 'unknown-host');
  });
});

describe('the Origin (CSRF, 03 §7.2)', () => {
  it("accepts none, or one of this channel's", async () => {
    expect((await change()).statusCode).toBe(200);
    for (const origin of [`http://${LAN_HOST}`, 'http://salon:8080']) {
      expect((await change({ headers: { origin } })).statusCode).toBe(200);
      expect((await read({ headers: { origin } })).statusCode).toBe(200);
    }
  });

  it.each(['http://rebind.example', 'http://salon', 'https://salon:8080', 'null', ''])(
    'refuses %j',
    async (origin) => {
      await expectRefused(change({ headers: { origin } }), 403, 'origin-not-allowed');
      await expectRefused(read({ headers: { origin } }), 403, 'origin-not-allowed');
    },
  );

  it('never answers a preflight with permission, and sends no CORS header', async () => {
    const preflight = { 'access-control-request-method': 'PUT' };
    await expectRefused(
      read({ method: 'OPTIONS', headers: { origin: 'http://rebind.example', ...preflight } }),
      403,
      'origin-not-allowed',
    );
    for (const answer of [
      await read({ method: 'OPTIONS', headers: { origin: `http://${LAN_HOST}`, ...preflight } }),
      await read({ headers: { origin: `http://${LAN_HOST}` } }),
    ]) {
      const names = Object.keys(answer.headers);
      expect(names.filter((name) => name.startsWith('access-control-'))).toEqual([]);
    }
  });
});

describe('JSON only (CSRF, 03 §7.2)', () => {
  it.each(['application/json', 'application/json; charset=utf-8', 'Application/JSON'])(
    'accepts %s',
    async (type) => {
      expect((await change({ headers: { 'content-type': type } })).statusCode).toBe(200);
    },
  );

  it.each([
    // The three a form or a script can send to another origin without a preflight.
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    'application/jsonp',
    '',
  ])('refuses a change sent as %j', async (type) => {
    await expectRefused(change({ headers: { 'content-type': type } }), 415, 'json-required');
  });

  it('refuses a change without a body or a type', async () => {
    const answer = ask(test.app, { method: 'PUT', url: '/api/v1/probe' });
    await expectRefused(answer, 415, 'json-required');
  });
});
