import { createCompanionClient } from '@salon/core/app';
import type { HttpTransport, Logger } from '@salon/core/ports';
import { HandoffEnvelopeSchema, ServerCapabilitiesSchema, parseWith } from '@salon/core/schemas';
import type { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { appOriginsOf, capabilities } from './modules/capabilities.ts';
import { loadConfig } from './config.ts';
import { BODY_LIMIT, REQUESTS_PER_MINUTE } from './limits.ts';
import type { CompanionModule } from './modules/module.ts';
import {
  BUILD,
  LAN_CLIENT,
  OUTSIDER,
  STAGING_ENV,
  TAILNET_CLIENT,
  ask,
  testApp,
} from './test-support.ts';

const JSON_TYPE = { 'content-type': 'application/json' };

/** Stands for a module: a body with a schema, a bigger limit, a failure. */
const later: CompanionModule = {
  name: 'handoff',
  features: ['handoff'],
  routes(app) {
    app.post('/small', () => ({ ok: true }));
    app.put('/large', { bodyLimit: 4096 }, () => ({ ok: true }));
    app.put('/sessions/:code', { schema: { body: HandoffEnvelopeSchema } }, () => ({ ok: true }));
    app.get('/fails', () => {
      throw new TypeError('PASS could not be read');
    });
    app.get('/teapot', () => {
      throw Object.assign(new Error('PASS'), { statusCode: 400 });
    });
  },
};

describe('GET /api/v1/health', () => {
  it('reports the running build, and nothing about the household', async () => {
    const { app } = await testApp();
    const answer = await ask(app, { url: '/api/v1/health' });
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['content-type']).toContain('application/json');
    expect(answer.headers['cache-control']).toBe('no-store');
    expect(answer.json()).toEqual({
      status: 'ok',
      instance: 'staging',
      version: BUILD.version,
      buildId: BUILD.buildId,
      uptimeSeconds: expect.any(Number) as number,
      memory: {
        rssBytes: expect.any(Number) as number,
        heapUsedBytes: expect.any(Number) as number,
      },
      counts: {
        ...{ handoffCodes: 0, indexes: 0, indexBuilds: 0 },
        ...{ residentIndexes: 0, residentIndexMb: 0, peopleKb: 0 },
      },
    });
    expect(answer.body).not.toContain('192.0.2');
  });
});

describe('GET /api/v1/capabilities', () => {
  it('is what the app reads (CORE-12), with the features of this build on', async () => {
    const { app } = await testApp({ now: () => 1_797_000_000_000 });
    const answer = await ask(app, { url: '/api/v1/capabilities' });
    expect(answer.statusCode).toBe(200);
    const body: unknown = answer.json();
    expect(body).toEqual({
      apiVersion: 1,
      buildId: BUILD.buildId,
      serverTime: 1_797_000_000_000,
      features: {
        handoff: true,
        searchIndex: true,
        titles: true,
        salonTitles: true,
        titleOrigins: true,
        people: false,
        relay: false,
        sync: false,
        catalogueCache: false,
        qaSink: false,
      },
      appOrigins: { lan: 'http://192.0.2.11:8080', tailnet: 'http://salon:8080' },
    });
    expect(parseWith(ServerCapabilitiesSchema, body)).toEqual({ ok: true, value: body });
  });

  it("reaches the app's CompanionClient", async () => {
    const { app } = await testApp();
    const client = createCompanionClient({
      http: transportTo(app),
      baseUrl: '/api/v1',
      log: silent,
    });
    await client.start();
    expect(client.capabilities.get()).toMatchObject({
      buildId: BUILD.buildId,
      features: { handoff: true },
    });
  });

  it('turns a feature on with the module that brings it, and off without', async () => {
    const featuresWith = async (...modules: CompanionModule[]) => {
      const { app } = await testApp({ modules: [capabilities, ...modules] });
      const { features } = (await ask(app, { url: '/api/v1/capabilities' })).json<{
        features: Record<string, boolean>;
      }>();
      return Object.keys(features).filter((name) => features[name]);
    };
    expect(await featuresWith(later)).toEqual(['handoff']);
    expect(await featuresWith()).toEqual([]);
  });

  it('finds the two addresses of the channel among its origins', () => {
    const origins = (list: string) =>
      appOriginsOf(loadConfig({ ...STAGING_ENV, SALON_APP_ORIGINS: list }));
    expect(origins('http://192.0.2.11,http://salon,http://salon.tailnet.example')).toEqual({
      lan: 'http://192.0.2.11',
      tailnet: 'http://salon',
    });
    // Before the server is on the tailnet, and a tailnet address without a name.
    expect(origins('http://192.0.2.11')).toEqual({ lan: 'http://192.0.2.11' });
    expect(origins('http://100.100.100.100:8080')).toEqual({
      tailnet: 'http://100.100.100.100:8080',
    });
  });
});

