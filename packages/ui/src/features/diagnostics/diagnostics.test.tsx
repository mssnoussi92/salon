// Settings → Diagnostics (US-52a; PRD US-52 AC1–AC4; 05 §4.13, §4.15.2, §5.4, §5.8) in the real
// shell, focus engine and kit, reached from Settings' row, over CORE-14's real DiagnosticsService
// and logger: the facts, the performance table, the three logs in UI-04's list and their live
// refresh, the report, keys (TV, desktop), the mouse and touch, French, the empty and loading
// states, and that nothing on the page or in the report holds a credential, a host or a URL.
import type { AppLogger, DiagnosticsService } from '@salon/core/app';
import { appError } from '@salon/core/domain';
import type { InputAction } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { diagnosticsEn } from './messages.en.ts';
import { diagnosticsFr } from './messages.fr.ts';
import { REFRESH_MS } from './diagnostics-model.ts';
import {
  HOST,
  STREAM_URL,
  USER_AGENT,
  settle,
  startDiagnostics,
  stopDiagnostics,
  type DiagnosticsHarness,
  type ManualClock,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDiagnostics();
  dom.restore();
});

const en = diagnosticsEn;

/**
 * A session's worth: a cold start, a cached category, two zaps and a failed film, three keys (one
 * of them webOS's nameless Back, one the browser's Back), two plays started and one failed, an
 * error record and two log lines. Every free text carries the account's placeholders and host.
 */
function session(service: DiagnosticsService, logger: AppLogger, clock: ManualClock): void {
  service.recordSpan({ type: 'home-ready', start: 0, end: 2_140 });
  clock.advance(1_000);
  service.recordSpan({
    type: 'category-open',
    start: 0,
    end: 180,
    kind: 'live',
    id: '12',
    cached: true,
  });
  clock.advance(1_000);
  service.recordSpan({
    type: 'zap',
    start: 0,
    settled: 400,
    request: 460,
    end: 2_460,
    kind: 'live',
    id: '1001',
    engine: 'hlsjs',
  });
  clock.advance(1_000);
  service.recordSpan({
    type: 'zap',
    start: 0,
    settled: 400,
    request: 500,
    end: 3_500,
    kind: 'live',
    id: '1002',
  });
  clock.advance(1_000);
  service.recordSpan({
    type: 'play-vod',
    start: 0,
    request: 300,
    end: 9_000,
    kind: 'movie',
    id: `${STREAM_URL}`,
    engine: 'html5',
    outcome: 'STREAM_FAILED',
  });
  clock.advance(1_000);
  service.recordKey({
    phase: 'down',
    key: 'ArrowDown',
    code: 'ArrowDown',
    keyCode: 40,
    action: 'down',
    consumed: true,
  });
  clock.advance(1_000);
  service.recordKey({
    phase: 'down',
    key: '',
    code: '',
    keyCode: 461,
    action: 'back',
    consumed: true,
  });
  clock.advance(1_000);
  service.recordKey({
    phase: 'down',
    key: '',
    code: '',
    keyCode: 0,
    consumed: false,
    delivery: 'popstate',
  });
  service.countStart();
  service.countStart();
  service.countFailure('STREAM_FAILED', 'start');
  clock.advance(1_000);
  service.recordError(
    appError('STREAM_FAILED', 'play', { httpStatus: 502, details: `GET ${STREAM_URL} refused` }),
  );
  clock.advance(1_000);
  logger.warn(`engine: error loading ${STREAM_URL}`, { user: 'USER', host: `${HOST}:8080` });
  clock.advance(1_000);
  logger.ingest({
    at: clock.now(),
    level: 'error',
    thread: 'worker',
    message: `catalogue: ${HOST} timed out for USER`,
    fields: { status: 504 },
  });
}

/** What no part of the page or the report may hold (US-52 AC3). */
function expectNothingPrivate(text: string): void {
  expect(text).not.toContain('USER');
  expect(text).not.toContain('PASS');
  expect(text).not.toContain(HOST);
  expect(text).not.toContain('/live/');
  expect(text).not.toContain('http://provider');
  expect(text).not.toMatch(/:8080\b/);
}

async function openReport(page: DiagnosticsHarness): Promise<void> {
  await page.click(page.button(en['diagnostics.report']));
}

