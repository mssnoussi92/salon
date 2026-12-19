// Provider text inside an interface sentence (UI-03; PRD US-61 AC4, I18N-05; 05 §7.6): "Replace
// details for “‹nickname›”" with an Arabic or mixed nickname. Messages are plain strings, so the
// name is isolated with Unicode's first-strong isolate, which HTML defines `<bdi>` as: the name
// takes its direction from its own first strong letter and doesn't reorder the sentence around it.

/** FIRST STRONG ISOLATE: opens an isolate whose direction is that of its first strong letter. */
export const FSI = '\u2068';
/** POP DIRECTIONAL ISOLATE: closes it. */
export const PDI = '\u2069';

/** Isolate controls (LRI, RLI, FSI, PDI) inside provider text would close our isolate early. */
const ISOLATE_CONTROLS = /[\u2066-\u2069]/g;

/**
 * `text` as an isolate, for a message parameter that comes from the provider or the user:
 * `(name: string) => `Replace details for “${isolate(name)}”``. The pseudo-locale leaves it as is.
 */
export function isolate(text: string): string {
  return FSI + text.replace(ISOLATE_CONTROLS, '') + PDI;
}
