import { describe, expect, it } from 'vitest';
import type { DeviceFamily, EngineName, UiMode } from '../ports/device.ts';
import { isLauncherUserAgent } from '../ports/launcher.ts';
import { capabilityProfileFor, keyMapFor } from './select.ts';
import { USER_AGENT_TABLE, detectDevice, type UserAgentTable } from './user-agents.ts';

// Real-looking user agents, as each browser publishes its format; no device has reported one to
// this project yet (docs/09 §4: "No TV user agent seen"), so the TV rows stay UNVERIFIED.
const UA = {
  lgWebOs6:
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager',
  lgWebOs22:
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 DMOST/2.0.0 (; LGE; webOSTV; WEBOS22 03.20.67; W22_O22N;)',
  lgWebOs24:
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.211 Safari/537.36 WebAppManager',
  lgWebOs5:
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager',
  chiqLauncher:
    'Mozilla/5.0 (Linux; Android 11; Smart TV Build/RP1A.201005.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Safari/537.36 SalonLauncher/1',
  chiqWebViewWithoutToken:
    'Mozilla/5.0 (Linux; Android 11; Smart TV Build/RP1A.201005.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Safari/537.36',
  launcherFutureToken:
    'Mozilla/5.0 (Linux; Android 11; Smart TV Build/RP1A.201005.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Safari/537.36 SalonLauncher/10',
  googleTv:
    'Mozilla/5.0 (Linux; Android 12; Chromecast Build/STTE.230319.008) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36',
  fireTv:
    'Mozilla/5.0 (Linux; Android 9; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.230 Safari/537.36',
  // Chrome's reduced user agent on an Android phone, and on a tablet (or an unfolded phone): no
  // `Mobile`. The model is always `K`, so no real device is named.
  androidPhone:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  iphone16:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  iphone17HomeScreen:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iphone26:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  linuxChromium:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/120.0.6099.224 Chrome/120.0.6099.224 Safari/537.36',
  headlessChrome79:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/79.0.3945.0 Safari/537.36',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
  windowsFirefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
} as const;

type Case = readonly [
  name: keyof typeof UA,
  standalone: boolean,
  family: DeviceFamily,
  engine: EngineName,
  major: number,
  uiModeHint: UiMode,
];