describe('the page (from Settings’ Diagnostics row)', () => {
  it('shows the facts, the table, Show report as text, and the logs under their tabs', async () => {
    const page = await startDiagnostics({ before: session });
    expect(page.heading()).toBe(en['diagnostics.title']);
    const facts = page.facts();
    expect(facts[0]).toMatch(/^App Salon 0\.1\.0 · built /);
    expect(facts).toContain('Build 20261211-1405-abc1234');
    expect(facts).toContain('Interface Mode: Desktop (automatic) · Language: English (automatic)');
    expect(facts).toContain(
      'Device data desktop-chromium · formats version 1 · remote keys version 1',
    );
    expect(facts).toContain(`Browser ${USER_AGENT}`);
    expect(facts.find((line) => line.startsWith('Screen'))).toMatch(
      /^Screen 1,920 × 1,080 · window \d[\d,]* × \d[\d,]* · pixel ratio 1 · no touch$/,
    );
    expect(facts.find((line) => line.startsWith('Plays'))).toMatch(
      /^Plays 2 of 3 started \(66\.6 %\) · since /,
    );
    // Memory only (no salon-diag here): the log lines it couldn't write are counted.
    expect(facts).toContain(
      'Logs kept For this session only: this device didn’t keep them · 2 lost',
    );
    // The table: every type, "–" where none was timed; the failed film under its name, out of
    // the count and the percentiles (CORE-14 times the plays that started).
    expect(page.table()).toEqual([
      'Start to usable Home | 1 | 2.1 s | 2.1 s | –',
      'Open a category | 1 | 0.2 s | 0.2 s | 0.2 s',
      'First posters of a category | 0 | – | – | –',
      'Live: OK to first frame | 0 | – | – | –',
      'Zap to first frame | 2 | 2.5 s | 3.5 s | 0.1 s',
      'Film or episode: Play to first frame1 failed | 0 | – | – | –',
      'Resume to first frame | 0 | – | – | –',
    ]);
    expect(page.button(en['diagnostics.report'])).toBeDefined();
    // The timings, newest first, in the list.
    expect(page.rows()[0]).toMatch(/^Film or episode: Play to first frame \/ 9\.0 s \/ /);
  });
});

describe('the logs (UI-04’s list, newest first)', () => {
  it('Timings: each with its total, its time and its shares, the engine and the item', async () => {
    const page = await startDiagnostics({ before: session });
    const rows = page.rows();
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe(
      'Film or episode: Play to first frame / 9.0 s / 21:40:04 · app 0.3 s · network 8.7 s · film http://••• · HTML5 · failed: STREAM_FAILED',
    );
    expect(rows[1]).toBe(
      'Zap to first frame / 3.5 s / 21:40:03 · app 0.1 s · network 3.0 s · wait 0.4 s · channel 1002',
    );
    expect(rows[3]).toBe(
      'Open a category / 0.2 s / 21:40:01 · app 0.2 s · from the cache · Live TV category 12',
    );
    expect(rows[4]).toBe('Start to usable Home / 2.1 s / 21:40:00');
  });

  it('Keys: the name, the action in words, and the code', async () => {
    const page = await startDiagnostics({ before: session });
    await page.click(page.button('Keys3'));
    expect(page.rows()).toEqual([
      'Back from the browser / no action / 21:40:07',
      '(no name) / → Back / 21:40:06 · code – · 461',
      'ArrowDown / → Down / 21:40:05 · code ArrowDown · 40',
    ]);
  });

  it('Errors: the records and the log’s warnings and errors, masked, the worker’s marked', async () => {
    const page = await startDiagnostics({ before: session });
    await page.click(page.button('Errors3'));
    const rows = page.rows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe(
      'catalogue: ••• timed out for ••• / 21:40:10 · Error · data worker · status=504',
    );
    expect(rows[1]).toMatch(/^engine: error loading http:\/\/••• \/ 21:40:09 · Warning · /);
    expect(rows[2]).toBe('STREAM_FAILED / 21:40:08 · play · HTTP 502 · GET http://••• refused');
  });

  it('follows what arrives while the page is open, at most every REFRESH_MS', async () => {
    const page = await startDiagnostics({ before: session });
    await page.click(page.button('Keys3'));
    page.service.recordKey({
      phase: 'repeat',
      key: 'ArrowUp',
      code: 'ArrowUp',
      keyCode: 38,
      action: 'up',
      consumed: false,
    });
    expect(page.rows()).toHaveLength(3);
    page.advance(REFRESH_MS);
    expect(page.rows()[0]).toBe('ArrowUp / → Up / 21:40:10 · code ArrowUp · 38 · held');
    expect(page.button('Keys4')).toBeDefined();
  });

  it('says so when a log is empty (05 §4.15.2), and the table waits for a first timing', async () => {
    const page = await startDiagnostics();
    const text = (): string => page.host.textContent ?? '';
    expect(text()).toContain(en['diagnostics.perf.empty']);
    expect(page.host.querySelector('table')).toBeNull();
    expect(page.facts()).toContain(`Plays ${en['diagnostics.plays.none']}`);
    await page.click(page.button('Keys0'));
    expect(text()).toContain(en['diagnostics.keys.empty']);
    await page.click(page.button('Errors0'));
    expect(text()).toContain(en['diagnostics.errors.empty']);
    expect(page.rows()).toEqual([]);
  });
});

