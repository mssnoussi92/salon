// The playability badge and "Try here anyway" (US-28, MOV-04; 05 §2.3, §4.8, §4.9; the answer is
// US-43's, core/app/playback DESIGN.md §17.2): what the selector's answer means on a page,
// framework-free so its rules are tested without a view. The film page and the series page's
// episode rows read it.
// - The badge says it in words with an icon, never colour alone (A11Y-05): "MKV · May not play on
//   this device", "Likely no sound: AC-3" (AC2), "AVI · Doesn't play on this device", "MKV · Plays
//   in VLC" (AC1). No badge when it plays or nothing is known (AC3).
// - "Plays in VLC" and "Plays in another app" only where the device offers that app
//   (`PlaybackController.externalOptions`: Copy stream link on the desktop since US-45a, VLC and
//   the CHiQ's bridge with US-45c, US-45b); elsewhere the badge says what the table means: it
//   doesn't play on this device.
// - `lead`: the route puts that offered app first, so its action leads the film's row (US-45a).
// - A failure the player met here (a learned failure, US-28 AC3) says so: "MKV · Didn't play on this
//   device". The selector bumps `changes` when one is learned or forgotten: a badge drawn earlier
//   is drawn again.
// - `tryHere`: the route says it won't play here, so the first action reads "Try here anyway"; it
//   still plays in the app (AC4: badges never block anything).
import type { Playability, PlayabilityFacts } from '@salon/core/app';
import { itemKeyOf, type ItemSummary } from '@salon/core/domain';
import { writable, type ExternalKind, type ReadableStore } from '@salon/core/ports';
import type { PlayabilityBadgeProps } from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';
import type { AppServices } from '../../shell/types.ts';
import type { DetailAccount } from './types.ts';

/** What the badge says (its words are the catalogue's `movie.badge.*`). */
type BadgePhrase = 'maybe' | 'sound' | 'unsupported' | 'failed' | 'vlc' | 'app';

/** A badge before words: the phrase, the format it is about, its icon (05 §2.3: a shape and a word). */
export interface BadgeFacts {
  readonly phrase: BadgePhrase;
  /** "MKV", "AC-3": the container, or the codec a codec rule matched; absent when none is known. */
  readonly label?: string;
  readonly icon: 'warning' | 'alert' | 'external-app';
  /** The badge warns: its icon in the warning colour (05 §2.2). "Plays in VLC" doesn't. */
  readonly warn: boolean;
}

/** One item's playability on this page. */
export interface Playable {
  /** Null: it plays, or nothing is known (AC3). */
  readonly badge: BadgeFacts | null;
  /** The route says it won't play here: Play reads "Try here anyway" (05 §4.8). */
  readonly tryHere: boolean;
  /**
   * The other apps the route lists that this device offers, in the route's order: where US-45
   * draws "Open in VLC" (first when the route puts it first, 05 §4.8) and "Copy stream link".
   */
  readonly external: readonly ExternalKind[];
  /**
   * The other app the route puts before every in-app route, when this device offers it: its action
   * leads the row, before ☆ Favourite and "Try here anyway" (05 §4.8 "Container won't play here",
   * per device: Copy stream link on desktop, US-45a). Null otherwise.
   */
  readonly lead: ExternalKind | null;
}

/** The codecs' names as people know them; another codec is written in capitals. */
const CODEC_NAMES: Readonly<Record<string, string>> = {
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  hevc: 'HEVC',
  h265: 'HEVC',
  h264: 'H.264',
};

/** The format a badge names: the codec a codec rule matched (AC2), else the container. */
function labelOf(answer: Playability): string | undefined {
  if (answer.reason === 'codec' && answer.codec !== undefined) {
    return CODEC_NAMES[answer.codec] ?? answer.codec.toUpperCase();
  }
  return answer.container === '' ? undefined : answer.container.toUpperCase();
}

/**
 * The badge for an answer, `offered` being the other apps this device offers for it, in the
 * route's order. Null when the answer has no badge.
 */
