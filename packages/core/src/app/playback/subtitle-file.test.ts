// A subtitle file from the device (PLY-07a; DESIGN.md §10.2): its bytes read as UTF-8 (with or
// without a BOM), UTF-16 by its BOM, else Windows-1256 when they look Arabic, else Windows-1252;
// then its cues, or why there are none. The texts are written for the test; their bytes in each
// code page come from the code page's own table. The same files, as files, are read in a real
// Chromium by platform-web's outside-track test.
import { describe, expect, it } from 'vitest';
import { MB } from '../../ports/index.ts';
import { decodeSubtitleBytes, looksArabic, readSubtitleFile } from './subtitle-file.ts';
import { loadSubtitleReader } from './subtitle-reader.ts';
import { SUBTITLE_FILE_MAX_BYTES } from './types.ts';

const FRENCH = [
  '1',
  '00:00:01,000 --> 00:00:03,000',
  'Été comme hiver, à côté du château.',
  '',
  '2',
  '00:00:04,000 --> 00:00:06,000',
  '« Ça va ? » — Très bien, merci : 5 €.',
  '',
].join('\r\n');

const ARABIC = [
  '1',
  '00:00:01,000 --> 00:00:03,000',
  'مرحبا بكم في البيت',
  '',
  '2',
  '00:00:04,000 --> 00:00:06,000',
  'كيف حالك اليوم؟',
  '',
].join('\r\n');

/** `text` in a single-byte Windows code page, through that page's table (test only). */
function encode(text: string, codePage: 'windows-1252' | 'windows-1256'): Uint8Array {
  const high = new TextDecoder(codePage).decode(
    Uint8Array.from({ length: 128 }, (_, i) => i + 128),
  );
  const byteOf = new Map<string, number>();
  Array.from(high).forEach((char, i) => byteOf.set(char, i + 128));
  return Uint8Array.from(Array.from(text), (char) => {
    const code = char.charCodeAt(0);
    if (code < 0x80) return code;
    const byte = byteOf.get(char);
    if (byte === undefined) throw new Error(`no ${codePage} byte for U+${code.toString(16)}`);
    return byte;
  });
}

/** `text` as UTF-8 (the core has no TextEncoder). */
function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const c = char.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f));
      out.push(0x80 | (c & 0x3f));
    }
  }
  return Uint8Array.from(out);
}
const withBom = (bytes: Uint8Array): Uint8Array => Uint8Array.from([0xef, 0xbb, 0xbf, ...bytes]);

function utf16(text: string, order: 'le' | 'be'): Uint8Array {
  const out = order === 'le' ? [0xff, 0xfe] : [0xfe, 0xff];
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    const pair = [unit & 0xff, unit >> 8];
    out.push(...(order === 'le' ? pair : pair.reverse()));
  }
  return Uint8Array.from(out);
}

describe('decodeSubtitleBytes: the encodings a household’s files come in (PLY-07a)', () => {
  it('UTF-8, with or without its BOM, French and Arabic alike', () => {
    expect(decodeSubtitleBytes(utf8(FRENCH))).toBe(FRENCH);
    expect(decodeSubtitleBytes(withBom(utf8(FRENCH)))).toBe(FRENCH);
    expect(decodeSubtitleBytes(utf8(ARABIC))).toBe(ARABIC);
    expect(decodeSubtitleBytes(withBom(utf8(ARABIC)))).toBe(ARABIC);
  });

  it('Windows-1256 when the bytes look Arabic', () => {
    const bytes = encode(ARABIC, 'windows-1256');
    expect(looksArabic(bytes)).toBe(true);
    expect(decodeSubtitleBytes(bytes)).toBe(ARABIC);
  });

  it('Windows-1252 otherwise: French accents, guillemets, the euro sign', () => {
    const bytes = encode(FRENCH, 'windows-1252');
    expect(looksArabic(bytes)).toBe(false);
    expect(decodeSubtitleBytes(bytes)).toBe(FRENCH);
  });

  it('a French file with capital accents still reads as Windows-1252', () => {
    const text = 'ÉTÉ À PARIS, Élodie, Ève et Ëlle — été, déjà, où, ça';
    expect(decodeSubtitleBytes(encode(text, 'windows-1252'))).toBe(text);
  });

  it('UTF-16 when its BOM says so', () => {
    expect(decodeSubtitleBytes(utf16(ARABIC, 'le'))).toBe(ARABIC);
    expect(decodeSubtitleBytes(utf16(FRENCH, 'be'))).toBe(FRENCH);
  });

  it('plain ASCII reads the same whichever way', () => {
    expect(decodeSubtitleBytes(utf8('Hello'))).toBe('Hello');
    expect(looksArabic(utf8('Hello'))).toBe(false);
    expect(looksArabic(new Uint8Array(0))).toBe(false);
  });
});

