// The formats that Diagnostics asks the browser about (US-52b; DIAG-05; 03 §3.7), and what the
// capability table believes about the same ones. DATA and pure functions: platform-web asks the
// browser (`askFormats`), Diagnostics shows the lines. Apart from the table, which the first download
// has: only the report's chunk needs it.
//
// The list follows the table: every container and codec that a rule names has a line here (tested),
// with the pictures the table can't tell apart, because only the hardware knows (4K, HEVC). It
// changes nothing: the table alone chooses how a title plays, and a device's answers change it as
// data, with their evidence (07 §8.2).
import type { CapabilityProfile } from '../ports/capabilities.ts';
import type { EngineId } from '../ports/player.ts';
import { mimeOf } from './container-types.ts';
import { ruledOut } from './ruled-out.ts';
import { selectRule, type MediaFacts } from './select.ts';

export const FORMAT_IDS = [
  'live',
  'live-hlsjs',
  'live-hevc',
  'h264',
  'h264-4k',
  'hevc',
  'hevc-4k',
  'hevc-4k-10bit',
  'mkv',
  'ts',
  'avi',
  'ac3',
  'eac3',
  'dts',
] as const;
export type FormatId = (typeof FORMAT_IDS)[number];

/** A picture as `mediaCapabilities.decodingInfo` asks for it. */
interface PictureSize {
  readonly width: number;
  readonly height: number;
  readonly bitrate: number;
  readonly framerate: number;
}

export interface FormatCheck {
  readonly id: FormatId;
  /** Who would play it: the browser's `<video>`, or hls.js through Media Source Extensions. */
  readonly by: Extract<EngineId, 'html5' | 'hlsjs'>;
  /** MIME types for one question, from the most precise; the strongest answer counts. */
  readonly types: readonly string[];
  /** With a size, the media capabilities are asked too: `types[0]` names one picture codec. */
  readonly size?: PictureSize;
  /** The same thing as the table is asked about it. */
  readonly media: MediaFacts;
}

const HD: PictureSize = { width: 1920, height: 1080, bitrate: 8_000_000, framerate: 25 };
const UHD: PictureSize = { width: 3840, height: 2160, bitrate: 20_000_000, framerate: 25 };

/** H.264 High 4.0 and AAC: what most channels and films are. */
const H264_AAC = 'codecs="avc1.640028,mp4a.40.2"';

const mp4 = (codec: string): string => `video/mp4; codecs="${codec}"`;

const live = (video?: string): MediaFacts => ({
  mode: 'live',
  container: 'm3u8',
  ...(video === undefined ? {} : { codecs: { video } }),
});
const picture = (video: string): MediaFacts => ({
  mode: 'vod',
  container: 'mp4',
  codecs: { video },
});
/** In an MP4, so that only the sound is asked about. */
const sound = (audio: string): MediaFacts => ({ mode: 'vod', container: 'mp4', codecs: { audio } });

/** A file: with H.264 and AAC in it, then its bare type, as the RouteSelector asks (`mimeOf`). */
function file(id: FormatId, container: string): FormatCheck {
  const type = mimeOf(container) ?? '';
  return {
    id,
    by: 'html5',
    types: [`${type}; ${H264_AAC}`, type],
    media: { mode: 'vod', container },
  };
}

/** In the order Diagnostics lists them: live, pictures, files, sound. */
export const FORMAT_CHECKS: readonly FormatCheck[] = [
  { ...file('live', 'm3u8'), media: live() },
  { id: 'live-hlsjs', by: 'hlsjs', types: [`video/mp4; ${H264_AAC}`], media: live() },
  { id: 'live-hevc', by: 'hlsjs', types: [mp4('hvc1.1.6.L120.90')], media: live('hevc') },
  { id: 'h264', by: 'html5', types: [mp4('avc1.640028')], size: HD, media: picture('h264') },
  { id: 'h264-4k', by: 'html5', types: [mp4('avc1.640033')], size: UHD, media: picture('h264') },
  { id: 'hevc', by: 'html5', types: [mp4('hvc1.1.6.L120.90')], size: HD, media: picture('hevc') },
  {
    id: 'hevc-4k',
    by: 'html5',
    types: [mp4('hvc1.1.6.L153.B0')],
    size: UHD,
    media: picture('hevc'),
  },
  {
    // Main 10: what films in HDR are.
    id: 'hevc-4k-10bit',
    by: 'html5',
    types: [mp4('hvc1.2.4.L153.B0')],
    size: UHD,
    media: picture('hevc'),
  },
  file('mkv', 'mkv'),
  file('ts', 'ts'),
  file('avi', 'avi'),
  { id: 'ac3', by: 'html5', types: ['audio/mp4; codecs="ac-3"'], media: sound('ac3') },
  { id: 'eac3', by: 'html5', types: ['audio/mp4; codecs="ec-3"'], media: sound('eac3') },
  { id: 'dts', by: 'html5', types: ['audio/mp4; codecs="dtsc"'], media: sound('dts') },
];

