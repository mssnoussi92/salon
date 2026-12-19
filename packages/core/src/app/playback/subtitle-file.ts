// A subtitle file from the device (PLY-07a; OD-09 §2): its bytes read as text, then as cues. The
// player hands in what the user picked in the file picker; nothing here keeps or logs it.
// - Text: UTF-8, with or without its BOM; UTF-16 when a BOM says so; otherwise one of the two
//   Windows code pages the household's files come in: Windows-1256 when the bytes look Arabic, else
//   Windows-1252 (French accents). `TextDecoder` has both on every v0.1 engine (Chromium 79, iOS 16).
// - Windows-1256 kept the French accented small letters where Windows-1252 has them (à, â, ç, è, é,
//   ê, ë, î, ï, ô, ù, û), and put Arabic letters on most other high bytes. So the bytes look Arabic
//   when most of their high bytes (0x80 and above) are Arabic letters or vowel marks there: a French
//   file has almost none of those (they are capital accented letters and rare signs in 1252).
// - Refused: a file over SUBTITLE_FILE_MAX_BYTES (2 MB: a feature film's subtitles are 50 to 150 kB),
//   and a file with no cue in it (an empty file, a picture, a format other than SubRip or WebVTT).
import { MB } from '../../ports/index.ts';
import { parseSubtitles } from './subtitles.ts';
import type { OutsideSubtitles } from './types.ts';

/** The largest file read (PLY-07a: "refuse files over 2 MB"). */
export const SUBTITLE_FILE_MAX_BYTES = 2 * MB;

/** Why a file gave no subtitles: the words the player shows for each are its own. */
export type SubtitleFileProblem = 'too-large' | 'no-cues';

export type SubtitleFileResult =
  | { readonly ok: true; readonly subtitles: OutsideSubtitles }
  | { readonly ok: false; readonly problem: SubtitleFileProblem };

/**
 * Arabic letters and vowel marks in Windows-1256, leaving out the bytes it shares with Windows-1252's
 * French letters: ء to ض (0xC1–0xD6), ط to ك (0xD8–0xDF), ل, م to و, ى, ي, and the harakat.
 */
function isArabic1256(byte: number): boolean {
  return (
    (byte >= 0xc1 && byte <= 0xd6) ||
    (byte >= 0xd8 && byte <= 0xdf) ||
    byte === 0xe1 ||
    (byte >= 0xe3 && byte <= 0xe6) ||
    byte === 0xec ||
    byte === 0xed ||
    (byte >= 0xf0 && byte <= 0xf3) ||
    byte === 0xf5 ||
    byte === 0xf6 ||
    byte === 0xf8 ||
    byte === 0xfa
  );
}

/** More than half of the high bytes are Arabic letters in Windows-1256. */
export function looksArabic(bytes: Uint8Array): boolean {
  let high = 0;
  let arabic = 0;
  for (const byte of bytes) {
    if (byte < 0x80) continue;
    high += 1;
    if (isArabic1256(byte)) arabic += 1;
  }
  return arabic > 0 && arabic * 2 > high;
}

/** The file's text: see the header for the order the encodings are tried in. */
export function decodeSubtitleBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // `fatal`: bytes that aren't UTF-8 throw instead of turning into U+FFFD. The BOM is dropped.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(looksArabic(bytes) ? 'windows-1256' : 'windows-1252').decode(bytes);
  }
}

/**
 * What the menu, the trigger and the toast name the subtitles by: the file's name without its
 * `.srt` or `.vtt`, which every file the picker offers has ("Film.2019.FRENCH.srt" →
 * "Film.2019.FRENCH"); the whole name when nothing else is left (".srt").
 */
function labelOf(name: string): string {
  const whole = name.trim();
  const bare = whole.replace(/\.(?:srt|vtt)$/iu, '').trim();
  return bare === '' ? whole : bare;
}

/**
 * The subtitles in a picked file, named by the file (`name`, as the picker gives it, less its
 * extension), or why there are none. Nothing is kept here: the caller holds the result for the
 * item only.
 */
export function readSubtitleFile(name: string, bytes: Uint8Array): SubtitleFileResult {
  if (bytes.byteLength > SUBTITLE_FILE_MAX_BYTES) return { ok: false, problem: 'too-large' };
  const cues = parseSubtitles(decodeSubtitleBytes(bytes));
  if (cues.length === 0) return { ok: false, problem: 'no-cues' };
  return { ok: true, subtitles: { source: 'file', label: labelOf(name), cues } };
}