describe('nothing private (US-52 AC3)', () => {
  it('no credential, provider host or stream URL on the page, in any log, or in the report', async () => {
    const page = await startDiagnostics({ before: session });
    const seen: string[] = [page.host.textContent ?? ''];
    for (const tab of ['Keys3', 'Errors3']) {
      await page.click(page.button(tab));
      seen.push(page.host.textContent ?? '');
    }
    await openReport(page);
    const report = page.report() ?? '';
    expect(report).toContain(en['diagnostics.report.private']);
    seen.push(report, page.dialog()?.textContent ?? '');
    for (const text of seen) expectNothingPrivate(text);
  });
});

describe('the report (Show report as text; US-52 AC4)', () => {
  it('holds the facts, the table, the logs oldest first and the plays, read-only', async () => {
    const page = await startDiagnostics({ before: session });
    await openReport(page);
    const dialog = page.dialog();
    expect(dialog?.getAttribute('aria-labelledby')).toBe('diagnostics-report-title');
    expect(dialog?.querySelector('h2')?.textContent).toBe(en['diagnostics.report.title']);
    expect(document.querySelector('textarea')?.readOnly).toBe(true);
    const lines = (page.report() ?? '').split('\n');
    expect(lines[0]).toBe(en['diagnostics.report.heading']);
    expect(lines[1]).toMatch(/^Taken 2026-12-12 21:40:10\.000 \(UTC[+−]\d\d:\d\d\)$/);
    expect(lines).toContain('Build: 20261211-1405-abc1234');
    expect(lines).toContain(`Browser: ${USER_AGENT}`);
    expect(lines).toContain('Event | Count | P50 | P90 | App’s share (P50) | Network (P50)');
    expect(lines).toContain('Zap to first frame | 2 | 2,460 ms | 3,500 ms | 60 ms | 2,000 ms');
    expect(lines).toContain('Film or episode: Play to first frame | 0 · 1 failed | – | – | – | –');
    // The logs read oldest first, with exact times and values.
    const timings = lines.indexOf('Timings');
    expect(lines[timings + 1]).toBe('2026-12-12 21:40:00.000 · Start to usable Home · 2,140 ms');
    expect(lines).toContain('failed before the first frame: STREAM_FAILED 1');
    expect(lines).toContain('stopped after the first frame: (none)');
    const keys = lines.indexOf('Keys');
    expect(lines[keys + 1]).toBe(
      '2026-12-12 21:40:05.000 · ArrowDown · → Down · code ArrowDown · 40',
    );
    const errors = lines.indexOf('Errors');
    expect(lines[errors + 1]).toBe(
      '2026-12-12 21:40:08.000 · STREAM_FAILED · play · HTTP 502 · GET http://••• refused',
    );
  });

  it('desktop: Select all selects the text; Close and Back close it, the focus back on its button', async () => {
    const page = await startDiagnostics({ before: session });
    await openReport(page);
    expect(page.focused()).toBe('report.text');
    await page.click(page.button(en['diagnostics.report.select']));
    const area = document.querySelector('textarea');
    expect(document.activeElement).toBe(area);
    expect(area?.selectionStart).toBe(0);
    expect(area?.selectionEnd).toBe(area?.value.length);
    await page.click(page.button(en['diagnostics.report.close']));
    expect(page.dialog()).toBeNull();
    expect(page.focused()).toBe('report');
    await openReport(page);
    page.press('back');
    await settle();
    expect(page.dialog()).toBeNull();
    expect(page.heading()).toBe(en['diagnostics.title']);
    expect(page.focused()).toBe('report');
  });
});

