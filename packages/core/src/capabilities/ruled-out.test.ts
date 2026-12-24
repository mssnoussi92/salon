// What a profile's rules say this device can't play (CORE-20).
import { describe, expect, it } from 'vitest';
import type { DeviceFamily } from '../ports/device.ts';
import { ruledOut } from './ruled-out.ts';
import { capabilityProfileFor, type MediaFacts } from './select.ts';

const desktop = capabilityProfileFor({
  family: 'desktop-chromium',
  engine: { name: 'chromium', major: 120 },
});

describe('ruledOut: the profile’s own rule says that this device doesn’t play it (CORE-20)', () => {
  const on = (family: DeviceFamily, media: Omit<MediaFacts, 'mode'>): boolean =>
    ruledOut(
      capabilityProfileFor({ family, engine: { name: 'chromium', major: 120 } }),
      { mode: 'vod', ...media },
      120,
    );

  it.each<[DeviceFamily, string, boolean]>([
    ['desktop-chromium', 'mp4', false],
    ['desktop-chromium', 'mkv', false],
    ['desktop-chromium', 'avi', true],
    ['android-browser', 'mkv', false],
    ['android-browser', 'avi', true],
    ['ios-safari', 'mkv', true],
    ['lg-webos-browser', 'avi', false],
    // A film opened from Home may name no container.
    ['desktop-chromium', '', false],
  ])('%s, %j: %s', (family, container, out) => {
    expect(on(family, { container })).toBe(out);
  });

  it('a codec that a page has read: its badge says it doesn’t play; a warning doesn’t rule it out', () => {
    expect(on('desktop-chromium', { container: 'mkv', codecs: { audio: 'dts' } })).toBe(true);
    expect(on('desktop-chromium', { container: 'mkv', codecs: { audio: 'ac3' } })).toBe(false);
  });

  it('a profile with no rule for it plays it nowhere', () => {
    const none = { ...desktop, rules: [] };
    expect(ruledOut(none, { mode: 'vod', container: 'mp4' }, 120)).toBe(true);
  });
});