describe('readSubtitleFile: the cues, or why there are none (PLY-07a)', () => {
  it('names the subtitles by the file and gives their cues', () => {
    const result = readSubtitleFile('  Film.fr.srt ', encode(FRENCH, 'windows-1252'));
    if (!result.ok) throw new Error(result.problem);
    expect(result.subtitles).toMatchObject({ source: 'file', label: 'Film.fr' });
    expect(result.subtitles.vtt(0)).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nÉté comme hiver, à côté du château.\n\n' +
        '00:00:04.000 --> 00:00:06.000\n« Ça va ? » — Très bien, merci : 5 €.\n',
    );
    const arabic = readSubtitleFile('Film.ar.srt', encode(ARABIC, 'windows-1256'));
    const words = arabic.ok ? arabic.subtitles.vtt(0) : '';
    expect(words).toContain('\nمرحبا بكم في البيت\n');
    expect(words).toContain('\nكيف حالك اليوم؟\n');
  });

  it('writes them again at each offset, which they don’t keep', () => {
    const result = readSubtitleFile('Film.fr.srt', utf8(FRENCH));
    if (!result.ok) throw new Error(result.problem);
    expect(result.subtitles.vtt(-0.5)).toContain('00:00:00.500 --> 00:00:02.500\nÉté');
    expect(result.subtitles.vtt(1)).toContain('00:00:02.000 --> 00:00:04.000\nÉté');
  });

  it('is what the lazy part gives (CHORE-SIZE-17)', async () => {
    await expect(loadSubtitleReader()).resolves.toBe(readSubtitleFile);
  });

  it('drops the .srt or .vtt from the name, whatever its case, and nothing else', () => {
    const labelOf = (name: string): string => {
      const result = readSubtitleFile(name, utf8('1\n00:00:01,000 --> 00:00:02,000\nOui\n'));
      return result.ok ? result.subtitles.label : '';
    };
    expect(
      labelOf('Example.Film.Two.2019.MULTi.1080p.WEB-DL.x264.AAC-GROUP.FRENCH.forced.srt'),
    ).toBe('Example.Film.Two.2019.MULTi.1080p.WEB-DL.x264.AAC-GROUP.FRENCH.forced');
    expect(labelOf('Film.FR.VTT')).toBe('Film.FR');
    expect(labelOf('Film (AR).srt.txt')).toBe('Film (AR).srt.txt');
    expect(labelOf('Film.srt.srt')).toBe('Film.srt');
    // Nothing left without it: the whole name.
    expect(labelOf(' .srt ')).toBe('.srt');
  });

  it('refuses a file over 2 MB without reading it', () => {
    expect(SUBTITLE_FILE_MAX_BYTES).toBe(2 * MB);
    const big = new Uint8Array(SUBTITLE_FILE_MAX_BYTES + 1);
    expect(readSubtitleFile('big.srt', big)).toEqual({ ok: false, problem: 'too-large' });
  });

  it('refuses a file with no cue: empty, text only, a picture', () => {
    expect(readSubtitleFile('empty.srt', new Uint8Array(0))).toEqual({
      ok: false,
      problem: 'no-cues',
    });
    expect(readSubtitleFile('notes.txt', utf8('Une liste de courses\n\n'))).toEqual({
      ok: false,
      problem: 'no-cues',
    });
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    expect(readSubtitleFile('picture.srt', png)).toEqual({ ok: false, problem: 'no-cues' });
    // Exactly 2 MB is read, and has no cue here.
    const spaces = new Uint8Array(SUBTITLE_FILE_MAX_BYTES).fill(0x20);
    expect(readSubtitleFile('spaces.srt', spaces)).toEqual({ ok: false, problem: 'no-cues' });
  });
});