export function badgeFacts(
  answer: Playability,
  offered: readonly ExternalKind[],
): BadgeFacts | null {
  if (answer.badge === null) return null;
  const label = labelOf(answer);
  const facts = (phrase: BadgePhrase, icon: BadgeFacts['icon'], warn: boolean): BadgeFacts => ({
    phrase,
    icon,
    warn,
    ...(label === undefined ? {} : { label }),
  });
  // A learned failure says so, whatever comes first now (DESIGN.md §17.2: a demotion).
  if (answer.reason === 'failed-before') return facts('failed', 'alert', true);
  switch (answer.badge) {
    case 'no-sound-likely':
      return facts('sound', 'warning', true);
    case 'may-not-play':
      return facts('maybe', 'warning', true);
    case 'format-unsupported':
      return facts('unsupported', 'alert', true);
    case 'plays-in-external': {
      const app = offered[0];
      if (app !== undefined) return facts(app === 'vlc-ios' ? 'vlc' : 'app', 'external-app', false);
      // No other app here yet (US-45): what put it first, in words. The element doubting the
      // container is a doubt; the table's rule says this device can't.
      return answer.reason === 'device'
        ? facts('maybe', 'warning', true)
        : facts('unsupported', 'alert', true);
    }
  }
}

/** An answer and the apps this device offers for its item, as a page shows them. */
export function playableOf(answer: Playability, offered: readonly ExternalKind[]): Playable {
  const external = answer.external.filter((kind) => offered.includes(kind));
  // The route's first app, when the route puts it first and the device offers it.
  const first = answer.external[0];
  const lead =
    answer.externalFirst && first !== undefined && offered.includes(first) ? first : null;
  return {
    badge: badgeFacts(answer, external),
    tryHere: answer.verdict === 'wont-play',
    external,
    lead,
  };
}

/** What a page reads: the playability of an item, and when the answers changed. */
export interface PlayabilityReader {
  /** Bumped when the learned failures load or change: what a badge shown earlier redraws on. */
  readonly changes: ReadableStore<number>;
  /** An item's playability; null when the app has no answer (no selector: nothing is known). */
  of(item: ItemSummary, facts?: PlayabilityFacts): Playable | null;
}

const NEVER = writable(0);

/**
 * The page's reader over `AppServices.playability` (US-43) and the player's other apps
 * (`externalOptions`: no URL needed, so a page can ask; none without an active account).
 */
export function playabilityReader(
  services: AppServices,
  active: ReadableStore<DetailAccount | null>,
): PlayabilityReader {
  const { playability, playback } = services;
  if (playability === undefined) return { changes: NEVER, of: () => null };
  return {
    changes: playability.changes,
    of(item, facts) {
      const answer = playability.playability(item, facts);
      const account = active.get();
      const offered =
        playback === undefined || account === null
          ? []
          : playback.externalOptions({
              accountId: account.id,
              item,
              itemKey: itemKeyOf(account.libraryKey, item.kind, item.id),
            });
      return playableOf(answer, offered);
    },
  };
}

const PHRASES = {
  maybe: 'movie.badge.maybe',
  unsupported: 'movie.badge.unsupported',
  failed: 'movie.badge.failed',
  vlc: 'movie.badge.vlc',
  app: 'movie.badge.app',
} as const satisfies Record<Exclude<BadgePhrase, 'sound'>, string>;

/**
 * The badge in this language, as the kit's PlayabilityBadge draws it ("MKV · May not play on this
 * device"); null when there is none. `brief` (a phone's episode row): the icon and the label show,
 * the words stay for screen readers.
 */
export function badgeProps(
  t: Translator['t'],
  playable: Playable | null,
  brief = false,
): PlayabilityBadgeProps | null {
  const facts = playable?.badge ?? null;
  if (facts === null) return null;
  const { label, icon, warn } = facts;
  if (facts.phrase === 'sound') {
    // "Likely no sound: AC-3" names its codec in its words; brief, the codec alone shows.
    if (label === undefined) return { text: t('movie.badge.sound'), icon, warn };
    const text = t('movie.badge.sound.codec', label);
    return brief ? { text, icon, warn, label, brief } : { text, icon, warn };
  }
  return {
    text: t(PHRASES[facts.phrase]),
    icon,
    warn,
    brief,
    ...(label === undefined ? {} : { label }),
  };
}
