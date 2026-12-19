// "Copy stream link" (US-45a; PRD US-45 AC3–AC5, SEC-04; 05 §4.8, §4.14.2, §4.16): not a route of
// its own. The film page and the player open it where the device offers `copy-link`
// (`PlaybackController.externalOptions`, the desktop). The composition root makes one warning for
// the app (`createLinkWarning`) and hands it to both, so "Don't show this again" holds everywhere.
export { createLinkWarning, type LinkWarning } from './link-warning.ts';
