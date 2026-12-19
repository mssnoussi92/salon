// The user-agent table, v2 (PLT-03, PLT-03b; ADR-0009 decision 1; 03 §3.2 "UA → platform table";
// PRD US-15 AC1). DATA: the user agent decides the device family, the engine and its major
// version, and the UI-mode hint; the family then picks the capability and key-map profiles
// (select.ts). Features never test the user agent themselves (ADR-0005: no `if (isIOS)`).
//
// v1 held OD-08's starting values: no TV user agent has been seen (docs/09 §4, "No TV user agent
// seen"), so the TV rows are written from public documentation and are UNVERIFIED. Every row is
// "OD-08 default; revisit after the owner's device test"; a correction is a row change with a
// `dataVersion` bump (07 §8.2). v2 (OD-13): an Android phone or tablet is `android-browser`, no
// longer `android-tv-browser`, so it takes a profile of its own. The platform (platform-web, PLT)
// adds what a user agent can't say: the screen, the secure context, `canPlayType`, whether the
// page runs as a Home Screen app (`navigator.standalone`) and whether the main pointer is a
// finger (US-15 AC1).
import type { DeviceFamily, DeviceInfo, EngineName, UiMode } from '../ports/device.ts';
import { LAUNCHER_UA_TOKEN } from '../ports/launcher.ts';

/** What a row gives when it matches. */
export interface UserAgentResult {
  readonly family: DeviceFamily;
  /** The family when the page runs as a Home Screen app (`navigator.standalone`, iOS). */
  readonly standaloneFamily?: DeviceFamily;
  readonly engine: EngineName;
  /**
   * Tried in order: the first capture group of the first pattern that matches is the engine's major
   * version; 0 when none matches (below every floor, so no engine range matches).
   */
  readonly version: readonly RegExp[];
  readonly uiModeHint: UiMode;
}

export interface UserAgentRule extends UserAgentResult {
  /** Names the row in tests and in Diagnostics. */
  readonly id: string;
  /** Each must be one of the user agent's space-separated tokens, exactly (as `isLauncherUserAgent`). */
  readonly tokens?: readonly string[];
  /** Each must match the user agent. No `g` or `y` flag: `test` would keep state between calls. */
  readonly patterns?: readonly RegExp[];
}

export interface UserAgentTable {
  /** Shown in Diagnostics; bumped with evidence on every change (07 §8.2). */
  readonly dataVersion: number;
  /** First matching row wins. */
  readonly rules: readonly UserAgentRule[];
  /** When no row matches: a browser the table doesn't know. */
  readonly fallback: UserAgentResult;
}

/** What the user agent tells about the device: the part of `DeviceInfo` this table fills. */
export type DetectedDevice = Pick<DeviceInfo, 'family' | 'engine' | 'uiModeHint'>;

export interface UserAgentInput {
  readonly userAgent: string;
  /** `navigator.standalone === true`: the page runs as an iOS Home Screen app (G0-3). */
  readonly standalone?: boolean;
}

const CHROMIUM_VERSION: readonly RegExp[] = [/Chrom(?:e|ium)\/(\d+)/];
/**
 * iOS: every browser is WebKit, and Safari's `Version/` is the iOS version. A Home Screen app and
 * Chrome on iOS have no `Version/`, so the `OS 16_6` part is next (iOS 26 freezes it at 18_6, still
 * above the iOS 16 floor).
 */
const IOS_VERSION: readonly RegExp[] = [/\bVersion\/(\d+)/, /\bOS (\d+)_/];