describe('by keys (TV)', () => {
  it('from Settings’ row: on Show report as text; Down to the formats, the tabs and the list; Back to the row', async () => {
    const page = await startDiagnostics({ uiMode: 'tv', before: session, stayInSettings: true });
    for (let i = 0; i < 6 && page.focused() !== 'section.diagnostics'; i += 1) page.press('down');
    expect(page.focused()).toBe('section.diagnostics');
    page.press('right');
    expect(page.focused()).toBe('row.diagnostics');
    page.press('ok');
    await settle();
    expect(page.heading()).toBe(en['diagnostics.title']);
    expect(page.focused()).toBe('report');
    // TV has its Back key: no ‹ Back.
    expect(() => page.button(en['diagnostics.back'])).toThrow();
    page.press('down');
    expect(page.focused()).toBe('formats.list');
    // The formats are read, not pressed.
    page.press('ok');
    expect(page.dialog()).toBeNull();
    page.press('down');
    expect(page.focused()).toBe('timings');
    page.press('right');
    expect(page.focused()).toBe('keys');
    page.press('ok');
    page.press('down');
    expect(page.engine.focused.get()?.index).toBe(0);
    page.press('down');
    expect(page.engine.focused.get()?.index).toBe(1);
    page.press('back');
    await settle();
    expect(page.heading()).not.toBe(en['diagnostics.title']);
    expect(page.focused()).toBe('row.diagnostics');
  });

  it('Errors tab: the focus keeps its place as rows arrive above it, so Up reaches the tabs', async () => {
    const page = await startDiagnostics({ uiMode: 'tv', before: session });
    const press = (action: InputAction): void => {
      page.press(action);
      page.service.recordError(appError('PROVIDER_DOWN', 'load-category'));
      page.advance(REFRESH_MS);
    };
    press('down');
    press('down');
    press('right');
    press('right');
    press('ok');
    press('down');
    press('down');
    expect(page.engine.focused.get()?.index).toBe(1);
    press('up');
    expect(page.engine.focused.get()?.index).toBe(0);
    press('up');
    expect(page.focused()).toBe('errors');
  });

  it('the report: OK opens it on the text; Up and Down scroll it, then Down reaches Close', async () => {
    const page = await startDiagnostics({ uiMode: 'tv', before: session });
    page.press('ok');
    await settle();
    expect(page.focused()).toBe('report.text');
    expect(page.dialog()?.textContent).toContain(en['diagnostics.report.sentence.tv']);
    // Nothing to copy on a TV: no Select all.
    expect(() => page.button(en['diagnostics.report.select'])).toThrow();
    const area = document.querySelector('textarea');
    if (area === null) throw new Error('no report');
    // The text is taller than its box: 1,200 px to scroll (installDom's boxes are 1,004 px high).
    Object.defineProperty(area, 'scrollHeight', { configurable: true, get: () => 2_204 });
    window.dispatchEvent(new Event('resize'));
    page.press('down');
    expect(page.focused()).toBe('report.text');
    expect(area.scrollTop).toBeGreaterThan(0);
    page.press('up');
    expect(area.scrollTop).toBe(0);
    for (let i = 0; i < 40 && page.focused() === 'report.text'; i += 1) page.press('down');
    expect(area.scrollTop).toBe(1_200);
    expect(page.focused()).toBe('report.close');
    page.press('ok');
    await settle();
    expect(page.dialog()).toBeNull();
    expect(page.focused()).toBe('report');
  });
});

