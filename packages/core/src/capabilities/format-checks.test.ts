// The device report's lines (US-52b; US-52 AC5): the list follows the capability table, the browser's
// answers become a word, and the table's belief shows only where it is the opposite.
import { describe, expect, it } from 'vitest';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { mimeOf } from './container-types.ts';
import {
  FORMAT_CHECKS,
  FORMAT_IDS,
  formatLines,
  type FormatAnswer,
  type FormatId,
  type FormatLine,
} from './format-checks.ts';
import type { CapabilityProfile } from '../ports/capabilities.ts';

const profileOf = (id: string): CapabilityProfile => {
  const found = CAPABILITY_TABLE.profiles.find((profile) => profile.id === id);
  if (found === undefined) throw new Error(`no profile ${id}`);
  return found;
};

/** The line of `id` when the browser gives `answer` to every check. */
function lineOf(id: FormatId, answer: FormatAnswer, profile = 'desktop-chromium', major = 120) {
  const lines = formatLines(
    FORMAT_CHECKS.map(() => answer),
    profileOf(profile),
    major,
  );
  const line = lines.find((l) => l.id === id);
  if (line === undefined) throw new Error(`no line ${id}`);
  return line;
}

const YES: FormatAnswer = { element: 'probably', mse: true };
const NO: FormatAnswer = { element: '', mse: false };

describe('the list', () => {
  it('has one check for each ID, in order', () => {
    expect(FORMAT_CHECKS.map((check) => check.id)).toEqual(FORMAT_IDS);
  });

  it('has a line for every container and codec that a rule of the table names', () => {
    const rules = CAPABILITY_TABLE.profiles.flatMap((profile) => profile.rules);
    const audio = FORMAT_CHECKS.map((check) => check.media.codecs?.audio);
    const video = FORMAT_CHECKS.map((check) => check.media.codecs?.video);
    // MP4 and M4V are one type, so one line.
    const types = FORMAT_CHECKS.map((check) => mimeOf(check.media.container));
    for (const { when } of rules) {
      for (const container of when.container ?? []) expect(types).toContain(mimeOf(container));
      for (const codec of when.audio ?? []) expect(audio).toContain(codec);
      for (const codec of when.video ?? []) expect(video).toContain(codec);
    }
  });

  it('asks for sizes with one picture codec, as decodingInfo wants', () => {
    for (const check of FORMAT_CHECKS.filter((c) => c.size !== undefined)) {
      expect(check.types[0]).toMatch(/^video\/mp4; codecs="[^",]+"$/);
    }
  });
});

describe('what the browser says', () => {
  const says = (answer: FormatAnswer, id: FormatId = 'hevc-4k'): FormatLine['says'] =>
    lineOf(id, answer).says;
  const plays = (
    supported: boolean,
    smooth = supported,
  ): NonNullable<FormatAnswer['decoding']> => ({
    supported,
    smooth,
    powerEfficient: false,
  });

  it('by canPlayType alone: yes, no, or not sure', () => {
    expect(says({ element: 'probably' })).toBe('yes');
    expect(says({ element: 'maybe' })).toBe('unsure');
    expect(says({ element: '' })).toBe('no');
  });

  it('with decodingInfo: it settles a "maybe", and a contradiction is "not sure"', () => {
    expect(says({ element: 'maybe', decoding: plays(true) })).toBe('yes');
    expect(says({ element: '', decoding: plays(false) })).toBe('no');
    expect(says({ element: 'probably', decoding: plays(false) })).toBe('unsure');
    expect(says({ element: '', decoding: plays(true) })).toBe('unsure');
    expect(says({ decoding: plays(true) })).toBe('yes');
  });

  it('hls.js’s lines go by Media Source Extensions, the others never', () => {
    expect(says({ element: 'probably', mse: false }, 'live-hlsjs')).toBe('no');
    expect(says({ element: '', mse: true }, 'live-hevc')).toBe('yes');
    expect(says({ element: '', mse: true }, 'mkv')).toBe('no');
  });

  it('an API that isn’t there is "unknown", for every line', () => {
    for (const { says: verdict, expects } of formatLines([], profileOf('lg-webos-browser'), 79)) {
      expect(verdict).toBe('unknown');
      expect(expects).toBeUndefined();
    }
  });

  it('says that a picture may stutter only when it plays it', () => {
    expect(lineOf('hevc-4k', { element: 'probably', decoding: plays(true, false) })).toMatchObject({
      says: 'yes',
      stutters: true,
    });
    expect(lineOf('hevc-4k', { element: '', decoding: plays(false) }).stutters).toBeUndefined();
    expect(lineOf('hevc-4k', { element: 'probably' }).stutters).toBeUndefined();
  });
});

describe('what the table believes, beside the opposite answer only', () => {
  /** The lines that carry a belief: `id: says, expects`. */
  const differences = (answer: FormatAnswer, profile: string, major = 120): string[] =>
    formatLines(
      FORMAT_CHECKS.map(() => answer),
      profileOf(profile),
      major,
    ).flatMap((l) => (l.expects === undefined ? [] : [`${l.id}: ${l.says}, ${l.expects}`]));

  it('desktop Chromium: MP4 is expected; AVI, TS, AC-3 and DTS aren’t; live and MKV aren’t known', () => {
    expect(differences(NO, 'desktop-chromium')).toEqual([
      'h264: no, yes',
      'h264-4k: no, yes',
      'hevc: no, yes',
      'hevc-4k: no, yes',
      'hevc-4k-10bit: no, yes',
    ]);
    expect(differences(YES, 'desktop-chromium')).toEqual([
      'ts: yes, no',
      'avi: yes, no',
      'ac3: yes, no',
      'eac3: yes, no',
      'dts: yes, no',
    ]);
  });

  it('the LG: live by its own player and TS files are expected; DTS isn’t up to webOS 22', () => {
    expect(differences(NO, 'lg-webos-browser', 87)).toContain('live: no, yes');
    expect(differences(NO, 'lg-webos-browser', 87)).toContain('ts: no, yes');
    expect(differences(NO, 'lg-webos-browser', 87).join()).not.toContain('live-hlsjs');
    expect(differences(YES, 'lg-webos-browser', 87)).toEqual(['dts: yes, no']);
    expect(differences(YES, 'lg-webos-browser', 94)).toEqual([]);
  });

  it('the iPhone: MKV goes to another app', () => {
    expect(differences(YES, 'ios-safari', 17)).toEqual([
      'mkv: yes, no',
      'ts: yes, no',
      'avi: yes, no',
      'dts: yes, no',
    ]);
  });

  it('nothing beside "not sure"', () => {
    expect(differences({ element: 'maybe', mse: true }, 'ios-safari', 17)).toEqual([]);
  });
});

describe('the raw answers, for the text report', () => {
  it('the type asked about, then each API’s answer, or that it is missing', () => {
    expect(lineOf('mkv', NO).raw).toBe(
      'video/x-matroska; codecs="avc1.640028,mp4a.40.2": canPlayType no, isTypeSupported no',
    );
    expect(
      lineOf('h264', {
        element: 'probably',
        decoding: { supported: true, smooth: true, powerEfficient: false },
      }).raw,
    ).toBe(
      'video/mp4; codecs="avc1.640028": canPlayType probably, isTypeSupported missing, decodingInfo yes, smooth yes, efficient no',
    );
    expect(lineOf('h264', {}).raw).toBe(
      'video/mp4; codecs="avc1.640028": canPlayType missing, isTypeSupported missing, decodingInfo missing',
    );
  });
});
