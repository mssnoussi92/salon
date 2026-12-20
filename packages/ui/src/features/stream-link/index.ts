// "Copy stream link" (US-45a; PRD US-45 AC3–AC5, SEC-04; 05 §4.8, §4.14.2, §4.16) and "Open in
// another app" (US-45d): not routes of their own. The film page and the player open them where
// the device offers `copy-link` (the desktop) or `android-intent` (an Android phone or tablet),
// through `PlaybackController.externalOptions`. The composition root makes one warning for the
// app (`createLinkWarning`) and hands it to both, so "Don't show this again" holds everywhere.
export { createLinkWarning, type LinkWarning } from './link-warning.ts';
