import { describe, expect, it, vi } from 'vitest';
import { fail } from '@salon/core/domain';
import type { HttpRequest, HttpTransport } from '@salon/core/ports';
import { createServerAddress, parseServerAddress } from './index.ts';

const HOME = 'http://salon.example:8080';

describe('parseServerAddress', () => {
  it.each([
    ['salon.example', 'http://salon.example'],
    [' salon.example:8080 ', HOME],
    ['HTTP://Salon.Example:8080/', HOME],
    ['https://salon.example', 'https://salon.example'],
    ['http://salon.example:80', 'http://salon.example'],
  ])('reads %s', (typed, origin) => expect(parseServerAddress(typed)).toBe(origin));

  it.each([
    '',
    'http://',
    'two words',
    'ftp://salon.example',
    'http://USER:PASS@salon.example',
    'salon.example/settings',
    'salon.example?x=1',
    'salon.example#x',
    'salon.example\\x',
    'http://salon.example:99999',
  ])('refuses %j', (typed) => expect(parseServerAddress(typed)).toBeNull());
});

const CAPABILITIES = {
  apiVersion: 1,
  buildId: 'test',
  serverTime: 0,
  features: {
    handoff: true,
    searchIndex: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: {},
};

type Answer = Partial<{ status: number; finalUrl: string; body: string }> | Error;

/** `https`: what the `https` address answers, when it isn't the same. */
function setup(answer: Answer = {}, https: Answer = answer) {
  let value: unknown;
  const asked: HttpRequest[] = [];
  const http: HttpTransport = {
    kind: 'native',
    canSetRestrictedHeaders: false,
    send(request) {
      asked.push(request);
      const said = request.url.startsWith('https:') ? https : answer;
      if (said instanceof Error) return Promise.reject(said);
      return Promise.resolve({
        status: said.status ?? 200,
        finalUrl: said.finalUrl ?? request.url,
        text: () => Promise.resolve(said.body ?? JSON.stringify(CAPABILITIES)),
      });
    },
  };
  const write = vi.fn((origin: string | undefined) => {
    value = origin;
    return true;
  });
  const address = createServerAddress({ http, kept: { read: () => value, write } });
  return { address, asked, write, set: (next: unknown) => (value = next) };
}

describe('createServerAddress', () => {
  it('has no address of its own, and then asks nothing', () => {
    const { address, asked } = setup();
    expect(address.origin()).toBeNull();
    expect(address.companionBaseUrl()).toBeNull();
    expect(asked).toEqual([]);
  });

  it('keeps what answers as a Salon server does, until it is forgotten', async () => {
    const { address, asked } = setup();
    await expect(address.use('salon.example:8080')).resolves.toBe('kept');
    expect(asked[0]?.url).toBe(`${HOME}/api/v1/capabilities`);
    expect(address.companionBaseUrl()).toBe(`${HOME}/api/v1`);
    expect(address.forget()).toBe(true);
    expect(address.origin()).toBeNull();
  });

  it.each([
    ['another server', { body: '<html>' }, 'not-salon'],
    ['another JSON', { body: '{"hello":1}' }, 'not-salon'],
    ['no such page', { status: 404 }, 'not-salon'],
    ['somewhere else', { finalUrl: 'http://other.example/' }, 'not-salon'],
    ['a long page', fail('CATEGORY_TOO_LARGE', 'probe-companion'), 'not-salon'],
    ['nothing', fail('PROVIDER_UNREACHABLE', 'probe-companion'), 'unreachable'],
    ['no network', fail('DEVICE_OFFLINE', 'probe-companion'), 'offline'],
  ])('does not keep %s', async (_what, answer, result) => {
    const { address, write } = setup(answer);
    await expect(address.use(HOME)).resolves.toBe(result);
    expect(write).not.toHaveBeenCalled();
  });

  const NOTHING = fail('PROVIDER_UNREACHABLE', 'probe-companion');
  it.each([
    ['http, when both answer', {}, {}, 'http://salon.example'],
    ['https, when http says nothing', NOTHING, {}, 'https://salon.example'],
    [
      'https, when http sends there',
      { finalUrl: 'https://salon.example/api/v1/capabilities' },
      {},
      'https://salon.example',
    ],
  ])('without a scheme, keeps %s', async (_what, http, https, origin) => {
    const { address, asked } = setup(http, https);
    await expect(address.use('salon.example')).resolves.toBe('kept');
    expect(asked.map(({ url }) => new URL(url).origin)).toEqual([
      'http://salon.example',
      'https://salon.example',
    ]);
    expect(address.origin()).toBe(origin);
  });

  it('asks only the scheme that was typed, and only the port that was typed or is usual', async () => {
    const { address, asked } = setup(NOTHING);
    await address.use('https://salon.example');
    await address.use('http://salon.example');
    await address.use('salon.example:8080');
    expect(asked.map(({ url }) => new URL(url).origin)).toEqual([
      'https://salon.example',
      'http://salon.example',
      'http://salon.example:8080',
      'https://salon.example:8080',
    ]);
  });

  it('with two refusals, tells the one that helps more', async () => {
    const { address } = setup(NOTHING, { status: 404 });
    await expect(address.use('salon.example')).resolves.toBe('not-salon');
  });

  it('asks nothing for what is no address, and keeps nothing once given up', async () => {
    const { address, asked, write } = setup();
    await expect(address.use('two words')).resolves.toBe('not-an-address');
    expect(asked).toEqual([]);
    const giveUp = new AbortController();
    const used = address.use(HOME, giveUp.signal);
    giveUp.abort();
    await expect(used).resolves.toBe('unreachable');
    expect(write).not.toHaveBeenCalled();
  });

  it('says that the device did not keep it, and does not trust what it finds there', async () => {
    const { address, write, set } = setup();
    write.mockReturnValueOnce(false);
    await expect(address.use(HOME)).resolves.toBe('not-kept');
    for (const found of [7, null, 'http://USER:PASS@salon.example', 'javascript:x']) {
      set(found);
      expect(address.companionBaseUrl()).toBeNull();
    }
  });
});
