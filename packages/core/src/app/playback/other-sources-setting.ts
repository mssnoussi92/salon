// "When a stream fails", the other-sources policy's device setting (ADR-0020 §3.1), on its own:
// Settings and the root read and write it from the first download (US-66), while the policy
// (./other-sources.ts) is made later, in a lazy chunk (US-65). A module apart, so that reading the
// setting's names doesn't bring the policy into the first download (04 B6: a chunk takes whole
// modules). ./other-sources.ts re-exports them; nothing here changes their values.

/**
 * "When a stream fails" (ADR-0020 §3.1; Settings → Playback, shown with two or more saved
 * accounts): `auto` "Switch automatically", `ask` "Ask me", `off` "Do nothing".
 */
export const OTHER_SOURCES_MODES = ['auto', 'ask', 'off'] as const;
export type OtherSourcesMode = (typeof OTHER_SOURCES_MODES)[number];

/** The device `Setting` record (03 §5.2), next to `playback.trackPrefs`. */
export const OTHER_SOURCES_SETTING = 'playback.otherSources';

/**
 * "Switch automatically" since OD-22 (J9; `CHORE-PLAYER-16`; ADR-0020 §3.1): Salon tries the next
 * account by itself and says so, for films, episodes and channels. A device with a stored choice
 * keeps it. What it costs: the other account may be in use on another screen, which nothing can see
 * before the companion's heartbeats.
 */
export const DEFAULT_OTHER_SOURCES_MODE: OtherSourcesMode = 'auto';
