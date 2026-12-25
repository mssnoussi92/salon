// The device report in Diagnostics (US-52b; PRD US-52 AC5): the formats in words, English and French,
// and the key test in the real shell and focus engine: every key shows and none acts, Back always
// leaves, a mouse and a finger too, it ends alone after 30 s, and nothing is recorded outside it.
// `page.key` plays the root's part: the action through the shell, then the key to who listens.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { KEY_TEST_IDLE_MS } from './diagnostics-model.ts';
import { diagnosticsEn as en } from './messages.en.ts';
import { diagnosticsFr as fr } from './messages.fr.ts';
import {
  linesOf,
  reportOf,
  settle,
  startDiagnostics,
  stopDiagnostics,
  type DiagnosticsHarness,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDiagnostics();
  dom.restore();
});

const ARROW_DOWN = { key: 'ArrowDown', keyCode: 40, action: 'down' } as const;
const OK = { key: 'Enter', keyCode: 13, action: 'ok' } as const;
/** webOS's Back: a code and no name. */
const LG_BACK = { key: '', code: '', keyCode: 461, action: 'back' } as const;
const HISTORY_BACK = { key: '', code: '', delivery: 'popstate' } as const;

/** The keys the test shows, newest first. */
const shown = (page: DiagnosticsHarness): string[] =>
  linesOf(page.dialog()?.querySelector('dl') ?? null, ': ');
const recorded = (page: DiagnosticsHarness): string[] =>
  page.service.snapshot().keys.map((key) => key.key || (key.delivery ?? String(key.keyCode)));

async function openTest(page: DiagnosticsHarness, words: typeof en | typeof fr = en) {
  await page.click(page.button(words['diagnostics.test']));
  expect(page.dialog()?.querySelector('h2')?.textContent).toBe(words['diagnostics.test.title']);
}

describe('what the browser says it plays', () => {
  it('a line per format; what Salon’s rules believe only where it is the opposite', async () => {
    const page = await startDiagnostics({
      report: () =>
        Promise.resolve(
          reportOf({
            live: { element: 'maybe' },
            'live-hlsjs': {},
            'h264-4k': {
              element: 'probably',
              decoding: { supported: true, smooth: false, powerEfficient: false },
            },
            ac3: { element: 'probably' },
          }),
        ),
    });
    expect(page.formats()).toEqual([
      'Live TV, browser: The browser isn’t sure',
      'Live TV, hls.js: Not known',
      'Live TV in HEVC, hls.js: No',
      'HD film, H.264: Yes',
      '4K film, H.264: Yes · may stutter',
      'HD film, HEVC: No · Salon expects yes',
      '4K film, HEVC: No · Salon expects yes',
      '4K film, HEVC 10-bit: No · Salon expects yes',
      'MKV file: No',
      'TS file: No',
      'AVI file: No',
      'Dolby sound, AC-3: Yes · Salon expects no',
      'Dolby sound, E-AC-3: No',
      'DTS sound: No',
    ]);
    expect(page.facts()).toContain('Browser engine Chromium 120');
  });

  it('text bars until it has answered; "Not known" everywhere when its part didn’t load', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const page = await startDiagnostics({
      report: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    });
    expect(page.formats()).toHaveLength(14);
    expect(page.formats()[3]).toBe('HD film, H.264: ');
    fail(new Error('no chunk'));
    await settle();
    expect(page.formats().every((line) => line.endsWith(': Not known'))).toBe(true);
    expect(page.facts().find((line) => line.startsWith('Screen'))).toMatch(/pixel ratio 1$/);
  });

  it('the text report has each line with the question and the raw answers', async () => {
    const page = await startDiagnostics();
    await page.click(page.button(en['diagnostics.report']));
    const lines = (page.report() ?? '').split('\n');
    expect(lines[lines.indexOf(en['diagnostics.formats']) + 7]).toBe(
      '4K film, HEVC: No · Salon expects yes [video/mp4; codecs="hvc1.1.6.L153.B0": canPlayType no, isTypeSupported no, decodingInfo missing]',
    );
  });
});