describe('what is not a route', () => {
  it.each([
    '/api/v1',
    '/api/v1/handoff',
    '/api/v1/handoff/session',
    '/api/v1/health/',
    '/',
    '/api/v2/health',
  ])('answers 404 to %s', async (url) => {
    const { app } = await testApp();
    const answer = await ask(app, { url });
    expect(answer.statusCode).toBe(404);
    expect(answer.json()).toEqual({ error: 'not-found' });
  });

  it('refuses a URL it cannot read, without quoting it, whoever asks', async () => {
    const { app } = await testApp();
    for (const from of [LAN_CLIENT, OUTSIDER]) {
      const answer = await ask(app, { url: '/api/v1/%E0%A4%A?password=PASS', from });
      expect(answer.statusCode).toBe(400);
      expect(answer.json()).toEqual({ error: 'bad-request' });
      expect(answer.headers['cache-control']).toBe('no-store');
    }
  });
});

describe('bodies (03 §7.5)', () => {
  it('stops at 1 KB unless the route takes more', async () => {
    const { app } = await testApp({ modules: [later] });
    const send = (url: string, bytes: number) =>
      ask(app, {
        method: url.endsWith('small') ? 'POST' : 'PUT',
        url,
        headers: JSON_TYPE,
        payload: JSON.stringify('x'.repeat(bytes - 2)),
      });
    expect((await send('/api/v1/handoff/small', BODY_LIMIT)).statusCode).toBe(200);
    const over = await send('/api/v1/handoff/small', BODY_LIMIT + 1);
    expect(over.statusCode).toBe(413);
    expect(over.json()).toEqual({ error: 'body-too-large' });
    expect((await send('/api/v1/handoff/large', 4096)).statusCode).toBe(200);
    expect((await send('/api/v1/handoff/large', 4097)).statusCode).toBe(413);
  });

  it.each(['', '{"password":"PASS"', '{"__proto__":{}}'])('refuses %j as JSON', async (payload) => {
    const { app } = await testApp({ modules: [later] });
    const answer = await ask(app, {
      method: 'POST',
      url: '/api/v1/handoff/small',
      headers: JSON_TYPE,
      payload,
    });
    expect(answer.statusCode).toBe(400);
    expect(answer.json()).toEqual({ error: 'bad-request' });
  });

  it("checks a body with the core's schema and names the fields, never a value", async () => {
    const { app, lines } = await testApp({ modules: [later] });
    const answer = await ask(app, {
      method: 'PUT',
      url: '/api/v1/handoff/sessions/123456',
      headers: JSON_TYPE,
      payload: { v: 'PASS' },
    });
    expect(answer.statusCode).toBe(400);
    const body = answer.json<{ error: string; fields: string[] }>();
    expect(body.error).toBe('invalid-body');
    expect(body.fields).toContain('v');
    expect(answer.body + lines.join('')).not.toContain('PASS');
  });
});

describe('failures', () => {
  it.each(['fails', 'teapot'])('answers 500 and says nothing about it (%s)', async (name) => {
    const { app, lines } = await testApp({ modules: [later] });
    const answer = await ask(app, { url: `/api/v1/handoff/${name}` });
    expect(answer.statusCode).toBe(500);
    expect(answer.json()).toEqual({ error: 'internal' });
    expect(lines.join('')).toContain('request failed');
    expect(lines.join('')).not.toContain('PASS');
  });
});

describe('the rate limit (ADR-0010 §3)', () => {
  it('counts each client by itself, over every route and what is not one', async () => {
    const { app } = await testApp();
    const ok = async (from: string) => (await ask(app, { url: '/api/v1/health', from })).statusCode;
    for (let i = 0; i < REQUESTS_PER_MINUTE - 1; i += 1) {
      expect(await ok(LAN_CLIENT)).toBe(200);
    }
    expect((await ask(app, { url: '/api/v1/nothing' })).statusCode).toBe(404);

    const over = await ask(app, { url: '/api/v1/capabilities' });
    expect(over.statusCode).toBe(429);
    expect(over.json()).toEqual({ error: 'rate-limited' });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect((await ask(app, { url: '/api/v1/nothing' })).statusCode).toBe(429);

    expect(await ok('192.0.2.51')).toBe(200);
    expect(await ok(TAILNET_CLIENT)).toBe(200);
  });

  it('tells two tailnet devices apart by their IPv6 addresses', async () => {
    const limited: CompanionModule = {
      name: 'limited',
      routes(app) {
        app.get('', { config: { rateLimit: { max: 1 } } }, () => ({ ok: true }));
      },
    };
    const { app } = await testApp({ modules: [limited] });
    const from = async (address: string) =>
      (await ask(app, { url: '/api/v1/limited', from: address })).statusCode;
    expect(await from('fd7a:115c:a1e0::1')).toBe(200);
    expect(await from('fd7a:115c:a1e0::1')).toBe(429);
    expect(await from('fd7a:115c:a1e0::2')).toBe(200);
  });
});

const silent: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** The app's transport, onto `inject()`: a same-origin GET through Caddy. */
function transportTo(app: FastifyInstance): HttpTransport {
  return {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    async send(request) {
      const answer = await ask(app, { url: request.url });
      return {
        status: answer.statusCode,
        headers: { get: () => null },
        text: () => Promise.resolve(answer.body),
      } as unknown as Awaited<ReturnType<HttpTransport['send']>>;
    },
  };
}