describe('by the mouse (desktop) and the finger (touch)', () => {
  it('desktop: ‹ Back goes back to Settings', async () => {
    const page = await startDiagnostics({ before: session });
    await page.click(page.button(en['diagnostics.back']));
    expect(page.heading()).not.toBe(en['diagnostics.title']);
  });

  it('touch: ‹ Back, the tabs by a tap, and the report in a Sheet with Select all and ✕', async () => {
    const page = await startDiagnostics({ uiMode: 'touch', before: session });
    expect(page.button(en['diagnostics.back'])).toBeDefined();
    await page.click(page.button('Errors3'));
    expect(page.rows()[0]).toMatch(/^catalogue: /);
    await openReport(page);
    expect(page.dialog()?.querySelector('h2')?.textContent).toBe(en['diagnostics.report.title']);
    expect(page.button(en['diagnostics.report.select'])).toBeDefined();
    // The Sheet's ✕ closes it; no second Close.
    const closers = [...document.querySelectorAll('[role="dialog"] button')].filter(
      (b) => b.getAttribute('aria-label') === 'Close' || b.textContent?.trim() === 'Close',
    );
    expect(closers).toHaveLength(1);
    await page.click(page.button('Close'));
    expect(page.dialog()).toBeNull();
  });
});

describe('the film database’s key on the home server (CMP-06)', () => {
  const films = (page: DiagnosticsHarness): string | undefined =>
    page.facts().find((line) => line.startsWith('Film database'));

  it.each([
    ['present', 'Film database The home server has its key'],
    ['missing', 'Film database Its key is missing on the home server'],
    ['refused', 'Film database It refuses the home server’s key'],
  ])('%s: a line says so, last of the facts, and in the report', async (tmdbKey, line) => {
    const page = await startDiagnostics({ health: () => Promise.resolve({ tmdbKey }) });
    expect(page.facts().pop()).toBe(line);
    await openReport(page);
    expect(page.report()).toContain(line.replace('Film database ', 'Film database: '));
  });

  it.each([
    ['without a companion', () => Promise.resolve(null)],
    ['when it isn’t set up', () => Promise.resolve({ status: 'ok', counts: {} })],
    ['with a word this build doesn’t know', () => Promise.resolve({ tmdbKey: 'later' })],
    ['when nobody answers', () => Promise.reject(new Error('timeout'))],
  ])('no line %s', async (_name, health) => {
    const page = await startDiagnostics({ health });
    expect(films(page)).toBeUndefined();
    expect(page.facts()).toHaveLength((await startDiagnostics()).facts().length);
  });

  it('in French', async () => {
    const health = () => Promise.resolve({ tmdbKey: 'missing' });
    const page = await startDiagnostics({ locale: 'fr-FR', health });
    expect(page.facts().pop()).toBe('Base de films Sa clé manque sur le serveur de la maison');
  });
});

describe('loading, a version file that didn’t load, French', () => {
  it('a text bar while /version.json loads; "Not known" and "–" when it fails', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const page = await startDiagnostics({
      version: () =>
        new Promise<unknown>((_resolve, reject) => {
          fail = reject;
        }),
    });
    expect(page.facts().slice(0, 2)).toEqual(['App ', 'Build ']);
    fail(new Error('404'));
    await settle();
    expect(page.facts().slice(0, 2)).toEqual([`App ${en['diagnostics.app.unknown']}`, 'Build –']);
  });

  it('French: the words, the decimal comma and the narrow space before a colon', async () => {
    const page = await startDiagnostics({ locale: 'fr-FR', before: session });
    expect(page.heading()).toBe(diagnosticsFr['diagnostics.title']);
    expect(page.facts()).toContain(
      'Interface Mode\u202F: Ordinateur (automatique) · Langue\u202F: Français (automatique)',
    );
    // A no-break space before the unit (05 §7.6).
    expect(page.table()[4]).toBe(
      'Zapping jusqu’à l’image | 2 | 2,5\u00A0s | 3,5\u00A0s | 0,1\u00A0s',
    );
    await page.click(page.button(diagnosticsFr['diagnostics.report']));
    const lines = (page.report() ?? '').split('\n');
    expect(lines[0]).toBe(diagnosticsFr['diagnostics.report.heading']);
    expect(lines).toContain('Build\u202F: 20261211-1405-abc1234');
    expect(lines).toContain('en échec avant la première image\u202F: STREAM_FAILED 1');
    expectNothingPrivate(page.report() ?? '');
  });
});