/** v2 (OD-13). OD-08 default; revisit after the owner's device test. */
export const USER_AGENT_TABLE: UserAgentTable = {
  dataVersion: 2,
  rules: [
    {
      // The CHiQ through the DIST-07 launcher, which appends its token (04 §4.2). Before every
      // Android row: the launcher's WebView is an Android user agent too.
      id: 'salon-launcher',
      tokens: [LAUNCHER_UA_TOKEN],
      family: 'android-launcher',
      engine: 'chromium',
      version: CHROMIUM_VERSION,
      uiModeHint: 'tv',
    },
    {
      // LG webOS writes `Web0S` (a zero) or `webOS`. UNVERIFIED for the browser (G0-1). The packaged
      // app (`lg-webos-app`, D-9 only) is told apart by its own composition root, not here.
      id: 'lg-webos',
      patterns: [/Web0S|webOS/i],
      family: 'lg-webos-browser',
      engine: 'chromium',
      version: CHROMIUM_VERSION,
      uiModeHint: 'tv',
    },
    {
      // iPhone Safari, and the Home Screen app when the platform says the page is standalone.
      id: 'ios',
      patterns: [/\b(?:iPhone|iPad|iPod)\b/],
      family: 'ios-safari',
      standaloneFamily: 'ios-standalone',
      engine: 'webkit',
      version: IOS_VERSION,
      uiModeHint: 'touch',
    },
    {
      // A browser on an Android TV or Google TV (US-15 AC1). UNVERIFIED: TV browsers vary.
      id: 'android-tv',
      patterns: [/\bAndroid\b/, /\bTV\b|GoogleTV|SmartTV|BRAVIA|Chromecast|\bAFT[A-Z]/i],
      family: 'android-tv-browser',
      engine: 'chromium',
      version: CHROMIUM_VERSION,
      uiModeHint: 'tv',
    },
    {
      // Any other Android browser: a phone or a tablet (Chrome's reduced user agent, with or
      // without `Mobile`), with its own family since OD-13 (v2); before, `android-tv-browser`.
      // Same engine and touch layout as before; only the profile it picks changed.
      id: 'android-other',
      patterns: [/\bAndroid\b/],
      family: 'android-browser',
      engine: 'chromium',
      version: CHROMIUM_VERSION,
      uiModeHint: 'touch',
    },
    {
      id: 'desktop-firefox',
      patterns: [/\bFirefox\/\d/],
      family: 'desktop-firefox',
      engine: 'gecko',
      version: [/\bFirefox\/(\d+)/],
      uiModeHint: 'desktop',
    },
    {
      // Chrome, Chromium, Edge, Opera, and the headless Chromium of the tests (GT-1).
      id: 'desktop-chromium',
      patterns: [/Chrom(?:e|ium)\/\d/],
      family: 'desktop-chromium',
      engine: 'chromium',
      version: CHROMIUM_VERSION,
      uiModeHint: 'desktop',
    },
    {
      // After the Chromium row: Chrome's user agent names Safari too, but never `Version/`.
      id: 'desktop-safari',
      patterns: [/\bVersion\/\d/, /\bSafari\//],
      family: 'desktop-safari',
      engine: 'webkit',
      version: [/\bVersion\/(\d+)/],
      uiModeHint: 'desktop',
    },
  ],
  // Unknown: the most common desktop engine; the build's floor decides whether the app runs.
  fallback: {
    family: 'desktop-chromium',
    engine: 'chromium',
    version: CHROMIUM_VERSION,
    uiModeHint: 'desktop',
  },
};

function majorVersion(patterns: readonly RegExp[], userAgent: string): number {
  for (const pattern of patterns) {
    const digits = pattern.exec(userAgent)?.[1];
    if (digits !== undefined) return parseInt(digits, 10);
  }
  return 0;
}

function rowMatches(rule: UserAgentRule, userAgent: string, tokens: readonly string[]): boolean {
  return (
    (rule.tokens ?? []).every((token) => tokens.includes(token)) &&
    (rule.patterns ?? []).every((pattern) => pattern.test(userAgent))
  );
}

/** The family, engine and UI-mode hint for a user agent: the first matching row, else the fallback. */
export function detectDevice(
  input: UserAgentInput,
  table: UserAgentTable = USER_AGENT_TABLE,
): DetectedDevice {
  const { userAgent } = input;
  const tokens = userAgent.split(' ');
  const row = table.rules.find((rule) => rowMatches(rule, userAgent, tokens)) ?? table.fallback;
  const family =
    input.standalone === true && row.standaloneFamily !== undefined
      ? row.standaloneFamily
      : row.family;
  return {
    family,
    engine: { name: row.engine, major: majorVersion(row.version, userAgent) },
    uiModeHint: row.uiModeHint,
  };
}
