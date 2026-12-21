import { describe, expect, it } from 'vitest';
import { ConfigError, inNetworks, loadConfig, normaliseHost } from './config.ts';
import { STAGING_ENV, TAILNET_CLIENT } from './test-support.ts';

/** The message of the ConfigError these variables give; any other result fails the test. */
function refusal(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  throw new Error('loadConfig took it');
}

describe('loadConfig', () => {
  it('reads what infra/render.sh writes for an instance', () => {
    const config = loadConfig(STAGING_ENV);
    expect(config).toMatchObject({
      instance: 'staging',
      listenHost: '127.0.0.1',
      listenPort: 8788,
      trustedProxies: ['127.0.0.1'],
      appOrigins: [
        'http://192.0.2.11:8080',
        'http://salon:8080',
        'http://salon.tailnet.example:8080',
      ],
    });
    expect([...config.allowedHosts]).toEqual([
      '192.0.2.11:8080',
      'salon:8080',
      'salon.tailnet.example:8080',
    ]);
    expect(inNetworks(config.lan, '192.0.2.200')).toBe(true);
    expect(inNetworks(config.lan, TAILNET_CLIENT)).toBe(false);
    expect(inNetworks(config.tailnet, TAILNET_CLIENT)).toBe(true);
    expect(inNetworks(config.tailnet, '100.63.255.255')).toBe(false);
    expect(inNetworks(config.tailnet, '100.128.0.0')).toBe(false);
    expect(inNetworks(config.tailnet, 'fd7a:115c:a1e0:ab12::1')).toBe(true);
    expect(inNetworks(config.tailnet, 'fd7b::1')).toBe(false);
  });

  it('writes hosts as browsers send them: lower case, no :80', () => {
    const { allowedHosts } = loadConfig({
      ...STAGING_ENV,
      SALON_ALLOWED_HOSTS: '192.0.2.11, Salon:80 ,',
    });
    expect([...allowedHosts]).toEqual(['192.0.2.11', 'salon']);
    expect(normaliseHost('SALON:8080')).toBe('salon:8080');
  });

  it('names every missing variable at once', () => {
    expect(refusal({}).split('; ').sort()).toEqual(
      Object.keys(STAGING_ENV)
        .map((name) => `${name} is missing`)
        .sort(),
    );
  });

  it.each([
    ['SALON_INSTANCE', 'production', 'prod or staging or dev'],
    // Anything else could be reached past Caddy, with an X-Forwarded-For of the client's own.
    ['SALON_LISTEN_HOST', '0.0.0.0', 'a loopback address'],
    ['SALON_LISTEN_HOST', '192.0.2.11', 'a loopback address'],
    ['SALON_LISTEN_PORT', '99999', 'a port'],
    ['SALON_LISTEN_PORT', 'http', 'a port'],
    ['SALON_TRUSTED_PROXY', '192.0.2.1', 'a list of loopback addresses'],
    ['SALON_LAN_CIDRS', '192.0.2.0', 'a list of networks'],
    ['SALON_LAN_CIDRS', '192.0.2.0/33', 'a list of networks'],
    ['SALON_LAN_CIDRS', '0.0.0.0/0', 'a list of networks'],
    ['SALON_LAN_CIDRS', '192.0.2.0/24,', 'a list of networks'],
    ['SALON_TAILNET_CIDRS', '::/0', 'a list of networks'],
    ['SALON_ALLOWED_HOSTS', 'http://salon', 'a list of host[:port]'],
    ['SALON_ALLOWED_HOSTS', 'salon/path', 'a list of host[:port]'],
    ['SALON_ALLOWED_HOSTS', ',', 'a list of host[:port]'],
    ['SALON_APP_ORIGINS', 'http://salon/', 'a list of origins'],
    ['SALON_APP_ORIGINS', 'http://salon:80', 'a list of origins'],
    ['SALON_APP_ORIGINS', 'null', 'a list of origins'],
  ])('refuses %s=%s without printing the value', (name, value, want) => {
    const message = refusal({ ...STAGING_ENV, [name]: value });
    expect(message).toContain(`${name} is not ${want}`);
    expect(message.split('; ')).toHaveLength(1);
    // Up to four letters ("http", "::/0") may be in the message itself.
    expect(value.length > 4 && message.includes(value)).toBe(false);
  });
});

describe('inNetworks', () => {
  it('takes an IPv4 address written as IPv6, and refuses what is not an address', () => {
    const { lan } = loadConfig(STAGING_ENV);
    expect(inNetworks(lan, '::ffff:192.0.2.7')).toBe(true);
    expect(inNetworks(lan, '::ffff:203.0.113.7')).toBe(false);
    for (const text of ['', 'unknown', '192.0.2.7:1234', '192.0.2.7, 192.0.2.8']) {
      expect(inNetworks(lan, text)).toBe(false);
    }
  });
});