/** What the browser answered to one check. A field that is absent wasn't answered: no such API. */
export interface FormatAnswer {
  /** `<video>.canPlayType`: '' is no, `maybe` is how it says that it doesn't know. */
  readonly element?: '' | 'maybe' | 'probably';
  /** `MediaSource.isTypeSupported`. */
  readonly mse?: boolean;
  /** `mediaCapabilities.decodingInfo`, for a check with a size. */
  readonly decoding?: {
    readonly supported: boolean;
    readonly smooth: boolean;
    readonly powerEfficient: boolean;
  };
}

/** `unsure`: it answers `maybe`, or its two answers disagree. `unknown`: it has no such API. */
export type FormatVerdict = 'yes' | 'no' | 'unsure' | 'unknown';

/** One line of the report. */
export interface FormatLine {
  readonly id: FormatId;
  readonly says: FormatVerdict;
  /** It plays it, and says that the picture may not be smooth. */
  readonly stutters?: true;
  /** What the capability table believes, only when the browser says the opposite. */
  readonly expects?: 'yes' | 'no';
  /** The question and each answer, for the text report. No URL: MIME types and words. */
  readonly raw: string;
}

const yesNo = (value: boolean): 'yes' | 'no' => (value ? 'yes' : 'no');

function verdictOf(check: FormatCheck, answer: FormatAnswer): FormatVerdict {
  const { element, mse, decoding } = answer;
  if (check.by === 'hlsjs') return mse === undefined ? 'unknown' : yesNo(mse);
  if (element === undefined) return decoding === undefined ? 'unknown' : yesNo(decoding.supported);
  if (decoding !== undefined) {
    return decoding.supported === (element !== '') ? yesNo(decoding.supported) : 'unsure';
  }
  if (element === '') return 'no';
  return element === 'probably' ? 'yes' : 'unsure';
}

/**
 * What the profile's rules believe about the same thing; undefined when they don't say: a route
 * marked `unknown`, or a live stream that this profile gives to the other engine.
 */
function tableSays(
  profile: CapabilityProfile,
  check: FormatCheck,
  engineMajor: number,
): 'yes' | 'no' | undefined {
  const { media } = check;
  const rule = selectRule(profile, media, engineMajor);
  if (media.mode === 'live') {
    const route = rule?.routes.find((r) => r.via === 'direct' && r.engine === check.by);
    return route === undefined || route.confidence === 'unknown' ? undefined : 'yes';
  }
  if (rule?.badge === 'no-sound-likely' || ruledOut(profile, media, engineMajor)) return 'no';
  return rule?.routes[0]?.confidence === 'unknown' ? undefined : 'yes';
}

function rawOf(check: FormatCheck, answer: FormatAnswer): string {
  const { element, mse, decoding } = answer;
  const parts = [
    `canPlayType ${element === undefined ? 'missing' : element === '' ? 'no' : element}`,
    `isTypeSupported ${mse === undefined ? 'missing' : yesNo(mse)}`,
  ];
  if (check.size !== undefined) {
    parts.push(
      decoding === undefined
        ? 'decodingInfo missing'
        : `decodingInfo ${yesNo(decoding.supported)}, smooth ${yesNo(decoding.smooth)}, efficient ${yesNo(decoding.powerEfficient)}`,
    );
  }
  return `${check.types[0] ?? ''}: ${parts.join(', ')}`;
}

/** The report's lines: what the browser answered (in FORMAT_CHECKS' order) beside the table. */
export function formatLines(
  answers: readonly FormatAnswer[],
  profile: CapabilityProfile,
  engineMajor: number,
): readonly FormatLine[] {
  return FORMAT_CHECKS.map((check, index) => {
    const answer = answers[index] ?? {};
    const says = verdictOf(check, answer);
    const table = tableSays(profile, check, engineMajor);
    const differs = (says === 'yes' || says === 'no') && table !== undefined && table !== says;
    return {
      id: check.id,
      says,
      ...(says === 'yes' && answer.decoding?.smooth === false ? { stutters: true as const } : {}),
      ...(differs ? { expects: table } : {}),
      raw: rawOf(check, answer),
    };
  });
}
