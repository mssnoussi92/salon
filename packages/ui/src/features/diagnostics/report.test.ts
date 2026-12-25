// The facts and the report as pure functions (US-52a; US-52 AC1, AC4): the cases the screen's
// tests don't reach (a test build, the UI mode from the address or Settings, plays left out or
// stopped, an empty report), and the logs' order and keys (viewOf). Placeholders only.
import type { DiagnosticsSnapshot } from '@salon/core/app';
import { beforeAll, describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { Translator } from '../../i18n/types.ts';
import { viewOf } from './diagnostics-model.ts';
import { factsOf, type FactsInput } from './facts.ts';
import { buildReport } from './report.ts';

/** Saturday 12 December 2026, 21:40:00, in the test's own time zone. */
const AT = new Date(2026, 11, 12, 21, 40, 0).getTime();

const EMPTY: DiagnosticsSnapshot = {
  takenAt: AT,
  perf: [],
  summary: [],
  counters: { started: 0, failed: {}, dropped: {} },
  m8: { plays: 0, started: 0, appFailed: 0, excluded: 0 },
  keys: [],
  errors: [],
  logs: [],
  storage: { state: 'open', dropped: 0 },
};

function input(overrides: Partial<FactsInput> = {}): FactsInput {
  return {
    version: {
      s: 'ready',
      info: { version: '0.1.0', buildId: '20261211-1405-abc1234', builtAt: AT, test: false },
    },
    ui: { mode: 'tv', source: 'auto', detected: 'tv', setting: 'auto', lowEffects: false },
    language: { choice: 'auto', locale: 'en' },
    rules: { languages: 2, adult: 3, formats: 4, keys: 5 },
    profile: 'lg-webos-browser',
    device: {
      userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/79.0.3945.79',
      screen: { w: 1920, h: 1080, dpr: 1 },
      engine: { name: 'chromium', major: 79 },
    },
    viewport: { w: 1920, h: 1080 },
    snapshot: EMPTY,
    ...overrides,
  };
}

let en: Translator;
let fr: Translator;
beforeAll(async () => {
  en = (await createI18n({ deviceLanguage: 'en-GB' })).translator.get();
  fr = (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get();
});

const valueOf = (facts: ReturnType<typeof factsOf>, id: string): string | null | undefined =>
  facts.find((fact) => fact.id === id)?.value;

describe('factsOf', () => {
  it('a test build says so; the rules and the device data give their versions', () => {
    const facts = factsOf(
      input({
        version: {
          s: 'ready',
          info: { version: '0.1.0', buildId: '20261211-1405-abc1234', builtAt: AT, test: true },
        },
      }),
      en,
    );
    expect(valueOf(facts, 'app')).toMatch(/^Salon 0\.1\.0 · built .+ · Test build$/);
    expect(valueOf(facts, 'rules')).toBe('Languages version 2 · adult keywords version 3');
    expect(valueOf(facts, 'device')).toBe(
      'lg-webos-browser · formats version 4 · remote keys version 5',
    );
    expect(valueOf(facts, 'storage')).toBe('On this device');
  });

  it('says where the UI mode and the language come from', () => {
    const fromUrl = factsOf(
      input({
        ui: { mode: 'touch', source: 'url', detected: 'tv', setting: 'auto', lowEffects: false },
      }),
      en,
    );
    expect(valueOf(fromUrl, 'interface')).toBe(
      'Mode: Touch (from the address) · Language: English (automatic)',
    );
    const chosen = factsOf(
      input({
        ui: {
          mode: 'desktop',
          source: 'setting',
          detected: 'tv',
          setting: 'desktop',
          lowEffects: false,
        },
        language: { choice: 'fr', locale: 'fr' },
      }),
      fr,
    );
    expect(valueOf(chosen, 'interface')).toBe(
      'Mode\u202F: Ordinateur (choisi dans Réglages) · Langue\u202F: Français (choisi dans Réglages)',
    );
  });

  it('plays: the M8 rate, those left out, those stopped while playing, and since when', () => {
    const snapshot: DiagnosticsSnapshot = {
      ...EMPTY,
      counters: {
        since: AT,
        started: 9,
        failed: { STREAM_FAILED: 1, PROVIDER_DOWN: 2 },
        dropped: { STREAM_FAILED: 1 },
      },
      m8: { plays: 10, started: 9, appFailed: 1, excluded: 2, rate: 0.9 },
      storage: { state: 'closed', dropped: 3 },
    };
    const facts = factsOf(input({ snapshot }), en);
    expect(valueOf(facts, 'plays')).toBe(
      '9 of 10 started (90 %) · 2 left out: provider or device · 1 stopped while playing · since Sat 12 Dec 2026',
    );
    expect(valueOf(facts, 'storage')).toBe('Opening… · 3 lost');
  });
});

describe('the device’s own facts (US-52b)', () => {
  it('the engine and its version, the touch, and the player of the last play', () => {
    const facts = factsOf(input({ touch: true }), en);
    expect(valueOf(facts, 'engine')).toBe('Chromium 79');
    expect(valueOf(facts, 'screen')).toBe(
      '1,920 × 1,080 · window 1,920 × 1,080 · pixel ratio 1 · touch screen',
    );
    expect(valueOf(facts, 'player')).toBe('None yet');
    expect(valueOf(factsOf(input({ touch: false }), fr), 'screen')).toMatch(/ · non tactile$/);
    const perf = (['hlsjs', 'html5', undefined] as const).map((engine) => ({
      at: AT,
      type: 'play-live' as const,
      totalMs: 1,
      outcome: 'ok' as const,
      ...(engine === undefined ? {} : { engine }),
    }));
    const played = factsOf(input({ snapshot: { ...EMPTY, perf } }), en);
    expect(valueOf(played, 'player')).toBe('HTML5');
  });
});

describe('buildReport', () => {
  it('an empty session: every section says "(none)", the table "–"', () => {
    const report = buildReport(
      { facts: factsOf(input(), en), formats: [], view: viewOf(EMPTY), takenAt: AT },
      en,
    ).split('\n');
    expect(report.slice(0, 3)).toEqual([
      'Salon diagnostics report',
      expect.stringMatching(/^Taken 2026-12-12 21:40:00\.000 \(UTC[+−]\d\d:\d\d\)$/),
      'No password, user name, server address or stream link is in this report.',
    ]);
    expect(report).toContain('Zap to first frame | 0 | – | – | – | –');
    const after = (title: string): string | undefined => report[report.indexOf(title) + 1];
    expect(after('Timings')).toBe('(none)');
    expect(after('Keys')).toBe('(none)');
    expect(after('Errors')).toBe('(none)');
    expect(report).toContain('started 0');
    expect(report).toContain('failed before the first frame: (none)');
  });
});

describe('viewOf', () => {
  it('newest first, keyed by place; errors and the log’s warnings merged by time', () => {
    const key = {
      phase: 'down',
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      consumed: true,
    } as const;
    const view = viewOf({
      ...EMPTY,
      keys: [
        { ...key, at: AT, key: 'a' },
        { ...key, at: AT, key: 'b' },
        { ...key, at: AT + 5, key: 'c' },
      ],
      errors: [
        { at: AT + 2, code: 'PROVIDER_DOWN', op: 'load-category' },
        { at: AT + 3, code: 'STREAM_FAILED', op: 'play' },
      ],
      logs: [
        { at: AT + 1, level: 'info', thread: 'main', message: 'not an error' },
        { at: AT + 3, level: 'warn', thread: 'main', message: 'slow' },
        { at: AT, level: 'error', thread: 'worker', message: 'failed' },
      ],
    });
    expect(view.keys.map((row) => `${row.key} ${row.event.key}`)).toEqual([
      'key:0 c',
      'key:1 b',
      'key:2 a',
    ]);
    // At the same time, the record before the log line that told of it.
    expect(
      view.errors.map(
        (row) => `${row.key} ${row.kind === 'record' ? row.record.code : row.entry.message}`,
      ),
    ).toEqual(['error:0 STREAM_FAILED', 'error:1 slow', 'error:2 PROVIDER_DOWN', 'error:3 failed']);
  });
});
