import { describe, expect, it } from 'vitest';
import { parseCliArgs } from './cli.ts';
import { DEFAULT_CONFIG, FIXTURE_ROUTES, parseConfigPatch, parseUse } from './config.ts';

describe('parseConfigPatch', () => {
  it('takes any subset of the settings', () => {
    expect(parseConfigPatch({})).toEqual({});
    expect(parseConfigPatch(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
    expect(
      parseConfigPatch({ cors: 'api-only', secondStream: 'hang', holdMs: 30_000, tokenTtlMs: 5 }),
    ).toEqual({ cors: 'api-only', secondStream: 'hang', holdMs: 30_000, tokenTtlMs: 5 });
    expect(parseConfigPatch({ chunkedApi: true, exposeRetryAfter: false })).toEqual({
      chunkedApi: true,
      exposeRetryAfter: false,
    });
    // BUG-SEEK-1's provider: short-lived tokens, a strict count, a slow and long film.
    const strict = {
      tokenLifeMs: 3_000,
      connectionsPer: 'request',
      mediaBytesPerSec: 24_000,
      longFilm: true,
    };
    expect(parseConfigPatch(strict)).toEqual(strict);
    // CORE-20's 4K copy that this browser can't draw.
    expect(parseConfigPatch({ hevcStreams: ['92001'] })).toEqual({ hevcStreams: ['92001'] });
    // US-46's line that stalls.
    expect(parseConfigPatch({ stallStreams: true })).toEqual({ stallStreams: true });
    // CMP-03a's panel that has moved.
    const moved = { redirectApi: 'http://localhost:8899' };
    expect(parseConfigPatch(moved)).toEqual(moved);
  });

  it('names the field it refuses', () => {
    expect(() => parseConfigPatch([])).toThrow('config must be an object');
    expect(() => parseConfigPatch({ port: 1 })).toThrow('unknown field port');
    expect(() => parseConfigPatch({ cors: 'yes' })).toThrow('cors must be one of');
    expect(() => parseConfigPatch({ secondStream: 'refuse' })).toThrow('secondStream');
    expect(() => parseConfigPatch({ maxConnections: 0 })).toThrow('maxConnections');
    expect(() => parseConfigPatch({ holdMs: -1 })).toThrow('holdMs');
    expect(() => parseConfigPatch({ holdMs: 1.5 })).toThrow('holdMs');
    expect(() => parseConfigPatch({ exposeRetryAfter: 'true' })).toThrow('exposeRetryAfter');
    expect(() => parseConfigPatch({ chunkedApi: 1 })).toThrow('chunkedApi must be a boolean');
    expect(() => parseConfigPatch({ redirectHost: 'example' })).toThrow('redirectHost');
    expect(() => parseConfigPatch({ liveWindow: 0 })).toThrow('liveWindow');
    expect(() => parseConfigPatch({ tokenLifeMs: -1 })).toThrow('tokenLifeMs');
    expect(() => parseConfigPatch({ mediaBytesPerSec: 1.5 })).toThrow('mediaBytesPerSec');
    expect(() => parseConfigPatch({ connectionsPer: 'socket' })).toThrow(
      'connectionsPer must be one of',
    );
    expect(() => parseConfigPatch({ longFilm: 'yes' })).toThrow('longFilm must be a boolean');
    expect(() => parseConfigPatch({ stallStreams: 1 })).toThrow('stallStreams must be a boolean');
    expect(() => parseConfigPatch({ hevcStreams: 'all' })).toThrow('hevcStreams must be a list');
    for (const redirectApi of [8899, 'localhost:8899', 'http://localhost/player_api.php']) {
      expect(() => parseConfigPatch({ redirectApi })).toThrow('redirectApi must be');
    }
  });
});

describe('parseUse', () => {
  it('takes a scenario or a reply, with options', () => {
    expect(parseUse({ scenario: 'expired' })).toEqual({ scenario: 'expired', options: {} });
    expect(
      parseUse({
        scenario: 'rate-limited',
        options: {
          route: 'get_vod_streams',
          params: { category_id: '9201' },
          times: 2,
          latencyMs: 10,
          bodyLatencyMs: 20,
          status: 429,
          retryAfterMs: 3_000,
        },
      }),
    ).toEqual({
      scenario: 'rate-limited',
      options: {
        route: 'get_vod_streams',
        params: { category_id: '9201' },
        times: 2,
        latencyMs: 10,
        bodyLatencyMs: 20,
        status: 429,
        retryAfterMs: 3_000,
      },
    });
    expect(
      parseUse({
        reply: { status: 404, body: 'x', contentType: 'text/plain', retryAfterMs: 1 },
        options: { route: 'stream' },
      }),
    ).toEqual({
      scenario: { status: 404, body: 'x', contentType: 'text/plain', retryAfterMs: 1 },
      options: { route: 'stream' },
    });
    expect(parseUse({ reply: { fixture: 'account/expired.json' } }).scenario).toEqual({
      fixture: 'account/expired.json',
    });
  });

  it('knows every route', () => {
    for (const route of FIXTURE_ROUTES) {
      expect(parseUse({ scenario: 'ok', options: { route } }).options.route).toBe(route);
    }
  });

  it('names what it refuses', () => {
    expect(() => parseUse('expired')).toThrow('use must be an object');
    expect(() => parseUse({})).toThrow('a scenario or a reply');
    expect(() => parseUse({ scenario: 'ok', reply: {} })).toThrow('a scenario or a reply');
    expect(() => parseUse({ scenario: 'nope' })).toThrow('unknown scenario');
    expect(() => parseUse({ scenario: 'ok', extra: 1 })).toThrow('unknown field extra');
    expect(() => parseUse({ reply: 'x' })).toThrow('reply must be an object');
    expect(() => parseUse({ reply: { status: 99 } })).toThrow('reply.status');
    expect(() => parseUse({ reply: { body: 1 } })).toThrow('reply.body');
    expect(() => parseUse({ reply: { url: 'x' } })).toThrow('unknown field url');
    expect(() => parseUse({ scenario: 'ok', options: [] })).toThrow('options must be an object');
    expect(() => parseUse({ scenario: 'ok', options: { route: 'all' } })).toThrow('route');
    expect(() => parseUse({ scenario: 'ok', options: { times: 0 } })).toThrow('options.times');
    expect(() => parseUse({ scenario: 'ok', options: { params: { a: 1 } } })).toThrow(
      'options.params',
    );
    expect(() => parseUse({ scenario: 'ok', options: { latencyMs: -1 } })).toThrow(
      'options.latencyMs',
    );
  });
});

describe('parseCliArgs (pnpm mock:provider)', () => {
  it('starts on 127.0.0.1:8899 by default', () => {
    expect(parseCliArgs([])).toEqual({ port: 8899, host: '127.0.0.1' });
    expect(parseCliArgs(['--help'])).toBe('help');
  });

  it('takes every setting', () => {
    expect(
      parseCliArgs([
        '--port=0',
        '--host=localhost',
        '--scenario=slow',
        '--cors=off',
        '--second-stream=refuse-503',
        '--max-connections=2',
        '--hold-ms=30000',
        '--token-ttl-ms=60000',
        '--redirect-host=other',
        '--huge-mb=5',
      ]),
    ).toEqual({
      port: 0,
      host: 'localhost',
      scenario: 'slow',
      cors: 'off',
      secondStream: 'refuse-503',
      maxConnections: 2,
      holdMs: 30_000,
      tokenTtlMs: 60_000,
      redirectHost: 'other',
      hugeMinBytes: 5 * 1024 * 1024,
    });
  });

  it('refuses a host off the loopback, unknown names and bad numbers', () => {
    expect(() => parseCliArgs(['--host=0.0.0.0'])).toThrow('--host');
    expect(() => parseCliArgs(['--scenario=nope'])).toThrow('--scenario');
    expect(() => parseCliArgs(['--port=-1'])).toThrow('--port');
    expect(() => parseCliArgs(['--cors=maybe'])).toThrow('cors');
    expect(() => parseCliArgs(['--verbose'])).toThrow();
  });
});
