// Where the player offers "Load a subtitle file…" (PLY-07a): data for every profile, never on the
// TVs, on an Android phone or tablet (`android-browser` since OD-13; before, `android-tv-browser`
// when its user agent said a phone or a tablet).
import { describe, expect, it } from 'vitest';
import { LAUNCHER_UA_TOKEN } from '../ports/index.ts';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { capabilityProfileFor } from './select.ts';
import { SUBTITLE_FILE_TABLE, subtitleFilesFor } from './subtitle-files.ts';
import { detectDevice } from './user-agents.ts';

const TOUCH = { uiModeHint: 'touch' } as const;
const TV = { uiModeHint: 'tv' } as const;
const DESKTOP = { uiModeHint: 'desktop' } as const;

describe('the subtitle file data (PLY-07a)', () => {
  it('has a row for every profile of the capability table, and none for another', () => {
    const ids = CAPABILITY_TABLE.profiles.map((profile) => profile.id).sort();
    expect(Object.keys(SUBTITLE_FILE_TABLE).sort()).toEqual(ids);
  });

  it('never on the TV profiles, whatever the layout', () => {
    for (const id of ['lg-webos-browser', 'lg-webos-app', 'android-launcher', 'android-apk']) {
      for (const device of [TV, TOUCH, DESKTOP]) expect(subtitleFilesFor(id, device)).toBe(false);
    }
  });

  it('on desktop browsers, the iPhone and an Android phone or tablet, whatever the layout', () => {
    const ids = ['desktop-chromium', 'desktop-firefox', 'desktop-safari', 'ios-safari'];
    for (const id of [...ids, 'ios-standalone', 'android-browser']) {
      for (const device of [TV, TOUCH, DESKTOP]) expect(subtitleFilesFor(id, device)).toBe(true);
    }
  });

  it('on a TV’s Android browser only when its user agent said a phone or a tablet', () => {
    expect(subtitleFilesFor('android-tv-browser', TOUCH)).toBe(true);
    expect(subtitleFilesFor('android-tv-browser', TV)).toBe(false);
    expect(subtitleFilesFor('android-tv-browser', DESKTOP)).toBe(false);
  });

  it('gives no for an unknown profile', () => {
    expect(subtitleFilesFor('some-other-device', TOUCH)).toBe(false);
    expect(subtitleFilesFor('constructor', DESKTOP)).toBe(false);
  });

  it('from the user agents: a phone, a tablet and a laptop yes; the CHiQ, the LG and a TV browser no', () => {
    const offered = (userAgent: string): boolean => {
      const device = detectDevice({ userAgent, standalone: false });
      return subtitleFilesFor(capabilityProfileFor(device).id, device);
    };
    const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    const android = (model: string): string =>
      `Mozilla/5.0 (Linux; Android 14; ${model}) ${chrome}`;
    // Chrome's reduced user agent names every phone `K`; a phone says `Mobile`, a tablet doesn't.
    expect(offered(android('K'))).toBe(true);
    expect(offered(android('K').replace('Safari/', 'Mobile Safari/'))).toBe(true);
    expect(offered(`Mozilla/5.0 (X11; Linux x86_64) ${chrome}`)).toBe(true);
    expect(offered(android('TV'))).toBe(false);
    expect(offered(`${android('CHiQ')} ${LAUNCHER_UA_TOKEN}`)).toBe(false);
    expect(offered(`Mozilla/5.0 (Web0S; Linux/SmartTV) ${chrome}`)).toBe(false);
  });
});