describe('the user-agent table v2 (PLT-03, OD-08 defaults; PLT-03b, OD-13)', () => {
  it('is dataVersion 2 (OD-13), with unique row names', () => {
    expect(USER_AGENT_TABLE.dataVersion).toBe(2);
    const ids = USER_AGENT_TABLE.rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('holds no stateful pattern (no g or y flag)', () => {
    const all = [
      ...USER_AGENT_TABLE.fallback.version,
      ...USER_AGENT_TABLE.rules.flatMap((r) => [...(r.patterns ?? []), ...r.version]),
    ];
    for (const pattern of all) expect(pattern.flags).not.toMatch(/[gy]/);
  });

  it.each<Case>([
    ['lgWebOs6', false, 'lg-webos-browser', 'chromium', 79, 'tv'],
    ['lgWebOs22', false, 'lg-webos-browser', 'chromium', 87, 'tv'],
    ['lgWebOs24', false, 'lg-webos-browser', 'chromium', 108, 'tv'],
    ['lgWebOs5', false, 'lg-webos-browser', 'chromium', 68, 'tv'],
    ['chiqLauncher', false, 'android-launcher', 'chromium', 120, 'tv'],
    ['chiqWebViewWithoutToken', false, 'android-tv-browser', 'chromium', 120, 'tv'],
    ['launcherFutureToken', false, 'android-tv-browser', 'chromium', 120, 'tv'],
    ['googleTv', false, 'android-tv-browser', 'chromium', 117, 'tv'],
    ['fireTv', false, 'android-tv-browser', 'chromium', 120, 'tv'],
    // OD-13: a phone or a tablet is no longer read as a TV's browser; still touch, still Chromium.
    ['androidPhone', false, 'android-browser', 'chromium', 131, 'touch'],
    ['androidTablet', false, 'android-browser', 'chromium', 131, 'touch'],
    ['iphone16', false, 'ios-safari', 'webkit', 16, 'touch'],
    ['iphone16', true, 'ios-standalone', 'webkit', 16, 'touch'],
    ['iphone17HomeScreen', true, 'ios-standalone', 'webkit', 17, 'touch'],
    ['iphone26', false, 'ios-safari', 'webkit', 26, 'touch'],
    ['iphoneChrome', false, 'ios-safari', 'webkit', 17, 'touch'],
    ['windowsChrome', false, 'desktop-chromium', 'chromium', 131, 'desktop'],
    ['windowsChrome', true, 'desktop-chromium', 'chromium', 131, 'desktop'],
    ['windowsEdge', false, 'desktop-chromium', 'chromium', 131, 'desktop'],
    ['linuxChromium', false, 'desktop-chromium', 'chromium', 120, 'desktop'],
    ['headlessChrome79', false, 'desktop-chromium', 'chromium', 79, 'desktop'],
    ['linuxFirefox', false, 'desktop-firefox', 'gecko', 128, 'desktop'],
    ['windowsFirefox', false, 'desktop-firefox', 'gecko', 133, 'desktop'],
    ['macSafari', false, 'desktop-safari', 'webkit', 17, 'desktop'],
  ])('%s (standalone %s) → %s, %s %i, %s', (name, standalone, family, engine, major, ui) => {
    expect(detectDevice({ userAgent: UA[name], standalone })).toEqual({
      family,
      engine: { name: engine, major },
      uiModeHint: ui,
    });
  });

  it.each(['', 'curl/8.5.0', 'Mozilla/5.0 (compatible; UnknownBrowser/1.0)'])(
    'an unknown user agent %j gets the fallback, with no engine version',
    (userAgent) => {
      expect(detectDevice({ userAgent })).toEqual({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 0 },
        uiModeHint: 'desktop',
      });
    },
  );

  it('finds the launcher exactly when isLauncherUserAgent does (04 §4.2)', () => {
    for (const userAgent of Object.values(UA)) {
      const launcher = detectDevice({ userAgent }).family === 'android-launcher';
      expect(launcher, userAgent).toBe(isLauncherUserAgent(userAgent));
    }
  });

  it('gives every sample a capability profile and a key map of its own family', () => {
    for (const userAgent of Object.values(UA)) {
      for (const standalone of [false, true]) {
        const device = detectDevice({ userAgent, standalone });
        expect(capabilityProfileFor(device).id, userAgent).toBe(device.family);
        expect(keyMapFor(device).id, userAgent).toBe(device.family);
      }
    }
  });

  it('an LG below the Chromium 79 floor keeps the LG keys and limits (the family’s row)', () => {
    const device = detectDevice({ userAgent: UA.lgWebOs5 });
    expect(keyMapFor(device).keys['kc:461']).toBe('back');
    expect(capabilityProfileFor(device).limits.maxCategoryBytes).toBe(12_000_000);
  });

  it('OD-13: a phone or a tablet opens a category up to 32 MB; the TVs and the launcher 12 MB', () => {
    const limit = (name: keyof typeof UA): number =>
      capabilityProfileFor(detectDevice({ userAgent: UA[name] })).limits.maxCategoryBytes;
    expect([limit('androidPhone'), limit('androidTablet')]).toEqual([32_000_000, 32_000_000]);
    for (const name of [
      'chiqLauncher',
      'chiqWebViewWithoutToken',
      'googleTv',
      'lgWebOs6',
    ] as const) {
      expect(limit(name), name).toBe(12_000_000);
    }
  });

  it('reads a table row by row: tokens and patterns must all match, first row wins', () => {
    const table: UserAgentTable = {
      dataVersion: 9,
      rules: [
        {
          id: 'both',
          tokens: ['Tok/1'],
          patterns: [/Chrome\//],
          family: 'android-launcher',
          engine: 'chromium',
          version: [/Chrome\/(\d+)/],
          uiModeHint: 'tv',
        },
        {
          id: 'token-only',
          tokens: ['Tok/1'],
          family: 'lg-webos-app',
          engine: 'chromium',
          version: [/Nope\/(\d+)/, /Tok\/(\d+)/],
          uiModeHint: 'tv',
        },
      ],
      fallback: { family: 'desktop-safari', engine: 'webkit', version: [], uiModeHint: 'desktop' },
    };
    expect(detectDevice({ userAgent: 'X Chrome/90 Tok/1' }, table).family).toBe('android-launcher');
    expect(detectDevice({ userAgent: 'X Tok/1' }, table)).toEqual({
      family: 'lg-webos-app',
      engine: { name: 'chromium', major: 1 },
      uiModeHint: 'tv',
    });
    // A token is a whole space-separated word: Tok/10 is not Tok/1.
    expect(detectDevice({ userAgent: 'X Chrome/90 Tok/10' }, table).family).toBe('desktop-safari');
  });
});
