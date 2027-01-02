// What Diagnostics says of the formats in the Android app (AND-06; ADR-0021 §4, §5). There the page
// plays nothing, so it isn't asked: Media3 plays, with the device's own decoders, and the app has said
// which in `hello.ok`. The same lines as the browser's report (format-checks.ts), from those facts alone.
// What they don't tell is `unknown`, never a guess. The film itself has the last word at each load.
import type { NativeFacts } from '../ports/native.ts';
import {
  FORMAT_CHECKS,
  type FormatCheck,
  type FormatLine,
  type FormatVerdict,
} from './format-checks.ts';

/** The part of `hello.ok` that Diagnostics shows: nothing in it names a person or this one device. */
export type NativeReportFacts = Pick<
  NativeFacts,
  'app' | 'sdkInt' | 'ui' | 'memory' | 'decoders' | 'outputs'
>;

interface Said {
  readonly says: FormatVerdict;
  /** For the text report, in the app's own names. */
  readonly raw: string;
}

/** A picture: a decoder in hardware, and as tall as the check asks. */
function pictureOf(check: FormatCheck, codec: string, facts: NativeReportFacts): Said {
  const decoder = facts.decoders.video.find((video) => video.codec === codec);
  if (decoder === undefined) {
    // Android's own software may draw it, on a phone. A TV is too slow for that (android-app.ts); every
    // device draws H.264, so one that doesn't name it has said too little.
    const says = facts.ui === 'tv' && codec !== 'h264' ? 'no' : 'unknown';
    return { says, raw: `${codec}: hardware no` };
  }
  const { maxHeight } = decoder;
  const raw = `${codec}: hardware ${maxHeight === undefined ? 'yes' : String(maxHeight)}`;
  // Android's list of decoders says nothing of 10 bits to the app.
  if (check.id === 'hevc-4k-10bit') return { says: 'unknown', raw };
  const wanted = check.size?.height ?? 0;
  if (maxHeight === undefined) return { says: wanted > 1080 ? 'unknown' : 'yes', raw };
  return { says: maxHeight >= wanted ? 'yes' : 'no', raw };
}

/** A sound: decoded here, or taken as it is by what the device is plugged into. */
function soundOf(codec: string, { decoders, outputs }: NativeReportFacts): Said {
  const here = decoders.audio.includes(codec);
  const there = outputs.audio.includes(codec);
  const word = (is: boolean): string => (is ? 'yes' : 'no');
  return {
    says: here || there ? 'yes' : 'no',
    raw: `${codec}: decoded ${word(here)}, undecoded ${word(there)}`,
  };
}

/** Media3 reads these files. What is in an AVI is often a picture of an old kind. */
const fileOf = (container: string): Said => ({
  says: container === 'avi' ? 'unknown' : 'yes',
  raw: `${container}: read by Media3`,
});

function answerOf(check: FormatCheck, facts: NativeReportFacts): Said {
  const { mode, container, codecs } = check.media;
  if (codecs?.audio !== undefined) return soundOf(codecs.audio, facts);
  if (codecs?.video !== undefined) return pictureOf(check, codecs.video, facts);
  // Most channels are H.264 with AAC, in HLS.
  if (mode === 'live') return pictureOf(check, 'h264', facts);
  return fileOf(container ?? '');
}

/** One line for each format, in FORMAT_CHECKS' order; none for hls.js, which the app doesn't have. */
export function nativeFormatLines(facts: NativeReportFacts): readonly FormatLine[] {
  return FORMAT_CHECKS.filter(({ id }) => id !== 'live-hlsjs').map((check) => ({
    id: check.id,
    ...answerOf(check, facts),
  }));
}