describe('the key test', () => {
  it('TV: every key shows and none acts, OK included; Back leaves, and is the last one shown', async () => {
    const page = await startDiagnostics({ uiMode: 'tv' });
    // On the title's line, before Show report as text (CHORE-SCREEN-20).
    page.press('left');
    expect(page.focused()).toBe('keytest');
    // The OK that opens it is no key of the test.
    page.key(OK);
    await settle();
    expect(page.focused()).toBe('keytest.keys');
    expect(page.dialog()?.textContent).toContain(en['diagnostics.test.empty']);
    expect(page.dialog()?.textContent).toContain('desktop-chromium · Chromium 120');
    // No button that the remote couldn't press.
    expect(page.dialog()?.querySelector('button')).toBeNull();

    page.key(ARROW_DOWN);
    page.key({ ...ARROW_DOWN, phase: 'repeat' });
    page.key({ ...ARROW_DOWN, phase: 'up' });
    page.key(OK);
    page.key({ key: 'ChannelUp', action: 'channelUp' });
    page.key({ key: '7', code: 'Digit7', keyCode: 55, action: 'digit7' });
    page.key({ key: 'Info', keyCode: 457, consumed: false });
    expect(page.focused()).toBe('keytest.keys');
    expect(shown(page)).toEqual([
      'Info: no action · code 457',
      '7: → Digit 7 · code Digit7 · 55',
      'ChannelUp: → Channel + · code 0',
      'Enter: → OK · code 13',
      'ArrowDown: → Down · code 40 · held',
      'ArrowDown: → Down · code 40',
    ]);

    page.key(LG_BACK);
    await settle();
    expect(page.dialog()).toBeNull();
    expect(page.heading()).toBe(en['diagnostics.title']);
    expect(page.focused()).toBe('keytest');
    expect(recorded(page).slice(-1)).toEqual(['461']);
  });

  it('a TV that sends Back twice: the history step that follows is kept, no other key is', async () => {
    const page = await startDiagnostics({ uiMode: 'tv' });
    await openTest(page);
    page.key(LG_BACK);
    page.key({ key: 'a', keyCode: 65, consumed: false });
    page.key(HISTORY_BACK);
    expect(recorded(page)).toEqual(['461', 'popstate']);
    page.advance(2_000);
    expect(page.listening()).toBe(false);
  });

  it('records nothing before it opens, nor once it is closed', async () => {
    const page = await startDiagnostics();
    expect(page.listening()).toBe(false);
    page.key({ key: 's', keyCode: 83, consumed: false });
    await openTest(page);
    page.key({ key: 'F1', keyCode: 112, consumed: false });
    await page.click(page.button(en['diagnostics.report.close']));
    expect(page.dialog()).toBeNull();
    expect(page.listening()).toBe(false);
    page.key({ key: 's', keyCode: 83, consumed: false });
    expect(recorded(page)).toEqual(['F1']);
    // They stay on the page, in the Keys log, and open the next test.
    await page.click(page.button('Keys1'));
    expect(page.rows()[0]).toMatch(/^F1 \/ no action \/ /);
    await openTest(page);
    expect(shown(page)).toEqual(['F1: no action · code 112']);
  });

  it('ends alone after 30 s without a key, whatever the remote’s Back does', async () => {
    const page = await startDiagnostics({ uiMode: 'tv' });
    page.press('left');
    page.key(OK);
    await settle();
    page.advance(KEY_TEST_IDLE_MS - 1);
    // An unknown Back: a key with no action. It waits 30 s more, then lets go.
    page.key({ key: 'GoBack', keyCode: 4, consumed: false });
    page.advance(KEY_TEST_IDLE_MS - 1);
    expect(page.dialog()).not.toBeNull();
    page.advance(1);
    await settle();
    expect(page.dialog()).toBeNull();
    expect(page.listening()).toBe(false);
    expect(page.focused()).toBe('keytest');
  });

  it('leaving the page ends it', async () => {
    const page = await startDiagnostics();
    await openTest(page);
    expect(page.listening()).toBe(true);
    page.shell.context.navigation.navigate('/home');
    await settle();
    expect(page.listening()).toBe(false);
    page.advance(KEY_TEST_IDLE_MS);
    expect(page.heading()).toBe('Home');
  });

  it('touch: in a sheet with its ✕, the browser’s Back shown as such', async () => {
    const page = await startDiagnostics({ uiMode: 'touch' });
    await openTest(page);
    page.key({ ...HISTORY_BACK, action: 'back' });
    await settle();
    expect(page.dialog()).toBeNull();
    await openTest(page);
    expect(shown(page)).toEqual(['Back from the browser: → Back']);
    await page.click(page.button('Close'));
    expect(page.dialog()).toBeNull();
    expect(page.listening()).toBe(false);
  });

  it('desktop: the arrows can’t go from the box to Close, so OK doesn’t close it', async () => {
    const page = await startDiagnostics();
    await openTest(page);
    page.key(ARROW_DOWN);
    expect(page.focused()).toBe('keytest.keys');
    page.key(OK);
    await settle();
    expect(page.dialog()).not.toBeNull();
    expect(shown(page)).toHaveLength(2);
  });

  it('desktop: with the focus on Close (Tab, or a mouse button held on it), no key acts either', async () => {
    const page = await startDiagnostics();
    await openTest(page);
    // The engine's focus, not the DOM's alone: the root's `focusin` listener isn't in this harness.
    page.engine.focus('keytest.close');
    expect(page.focused()).toBe('keytest.close');
    page.key(OK);
    await settle();
    expect(page.dialog()).not.toBeNull();
    page.key({ key: 'ArrowUp', keyCode: 38, action: 'up' });
    expect(page.focused()).toBe('keytest.close');
    expect(page.dialog()).not.toBeNull();
    expect(shown(page)).toHaveLength(2);
  });

  it('French', async () => {
    const page = await startDiagnostics({ locale: 'fr-FR' });
    expect(page.formats()).toContain('Film 4K, HEVC: Non · Salon pense que oui');
    await openTest(page, fr);
    page.key(OK);
    page.key({ key: 'ChannelDown', action: 'channelDown' });
    page.key({ key: 'Info', consumed: false });
    expect(shown(page)).toEqual([
      'Info: sans action · code 0',
      'ChannelDown: → Chaîne − · code 0',
      'Enter: → OK · code 13',
    ]);
  });
});
