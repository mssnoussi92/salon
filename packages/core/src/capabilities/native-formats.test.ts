import { describe, expect, it } from 'vitest';
import type { NativeFacts } from '../ports/native.ts';
import { FORMAT_IDS, type FormatId } from './format-checks.ts';
import { nativeFormatLines } from './native-formats.ts';

const TV: NativeFacts = {
  app: { versionName: '1.0.0', versionCode: 515_000 },
  sdkInt: 30,
  ui: 'tv',
  memory: { totalMb: 1536, lowRam: true },
  features: [],
  decoders: {
    video: [
      { codec: 'h264', maxHeight: 2160 },
      { codec: 'hevc', maxHeight: 1088 },
    ],
    audio: ['aac', 'ac3'],
  },
  outputs: { audio: ['eac3'] },
};
const SILENT: NativeFacts = { ...TV, decoders: { video: [], audio: [] }, outputs: { audio: [] } };

const linesOf = (facts: NativeFacts) =>
  Object.fromEntries(nativeFormatLines(facts).map(({ id, says }) => [id, says])) as Partial<
    Record<FormatId, string>
  >;
const rawOf = (facts: NativeFacts, id: FormatId) =>
  nativeFormatLines(facts).find((line) => line.id === id)?.raw;

describe('the formats in the Android app (AND-06)', () => {
  it('goes by the device’s own decoders, their height, and what it is plugged into', () => {
    expect(linesOf(TV)).toEqual({
      live: 'yes',
      'live-hevc': 'yes',
      h264: 'yes',
      'h264-4k': 'yes',
      hevc: 'yes',
      'hevc-4k': 'no',
      'hevc-4k-10bit': 'unknown',
      mkv: 'yes',
      ts: 'yes',
      avi: 'unknown',
      ac3: 'yes',
      eac3: 'yes',
      dts: 'no',
    });
    expect(rawOf(TV, 'hevc-4k')).toBe('hevc: hardware 1088');
    expect(rawOf(TV, 'eac3')).toBe('eac3: decoded no, undecoded yes');
  });

  it('a picture without a decoder in hardware: no on a TV, not known on a phone', () => {
    expect(linesOf(SILENT)).toMatchObject({ h264: 'unknown', hevc: 'no', 'live-hevc': 'no' });
    expect(linesOf({ ...SILENT, ui: 'touch' })).toMatchObject({ hevc: 'unknown', ac3: 'no' });
  });

  it('a decoder that doesn’t say how tall: HD yes, 4K not known', () => {
    const facts = { ...TV, decoders: { ...TV.decoders, video: [{ codec: 'hevc' }] } };
    expect(linesOf(facts)).toMatchObject({ hevc: 'yes', 'hevc-4k': 'unknown' });
  });

  it('has every format but hls.js’s, and nothing of a browser', () => {
    const lines = nativeFormatLines(TV);
    expect(lines.map(({ id }) => id)).toEqual(FORMAT_IDS.filter((id) => id !== 'live-hlsjs'));
    expect(lines.map(({ raw }) => raw).join()).not.toMatch(/canPlayType|isTypeSupported|decoding/);
  });
});
