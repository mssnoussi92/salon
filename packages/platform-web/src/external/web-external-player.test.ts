// The web ExternalPlayerPort (US-45a; core/app/playback DESIGN.md §11): what each device family is
// offered from the v1 capability table, and `open`, which hands nothing over yet.
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import type { DeviceFamily, ExternalMedia, PlaybackSource } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { createWebExternalPlayer } from './web-external-player.ts';

function portFor(family: DeviceFamily) {
  const engine = { name: 'chromium' as const, major: 120 };
  return createWebExternalPlayer({
    profile: capabilityProfileFor({ family, engine }, CAPABILITY_TABLE),
    engineMajor: engine.major,
  });
}

const LIVE: ExternalMedia = { mode: 'live', container: 'm3u8' };
const media = (container: string): ExternalMedia => ({ mode: 'vod', container });

describe('createWebExternalPlayer (US-45a)', () => {
  it('desktop: Copy stream link for live, a film of any container and one with no container', () => {
    for (const family of ['desktop-chromium', 'desktop-firefox', 'desktop-safari'] as const) {
      const port = portFor(family);
      for (const item of [LIVE, media('mp4'), media('mkv'), media('avi'), media('ts'), media('')]) {
        expect(port.options(item), `${family} ${item.mode} ${item.container}`).toEqual([
          'copy-link',
        ]);
      }
    }
  });

  it('a container is matched in any case, as the table writes it', () => {
    expect(portFor('desktop-chromium').options(media('AVI'))).toEqual(['copy-link']);
  });

  it('the iPhone, the CHiQ, an Android browser and the LG: nothing yet (US-45b, US-45c)', () => {
    const families: readonly DeviceFamily[] = [
      'ios-safari',
      'ios-standalone',
      'android-launcher',
      'android-tv-browser',
      'android-apk',
      'android-browser',
      'lg-webos-browser',
      'lg-webos-app',
    ];
    for (const family of families) {
      const port = portFor(family);
      for (const item of [LIVE, media('mp4'), media('mkv'), media('avi')]) {
        expect(port.options(item), `${family} ${item.container}`).toEqual([]);
      }
    }
  });

  it('a kind is listed once even where a rule names it twice', () => {
    const profile = capabilityProfileFor(
      { family: 'desktop-chromium', engine: { name: 'chromium', major: 120 } },
      CAPABILITY_TABLE,
    );
    const twice = { via: 'external', external: 'copy-link', confidence: 'verified' } as const;
    const port = createWebExternalPlayer({
      profile: { ...profile, rules: [{ when: {}, routes: [twice, twice] }] },
      engineMajor: 120,
    });
    expect(port.options(media('mp4'))).toEqual(['copy-link']);
  });

  it('a profile with no matching rule offers nothing', () => {
    const profile = capabilityProfileFor(
      { family: 'desktop-chromium', engine: { name: 'chromium', major: 120 } },
      CAPABILITY_TABLE,
    );
    const port = createWebExternalPlayer({ profile: { ...profile, rules: [] }, engineMajor: 120 });
    expect(port.options(media('mp4'))).toEqual([]);
  });

  it('open hands nothing over: copy-link never reaches it, and no other kind is here yet', async () => {
    const source: PlaybackSource = {
      url: 'http://provider.example:8080/movie/USER/PASS/1.mp4',
      mode: 'vod',
      container: 'mp4',
    };
    await expect(
      portFor('desktop-chromium').open('vlc-ios', source, { title: 'Film' }),
    ).resolves.toBe('failed');
  });
});
