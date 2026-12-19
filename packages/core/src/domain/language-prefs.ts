// Content-language selection, language chips and track preferences (OD-01; ADR-0019 §2, §5, §6;
// ADR-0005 §7; 03 §3.4.4, §3.4.5).
// Contract file (CORE-01): changed only through a contract PR. The classifier and the visibility
// function themselves are L3's (`core/domain/language/`, CORE-18a); this file holds only the shapes
// they share with storage, the player and the UI.

/**
 * The four switches of "What does your family watch?" (ADR-0019 §3, §4), stored as
 * `sourcePrefs.contentLanguages` per `libraryKey`. Français → `fr`; العربية → `ar` and `dub-ar`;
 * English → `en`; Subtitled → `sub`.
 */
export interface ContentLanguageSelection {
  readonly fr: boolean;
  readonly ar: boolean;
  readonly en: boolean;
  readonly sub: boolean;
}

/** The chips `languageChips(tags)` returns, always in this order; `other` gives none (ADR-0019 §5). */
export const LANGUAGE_CHIPS = ['FR', 'AR', 'EN', 'SUB', 'DUB_AR'] as const;
export type LanguageChip = (typeof LANGUAGE_CHIPS)[number];

/** The languages track preferences can name (03 §3.4.5). */
export const TRACK_LANGS = ['fr', 'ar', 'en'] as const;
export type TrackLang = (typeof TRACK_LANGS)[number];

/**
 * Device setting `playback.trackPrefs` (ADR-0019 §6), applied by the PlaybackController after load,
 * on every `tracks` event, per engine. A per-item choice made earlier wins (US-44 AC1).
 */
export interface TrackPreferences {
  /** Audio order. Default FR → AR → EN. */
  readonly audio: readonly TrackLang[];
  /** Subtitle order, used when the audio is in another language. Default AR → FR → EN. */
  readonly subtitles: readonly TrackLang[];
  /** Turn subtitles on by themselves for other-language audio. Default true. */
  readonly autoSubtitles: boolean;
}

/** The household's defaults (OD-01, ADR-0019 §6). Decided, not a placeholder. */
export const DEFAULT_TRACK_PREFERENCES: TrackPreferences = {
  audio: ['fr', 'ar', 'en'],
  subtitles: ['ar', 'fr', 'en'],
  autoSubtitles: true,
};
