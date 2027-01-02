// Diagnostics in the Android app (AND-06): what the app says of the device, and nothing of a browser.
import { nativeFormatLines, type NativeReportFacts } from '@salon/core/capabilities';
import { afterEach, expect, it, vi } from 'vitest';
import { startDiagnostics, stopDiagnostics } from './test-support.tsx';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));
afterEach(stopDiagnostics);

const FACTS: NativeReportFacts = {
  app: { versionName: '1.0.0', versionCode: 515_000 },
  sdkInt: 30,
  ui: 'tv',
  memory: { totalMb: 1536, lowRam: true },
  decoders: {
    video: [{ codec: 'hevc', maxHeight: 2160 }, { codec: 'mpeg2' }],
    audio: ['aac', 'eac3'],
  },
  outputs: { audio: [] },
};
const report = () => Promise.resolve({ formats: nativeFormatLines(FACTS), native: FACTS });

it.each([
  [
    'en-GB',
    'What this device plays',
    [
      'Android app 1.0.0 (515000) · Android API 30 · 1.5 GB of memory · short of memory, says Android',
      'Pictures in hardware HEVC 2160p · MPEG-2',
      'Sound decoded here AAC · E-AC-3',
      'Sound sent undecoded None',
    ],
    '4K film, HEVC: Yes [hevc: hardware 2160]',
  ],
  [
    'fr-FR',
    'Ce que cet appareil sait lire',
    [
      'Application Android 1.0.0 (515000) · API Android 30 · 1,5 Go de mémoire · peu de mémoire, selon Android',
      'Images par le matériel HEVC 2160p · MPEG-2',
      'Son décodé ici AAC · E-AC-3',
      'Son envoyé sans décodage Aucun',
    ],
    'Film 4K, HEVC\u202F: Oui [hevc: hardware 2160]',
  ],
] as const)(
  '%s: the page and its text say what the app said',
  async (locale, title, facts, line) => {
    const page = await startDiagnostics({ uiMode: 'tv', locale, report });
    expect(page.facts()).toEqual(expect.arrayContaining([...facts]));
    expect(page.host.textContent).toContain(title);
    expect(page.formats()).toHaveLength(13);
    expect(page.formats().join()).not.toMatch(/hls\.js/);
    page.press('ok');
    const text = page.report() ?? '';
    expect(text).toContain(line);
    expect(text).toContain('HEVC 2160p · MPEG-2');
    expect(text).not.toMatch(/canPlayType|hls\.js/);
  },
);
