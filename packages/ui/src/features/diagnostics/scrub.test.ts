// The Diagnostics screen's last mask (US-52a; US-52 AC3): every URL, the known hosts, IP addresses
// and `host:port` go; version strings and plain words stay. Placeholders only.
import { MASK } from '@salon/core/app';
import { describe, expect, it } from 'vitest';
import { createScrubber } from './scrub.ts';

const scrub = createScrubber(() => ['provider.example']);

describe('createScrubber', () => {
  it('masks every URL, whatever its scheme, and keeps the scheme', () => {
    expect(scrub('GET http://provider.example:8080/live/USER/PASS/1.ts failed')).toBe(
      `GET http://${MASK} failed`,
    );
    expect(scrub('source blob:http://192.0.2.7:8080/abc')).toBe(`source blob:http://${MASK}`);
    expect(scrub('see https://other.example/x?y=1, then stop')).toBe(
      `see https://${MASK} then stop`,
    );
  });

  it('masks the hosts it knows as whole names, in any case, and nothing inside another word', () => {
    expect(scrub('host provider.example refused')).toBe(`host ${MASK} refused`);
    expect(scrub('PROVIDER.EXAMPLE timed out')).toBe(`${MASK} timed out`);
    expect(scrub('host=provider.example:8080 user=•••')).toBe(`host=${MASK} user=•••`);
    expect(scrub('myprovider.example.org')).toBe('myprovider.example.org');
  });

  it('follows the hosts the app knows at each call', () => {
    let hosts: readonly string[] = [];
    const live = createScrubber(() => hosts);
    expect(live('tv.example said no')).toBe('tv.example said no');
    hosts = ['tv.example'];
    expect(live('tv.example said no')).toBe(`${MASK} said no`);
  });

  it('masks IP addresses with their port, and any name:port', () => {
    expect(scrub('connect 192.0.2.7:8080 refused')).toBe(`connect ${MASK} refused`);
    expect(scrub('at 10.0.0.1')).toBe(`at ${MASK}`);
    expect(scrub('peer [2001:db8::1]:8080 closed')).toBe(`peer ${MASK} closed`);
    expect(scrub('unknown.example:8000 down')).toBe(`${MASK} down`);
  });

  it('keeps version strings, key names and plain words', () => {
    const agent = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0 Safari/537.36';
    expect(scrub(agent)).toBe(agent);
    expect(scrub('playback: playing kind=live engine=hlsjs')).toBe(
      'playback: playing kind=live engine=hlsjs',
    );
    expect(scrub('ArrowDown 40 ok 12:30:05')).toBe('ArrowDown 40 ok 12:30:05');
  });
});
