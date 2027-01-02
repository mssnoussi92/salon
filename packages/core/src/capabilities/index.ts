// @salon/core/capabilities: the capability table, the user-agent table and the key-map profiles as
// DATA (PLT-03; 03 §3.2, §3.7; ADR-0005 §4, ADR-0006 §1, ADR-0009), with the pure first-match
// functions that pick from them. L7 (PLT) owns this folder; the shapes are the frozen contracts in
// core/ports. v1 held OD-08's starting values: each is an "OD-08 default; revisit after the owner's
// device test", changed as data with a `dataVersion` bump and the evidence (07 §8.2). v2 is OD-13
// (PLT-03b): the `android-browser` family and the TVs' 12 MB category limit.
// The Android app's two families (AND-01, ADR-0021): tables of their own, not in the web's download.
export {
  ANDROID_APP_CAPABILITY_TABLE,
  ANDROID_APP_KEY_MAP_TABLE,
  withDeviceFacts,
} from './android-app.ts';
export { CAPABILITY_TABLE } from './capability-table.ts';
// The container → MIME type `canPlayType` is asked about (US-43: the RouteSelector and the html5
// engine's error mapping read the same row).
export { mimeOf } from './container-types.ts';
// The formats Diagnostics asks the browser about, beside what the table believes (US-52b).
export {
  FORMAT_CHECKS,
  FORMAT_IDS,
  formatLines,
  type FormatAnswer,
  type FormatCheck,
  type FormatId,
  type FormatLine,
  type FormatVerdict,
} from './format-checks.ts';
export { KEY_MAP_TABLE } from './key-maps.ts';
// The same lines in the Android app, from what it says of the device (AND-06).
export { nativeFormatLines, type NativeReportFacts } from './native-formats.ts';
export {
  actionForKey,
  capabilityProfileFor,
  keyMapFor,
  matchesDevice,
  ruleMatches,
  selectProfile,
  selectRule,
  type DeviceKey,
  type KeyFacts,
  type MediaFacts,
  type ProfileMatch,
} from './select.ts';
// What this device's rules can't play, for a title's other copies (CORE-20).
export { ruledOut } from './ruled-out.ts';
// Where a film with no picture size at its first frame is one it can't draw (CORE-20): by profile ID.
export { tellsPictureSize } from './picture-size.ts';
// Where subtitle tracks may not show (US-44a; US-44 AC9): data keyed by profile ID.
export { subtitleGapsFor } from './subtitle-gaps.ts';
// Where the player offers a subtitle file (PLY-07a): data keyed by profile ID.
export { subtitleFilesFor } from './subtitle-files.ts';
export {
  USER_AGENT_TABLE,
  detectDevice,
  type DetectedDevice,
  type UserAgentInput,
  type UserAgentResult,
  type UserAgentRule,
  type UserAgentTable,
} from './user-agents.ts';
