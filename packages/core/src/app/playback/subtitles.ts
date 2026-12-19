// Subtitles from outside the stream, as text (PLY-07a; OD-09 §2): SubRip (`.srt`) and WebVTT
// (`.vtt`) read into cues, and cues written back as one WebVTT file with the timing offset applied,
// which the engine shows as a `<track>` (DESIGN.md §10.2). Pure: no DOM, no clock, no log.
// - Times: `00:01:02,345` (SubRip's comma) or `00:01:02.345`, the hours optional (`01:02.345`).
// - Numbering: SubRip's cue numbers and WebVTT's cue identifiers are dropped; a number left just
//   above the next timing line (a file with no blank line between cues) is not taken as text.
// - Words: `<i>`, `<b>` and `<u>` stay; every other tag (`<font …>`, `<v Name>`, `<c.yellow>`) goes,
//   its words kept; `{\an8}`-style override codes go; `&`, `<` and `>` are escaped, and the common
//   entities a file may already carry (`&amp;`, `&lt;`, `&nbsp;` …) are read first, so they aren't
//   escaped twice. WebVTT cue settings (`line:0`, `align:start`) are left out: every cue is placed
//   and styled the same, by the player's `::cue` rule.
// - A cue with no words, or that ends before it starts, is left out; the rest are sorted by start.
import type { SubtitleCue } from './types.ts';

/** `HH:MM:SS,mmm`, `MM:SS.mmm`, and the fraction optional. */
const TIME = String.raw`(?:\d+:)?\d{1,2}:\d{1,2}(?:[,.]\d{1,3})?`;
const TIMING = new RegExp(String.raw`^\s*(${TIME})\s*-->\s*(${TIME})(?:\s|$)`);
/** An SRT cue number left above the next timing line (no blank line between the cues). */
const CUE_NUMBER = /^\s*\d+\s*$/;
/** ASS/SSA override codes inside braces: `{\an8}`, `{\i1}`, `{\pos(10,20)}`. */
const OVERRIDE = /\{\\[^}]*\}/g;
/**
 * A tag: `<i>`, `</b>`, `<br/>`, `<font color="…">`, `<v Name>`, `<i.loud>`, `<00:01.000>`. A `<`
 * followed by a space is a word (`a < b`), escaped with the rest.
 */
const TAG = /<(\/?)([a-zA-Z0-9][^\s<>/]*)[^<>]*>/g;
const KEPT_TAGS = new Set(['i', 'b', 'u']);
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  lrm: '\u200E',
  rlm: '\u200F',
};
const ENTITY = /&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g;

/** Seconds from `HH:MM:SS,mmm`; the fraction's digits are a fraction (`,5` is half a second). */
function secondsOf(time: string): number {
  const [clock = '', fraction = ''] = time.split(/[,.]/);
  const parts = clock.split(':').map((part) => parseInt(part, 10));
  const [s = 0, m = 0, h = 0] = parts.reverse();
  const frac = fraction === '' ? 0 : parseInt(fraction, 10) / 10 ** fraction.length;
  return h * 3600 + m * 60 + s + frac;
}

function readEntities(text: string): string {
  return text.replace(ENTITY, (whole, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined) return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec !== undefined ? parseInt(dec, 10) : parseInt(hex ?? '', 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Words between tags: entities read, then `&`, `<` and `>` escaped for WebVTT. */
const wordsOf = (text: string): string =>
  readEntities(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A cue's lines as WebVTT cue text: override codes and tags other than `<i>`, `<b>`, `<u>` gone
 * (`<br>` becomes a new line), the words escaped; blank lines dropped. '' when no words are left.
 */
export function cueTextOf(lines: readonly string[]): string {
  const raw = lines.join('\n').replace(OVERRIDE, '');
  let out = '';
  let from = 0;
  for (let tag = TAG.exec(raw); tag !== null; tag = TAG.exec(raw)) {
    out += wordsOf(raw.slice(from, tag.index));
    from = tag.index + tag[0].length;
    // `<i.loud>` is italic with a class: the name is what comes before the first dot.
    const name = (tag[2] ?? '').split('.')[0]?.toLowerCase() ?? '';
    if (KEPT_TAGS.has(name)) out += `<${tag[1] ?? ''}${name}>`;
    else if (name === 'br') out += '\n';
  }
  out += wordsOf(raw.slice(from));
  const kept = out
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  // Tags alone are no words: `<i></i>` shows nothing.
  return kept.some((line) => line.replace(/<\/?[ibu]>/g, '').trim() !== '') ? kept.join('\n') : '';
}

interface Draft {
  readonly start: number;
  readonly end: number;
  readonly lines: string[];
}

/** The cues of a SubRip or WebVTT text (the format is told by the timing lines, not the name). */
export function parseSubtitles(text: string): SubtitleCue[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const cues: SubtitleCue[] = [];
  let draft: Draft | null = null;
  const finish = (): void => {
    if (draft === null) return;
    const words = cueTextOf(draft.lines);
    if (words !== '' && draft.end > draft.start) {
      cues.push({ start: draft.start, end: draft.end, text: words });
    }
    draft = null;
  };
  for (const line of lines) {
    const timing = TIMING.exec(line);
    if (timing !== null) {
      // A file with no blank line between cues: the next cue's number is not this one's words.
      const last = draft?.lines[draft.lines.length - 1];
      if (draft !== null && last !== undefined && CUE_NUMBER.test(last)) draft.lines.pop();
      finish();
      draft = {
        start: secondsOf(timing[1] ?? ''),
        end: secondsOf(timing[2] ?? ''),
        lines: [],
      };
    } else if (line.trim() === '') {
      finish();
    } else {
      draft?.lines.push(line);
    }
  }
  finish();
  // Stable: cues that start together keep the file's order.
  return cues
    .map((cue, index) => ({ cue, index }))
    .sort((a, b) => a.cue.start - b.cue.start || a.index - b.index)
    .map(({ cue }) => cue);
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** `HH:MM:SS.mmm`, to the millisecond. */
function timestampOf(sec: number): string {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}.${pad(ms % 1000, 3)}`;
}

/**
 * One WebVTT file of `cues`, each moved by `offsetSec` (+ later, − earlier). A cue moved before the
 * film's start is cut at 0, or left out when it ends there.
 */
export function toWebVtt(cues: readonly SubtitleCue[], offsetSec = 0): string {
  const out = ['WEBVTT', ''];
  for (const cue of cues) {
    const end = cue.end + offsetSec;
    if (end <= 0) continue;
    const start = Math.max(0, cue.start + offsetSec);
    out.push(`${timestampOf(start)} --> ${timestampOf(end)}`, cue.text, '');
  }
  return out.join('\n');
}
