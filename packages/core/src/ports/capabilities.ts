// The capability table's shape (03 §3.7; ADR-0005 §4, ADR-0004 §7, ADR-0008 §5; E3: capabilities
// are data, not `if`s). Contract file (CORE-01). The table itself is data in core/capabilities,
// owned by PLT (PLT-03); a device result changes that data only. Every value marked "OD-08 default"
// is the starting value OD-08 froze without the G0a device sessions (decisions-log OD-08); it is
// revisited, as data, after the owner's device test.
import type { DeviceFamily } from './device.ts';
import type { ExternalKind } from './external.ts';
import type { EngineId } from './player.ts';

/** Bytes in a megabyte, as ADR-0004 §7 counts them (4 MB ≈ 12,000 films at ~340 bytes each). */
export const MB = 1_000_000;

/**
 * Every LG browser rule stays `expected` or `unknown`, never `verified`, until a device has shown it
 * (ADR-0005 §4; G0-1 did not run, so the owner's device test decides, OD-08).
 */
export type RouteConfidence = 'verified' | 'expected' | 'unknown';

/**
 * Playability badges (MOV-04, US-28), never blocking. OD-08 default; revisit after the owner's
 * device test (G0-8: `get_vod_info` fills the codecs on some panels only). All four stay. The
 * container is the baseline; a badge from a codec rule (`no-sound-likely` for AC-3,
 * `format-unsupported` for DTS) applies only where the codecs are filled ({@link CapabilityRule}).
 */
export const BADGE_CODES = [
  'plays-in-external',
  'no-sound-likely',
  'format-unsupported',
  'may-not-play',
] as const;
export type BadgeCode = (typeof BADGE_CODES)[number];

/**
 * One way to play (ADR-0005 §3). The relay is not an engine: it turns the source into a
 * same-origin HLS URL that an engine then plays (Later). A union of the 03 §3.7 shape, so a
 * direct route always names its engine and an external one its kind.
 */
export type PlaybackRoute =
  | {
      readonly via: 'direct';
      readonly engine: EngineId;
      readonly confidence: RouteConfidence;
      readonly badge?: BadgeCode;
    }
  | {
      readonly via: 'relay';
      readonly engine?: EngineId;
      readonly confidence: RouteConfidence;
      readonly badge?: BadgeCode;
    }
  | {
      readonly via: 'external';
      readonly external: ExternalKind;
      readonly confidence: RouteConfidence;
      readonly badge?: BadgeCode;
    };

export interface CapabilityRule {
  /**
   * Every field given must match. `video` and `audio` match only a codec the item's detail filled
   * (`Codecs`, from `get_vod_info`): an item without codecs never matches a rule that names them,
   * so the container decides for it (OD-08, G0-8).
   */
  readonly when: {
    readonly mode?: 'live' | 'vod';
    readonly container?: readonly string[];
    readonly video?: readonly string[];
    readonly audio?: readonly string[];
    readonly minEngine?: number;
    readonly maxEngine?: number;
  };
  /** Ordered: try the first; on a format or CORS error, the next one once (US-43 AC3). `[]` = no route, show the badge. */
  readonly routes: readonly PlaybackRoute[];
  readonly badge?: BadgeCode;
}

/** ADR-0008 §5: one tested data runtime per device profile, no automatic fallback at start-up. */
export const DATA_RUNTIMES = ['worker', 'main'] as const;
/** Per profile: `main` only for a profile whose worker + IndexedDB check fails (GA-1). */
export type DataRuntime = (typeof DATA_RUNTIMES)[number];

/**
 * OD-08 default; revisit after the owner's device test (GA-1). Every profile on the worker
 * (ADR-0008 §5).
 */
export const START_DATA_RUNTIME: DataRuntime = 'worker';

/**
 * OD-08 default; revisit after the owner's device test (GA-9: the heap while parsing). Starting
 * values from ADR-0004 §7: TV profiles 4 MB, iPhone 12 MB, desktop 32 MB. The largest category
 * `GZ-03` saw is 3,115,312 B, so none was over 4 MB (docs/09 m-11); the TV heap is UNVERIFIED.
 */
export const START_MAX_CATEGORY_BYTES = { tv: 4 * MB, iphone: 12 * MB, desktop: 32 * MB } as const;

export interface CapabilityLimits {
  /**
   * The byte guard (ADR-0004 §7): a device's `listItems` request carries this as `maxBytes`, and a
   * category above it raises CATEGORY_TOO_LARGE. OD-08 default: {@link START_MAX_CATEGORY_BYTES}.
   */
  readonly maxCategoryBytes: number;
  /**
   * The catalogue-cache budget per `sourceKey`; absent = 50 MB (US-55 AC5). OD-08 default: absent
   * on every profile; revisit after the owner's device test (GA-5: lowered for a profile whose
   * IndexedDB quota is under 60 MB).
   */
  readonly cacheBudgetBytes?: number;
}

export interface CapabilityProfile {
  /** 'lg-webos-browser', 'android-launcher', 'ios-standalone', 'desktop-chromium', ... */
  readonly id: string;
  readonly match: {
    readonly family: DeviceFamily;
    readonly minEngine?: number;
    readonly maxEngine?: number;
  };
  readonly limits: CapabilityLimits;
  /** OD-08 default: {@link START_DATA_RUNTIME} on every profile. */
  readonly dataRuntime: DataRuntime;
  /**
   * Start playback muted and show "Press OK for sound", for a profile where sound needs a fresh
   * key press after a zap or autoplay (absent = false). The ports act on it: `load({ muted })`,
   * `PlayerEngine.setMuted`, `playing.muted` and `PlaybackController.unmute()`, and an engine
   * error `blocked` starts muted on any profile; so setting it is data. OD-08 default: absent on
   * every profile; revisit after the owner's device test (GA-12, G0-16 → US-20b).
   */
  readonly startsMuted?: boolean;
  /** First matching rule wins. */
  readonly rules: readonly CapabilityRule[];
}

export interface CapabilityTable {
  /** Shown in Diagnostics; bumped with evidence on every change (07 §8.2). */
  readonly dataVersion: number;
  readonly profiles: readonly CapabilityProfile[];
}

/**
 * A learned format failure (`salon-library/capabilityMemo`, US-28 AC3), keyed by
 * [profileId, container, video, audio, engine], so each engine can fail on its own. Missing codecs
 * are `''`: IndexedDB keys can't hold `undefined`. Holds no URL. The selector loads the memos at
 * start (`routes()` is synchronous) and ignores those from an older `dataVersion`, so a data fix
 * to the table is not hidden by an old failure (ADR-0005).
 */
export interface CapabilityMemo {
  readonly profileId: string;
  /** `CapabilityTable.dataVersion` when the failure was learned. */
  readonly dataVersion: number;
  readonly container: string;
  readonly video: string;
  readonly audio: string;
  readonly engine: EngineId;
  readonly failedAt: number;
}
