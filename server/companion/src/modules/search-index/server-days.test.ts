// When each provider's server had its build of the day, on a real folder (US-72; ADR-0011 §1, AM-74).
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sourceKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serverMarkOf } from './identity.ts';
import { createServerDays, DAY_MS, DAYS_FILE } from './server-days.ts';

const NOW = 1_798_000_000_000;
const KEY = Buffer.alloc(32, 7);
const markOf = (host: string, port = 8080): string =>
  serverMarkOf(KEY, sourceKeyOf('xtream', { scheme: 'http', host, port }));
const [ONE, TWO] = [markOf('provider.example'), markOf('other.example')];

let dir: string;
let now: number;
let lines: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-days-'));
  now = NOW;
  lines = [];
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});
function opened(folder = dir) {
  const log = { warn: (message: string) => void lines.push(message) };
  const days = createServerDays({ dir: folder, now: () => now, log });
  days.open();
  return days;
}
const text = (): string => readFileSync(join(dir, DAYS_FILE), 'utf8');

describe('a server’s day', () => {
  it('lasts 24 h, over a restart, and is that server’s alone', () => {
    const days = opened();
    expect(days.leftOf(ONE)).toBe(0);
    days.use(ONE);
    now += DAY_MS / 4;
    for (const one of [days, opened()]) {
      expect(one.leftOf(ONE)).toBe((DAY_MS * 3) / 4);
      expect(one.leftOf(TWO)).toBe(0);
    }
    now = NOW + DAY_MS - 1;
    expect(opened().leftOf(ONE)).toBe(1);
    now += 1;
    expect(opened().leftOf(ONE)).toBe(0);
    expect(lines).toEqual([]);
  });

  it.each([1, DAY_MS / 2, DAY_MS - 1, 30 * DAY_MS])(
    'that lies %i ms in the future refuses nothing: the clock was moved back',
    (ahead) => {
      now = NOW + ahead;
      const days = opened();
      days.use(ONE);
      now = NOW;
      for (const one of [days, opened()]) expect(one.leftOf(ONE)).toBe(0);
      // The build that follows uses a day of 24 h, by the clock of now.
      days.use(ONE);
      expect(opened().leftOf(ONE)).toBe(DAY_MS);
      now = NOW + DAY_MS;
      expect(opened().leftOf(ONE)).toBe(0);
    },
  );
});

describe('the file', () => {
  it('names no server, is this user’s alone, and holds no day that is over', () => {
    const days = opened();
    days.use(ONE);
    now += DAY_MS;
    days.use(TWO);
    expect(JSON.parse(text())).toEqual({ [TWO]: now });
    expect(TWO).toMatch(/^[0-9a-f]{32}$/);
    expect(statSync(join(dir, DAYS_FILE)).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([DAYS_FILE]);
  });

  it.each(['', '{"', '[]', 'null', '{"provider.example":1}', `{"${ONE}":"x"}`])(
    'that is damaged (%j) counts for nothing, and is written anew',
    (damaged) => {
      writeFileSync(join(dir, DAYS_FILE), damaged);
      const days = opened();
      expect(days.leftOf(ONE)).toBe(0);
      days.use(ONE);
      expect(JSON.parse(text())).toEqual({ [ONE]: NOW });
    },
  );

  it('that can’t be written is said once each time, without its path, and memory has the day', () => {
    const days = opened(join(dir, 'gone'));
    days.use(ONE);
    expect(days.leftOf(ONE)).toBe(DAY_MS);
    expect(lines).toEqual(['server days not kept']);
  });
});

it('a server’s mark is another one for another address or another key', () => {
  const others = [
    TWO,
    markOf('provider.example', 80),
    serverMarkOf(Buffer.alloc(32, 8), 'x' as never),
  ];
  expect(new Set([ONE, ...others]).size).toBe(4);
});
