// A companion's settings as infra/render.sh writes them to /etc/salon/staging.env, with documentation
// addresses (RFC 5737): for its tests and for the memory benchmark, which runs outside of them.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LAN_CLIENT = '192.0.2.50';
export const LAN_HOST = '192.0.2.11:8080';

/** `state` stands for /var/lib/salon/staging: a folder that the caller makes and removes. */
export function stagingEnv(state: string) {
  const key = join(state, 'index-hmac.key');
  writeFileSync(key, Buffer.alloc(32, 7), { mode: 0o600 });
  return {
    SALON_INSTANCE: 'staging',
    SALON_LISTEN_HOST: '127.0.0.1',
    SALON_LISTEN_PORT: '8788',
    SALON_LAN_CIDRS: '192.0.2.0/24',
    SALON_TAILNET_CIDRS: '100.64.0.0/10,fd7a:115c:a1e0::/48',
    SALON_ALLOWED_HOSTS: `${LAN_HOST},salon:8080,salon.tailnet.example:8080`,
    SALON_APP_ORIGINS: `http://${LAN_HOST},http://salon:8080,http://salon.tailnet.example:8080`,
    SALON_TRUSTED_PROXY: '127.0.0.1',
    SALON_INDEX_DIR: join(state, 'index'),
    SALON_INDEX_DISK_BUDGET_MB: '200',
    SALON_INDEX_HMAC_KEY_FILE: key,
  };
}
