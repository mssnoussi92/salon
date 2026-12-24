// Subtitle files from the device, read in a real Chromium (PLY-07a; core/app/playback DESIGN.md
// §10.2): the self-written files of ./subtitle-fixtures, in the code pages a household's files come
// in, through the core's reader (`loadSubtitleReader`) and Chromium's own TextDecoder. The html5 engine's
// `<track>` is html5-engine.test.ts's; the cues' timing on the element, with the offset,
// controller-html5.test.ts's.
import { loadSubtitleReader } from '@salon/core/app';
import { describe, expect, it } from 'vitest';
import arVtt from './subtitle-fixtures/ar-utf8.vtt?url';
import ar1256 from './subtitle-fixtures/ar-windows-1256.srt?url';
import frBom from './subtitle-fixtures/fr-utf8-bom.srt?url';
import fr1252 from './subtitle-fixtures/fr-windows-1252.srt?url';

const FRENCH = [
  'Été comme hiver, à côté du château.',
  '<i>« Ça va ? »</i> — Très bien, merci : 5 €.',
];
const ARABIC = ['مرحبا بكم في البيت', 'كيف حالك اليوم؟'];

async function bytesOf(url: string): Promise<Uint8Array> {
  const answer = await fetch(url);
  return new Uint8Array(await answer.arrayBuffer());
}

describe('the household’s files, read in Chromium (PLY-07a)', () => {
  it.each([
    // Named by the file, less its .srt or .vtt.
    ['fr-windows-1252.srt', 'fr-windows-1252', fr1252, FRENCH],
    ['fr-utf8-bom.srt', 'fr-utf8-bom', frBom, FRENCH],
    ['ar-windows-1256.srt', 'ar-windows-1256', ar1256, ARABIC],
    ['ar-utf8.vtt', 'ar-utf8', arVtt, ARABIC],
  ])('%s', async (name, label, url, words) => {
    const read = await loadSubtitleReader();
    const result = read(name, await bytesOf(url));
    if (!result.ok) throw new Error(result.problem);
    expect(result.subtitles).toMatchObject({ source: 'file', label });
    expect(result.subtitles.vtt(0)).toBe(
      `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${words[0] ?? ''}\n\n` +
        `00:00:04.000 --> 00:00:05.000\n${words[1] ?? ''}\n`,
    );
  });
});
