// The Android app's Diagnostics in a real Chromium (AND-06), in French, the longer of the two: one picture
// of the screen has what the device said and what it plays, as the web's has (diagnostics-layout).
import { nativeFormatLines, type NativeReportFacts } from '@salon/core/capabilities';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { startDiagnostics, stopDiagnostics } from './test-support.tsx';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));
beforeAll(() => {
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(stopDiagnostics);

/** More than any device we know says. */
const factsOf = (ui: NativeReportFacts['ui']): NativeReportFacts => ({
  app: { versionName: '1.0.0-staging', versionCode: 515_000 },
  sdkInt: 30,
  ui,
  memory: { totalMb: 1536, lowRam: true },
  decoders: {
    video: ['h264', 'hevc', 'vp9', 'av1', 'mpeg2', 'vp8', 'mpeg4'].map((codec) => ({
      codec,
      maxHeight: 2160,
    })),
    audio: ['aac', 'mp3', 'mp2', 'ac3', 'eac3', 'opus', 'vorbis', 'flac'],
  },
  outputs: { audio: ['ac3', 'eac3', 'dts', 'truehd'] },
});

async function start(ui: 'tv' | 'touch', width: number, height: number) {
  await browser.viewport(width, height);
  const native = factsOf(ui);
  const page = await startDiagnostics({
    uiMode: ui,
    locale: 'fr-FR',
    report: () => Promise.resolve({ formats: nativeFormatLines(native), native }),
  });
  await atRest();
  return page;
}

const rowOf = (words: string): DOMRect => {
  const name = [...document.querySelectorAll('dt')].find((dt) => dt.textContent === words);
  if (name?.parentElement == null) throw new Error(`no ${words}`);
  return name.parentElement.getBoundingClientRect();
};
const SAID = [
  'Application Android',
  'Images par le matériel',
  'Son décodé ici',
  'Son envoyé sans décodage',
];

it('tv: one Down has the formats and what the device said on one screen', async () => {
  const page = await start('tv', 1920, 1080);
  page.press('down');
  await atRest();
  expect(page.focused()).toBe('formats.list');
  const box = document.activeElement?.getBoundingClientRect();
  for (const { top, bottom } of [box ?? new DOMRect(0, -1), ...SAID.map(rowOf)]) {
    expect(top).toBeGreaterThanOrEqual(-0.5);
    expect(bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
  }
});

for (const [width, height] of [
  [390, 844],
  [768, 884],
] as const) {
  it(`touch ${String(width)}×${String(height)}: every word is inside the window`, async () => {
    // Opened on the Fold's large screen: the harness's way through Settings is that one's.
    await start('touch', 768, 884);
    await browser.viewport(width, height);
    await atRest();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    for (const element of document.querySelectorAll('dt, dd')) {
      const { left, right } = element.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width + 0.5);
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    }
  });
}
