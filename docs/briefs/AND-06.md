# AND-06: the device's facts in Diagnostics

| | |
|---|---|
| Release / milestone | Later → step 2 of ADR-0021's delivery; after `AND-04` |
| Priority, size | S; S, one pull request |
| Lane, author | L7 Playback and platform; PLT. Cross-lane, announced: L6's `ui/features/diagnostics`, L3's `core/capabilities` (a new file beside the table), L5's `apps/web/src/app.ts` (one option) |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | PLT for the orchestrator, 2027-01-02 |
| Status | In review |

## 1. Goal
In the Android app, Diagnostics (S18) asks the WebView what it plays, as it does in a browser. The WebView plays nothing there: Media3 does, with the device's own decoders. So today the page is wrong in the app, and it is the page that the owner sends as one picture when a film doesn't play. It must say what the app said of the device in `hello.ok`: Android, memory, decoders, sound.

## 2. Acceptance criteria
From US-52 (PRD §5, E10), which the app keeps:
- **AC3:** "The log contains **no credentials and no full stream URLs**; items are recorded only by kind and id."
- **AC4:** "**Show report as text** displays the report for copying. Nothing is uploaded anywhere."
- **AC5**, the part that changes: "… the formats the browser reports it can play … What Salon's own table believes stands beside the browser's answer where the two differ."

For this item, each a test that passes or fails:

| # | In the app | Level |
|---|---|---|
| 1 | The formats come from `hello.ok`: a codec in `decoders` or `outputs` is "Yes", another one "No", a size over `maxHeight` "No" | unit |
| 2 | What the facts can't tell is "Not known", never a guess: 10-bit HEVC, a codec without `maxHeight` in 4K, a picture that only software draws on a phone, an AVI file (its picture is often of an old kind) | unit |
| 3 | Nothing asks `<video>`, Media Source Extensions or the media capabilities, and no line speaks of hls.js | unit |
| 4 | Four more facts: **Android app** (its version and number, the API level, the memory, "short of memory" when Android says so), **Pictures in hardware** (each codec, with its tallest picture), **Sound decoded here**, **Sound sent undecoded** ("none" when nothing takes it) | component |
| 5 | The text report has the same lines, with the app's exact names in brackets | unit |
| 6 | One picture still shows it all: the facts and the formats fit as `US-52b` has them, on the TV, a phone and the open Fold | browser-mode layout |
| 7 | The web build shows what it showed; its first download doesn't grow | existing tests, `build:check` |
| 8 | English and French | message test |

## 3. Contracts and types
- **Frozen:** `NativeFacts` (`core/ports/native.ts`): `app`, `sdkInt`, `ui`, `memory`, `features`, `decoders.video[] { codec, maxHeight? }` (hardware only), `decoders.audio[]`, `outputs.audio[]`. Nothing is added to the bridge: what it doesn't say, the page doesn't show.
- **Frozen:** `FormatLine` and `FORMAT_CHECKS` (`core/capabilities/format-checks.ts`).
- **New here:** `nativeFormatLines(facts): readonly FormatLine[]`, in `core/capabilities/native-formats.ts`, pure. `raw` holds the codec and what was said of it: `hevc: hardware 2160`, `eac3: decoded yes, undecoded no`. No `expects`: in the app Salon's table takes its codecs from these same facts, so the two can't differ.
- **New here:** `NativeReportFacts`, the fields `app`, `sdkInt`, `ui`, `memory`, `decoders` and `outputs` of `NativeFacts`; `DeviceReport.native?` (`ui/features/diagnostics/types.ts`), absent on the web; `AppParts.deviceReport?` (`apps/web/src/app.ts`), a value that the Android start gives and that replaces the browser's questions.
- **The facts are read once,** at the start. A soundbar plugged in later counts from the next start: the page says what the rules go by, which is the same reading.

## 4. Doc sections that apply
- ADR-0021 §4 and §5: who plays, and `hello.ok`. 05 §4.13: the page; this item adds the app's lines there. `docs/qa/and-00-results.md` §5: what the CHiQ said.

## 5. Files and lane
- **May write:** `core/capabilities/native-formats.ts` (and its test, and its line in `index.ts`), `ui/features/diagnostics/{types,facts,words,report,messages.en,messages.fr}.ts`, `device-report.tsx` and their tests, `apps/web/src/app.ts` (the one option), `apps/web/src/android/start.ts` and its test, 05 §4.13.
- **Must not touch:** `core/ports`, `core/capabilities/android-app.ts` (its rows), `ui/features/player`, the Kotlin side.
- **Shared with `AND-05b`, which runs at the same time:** `apps/web/src/app.ts` and `apps/web/src/android/start.ts` or `platform.ts` (a few lines each), `core/capabilities/index.ts`, and 05 (another section). `AND-05b` has `android-app.ts` and the player's folders for itself.

## 6. Dependencies
`AND-04` (#267, #274): Done. The fake app's facts are in `packages/test-fixtures/salon-native` (`FAKE_FACTS`).

## 7. Test plan
- **Unit:** the lines for the fake TV, the fake phone, and a device that says nothing; the report's text.
- **Component:** the page with and without `native`; the key test is unchanged.
- **Browser mode:** the layout test of `US-52b` with the app's lines, in both languages (French is the longer one).
- **Composition:** `start.test.ts` opens Diagnostics with the fake app and finds the device's words.
- **Device checks:** the owner's picture of the page on the Fold and on the CHiQ. They also settle what no test can: whether the phone names its decoders as we expect (UNVERIFIED).

## 8. Budgets
The web's first download: no growth (the new words sit in Diagnostics' own chunk, the new code behind `SALON_ANDROID`). The APK: a few KB. No request.

## 9. Privacy and safety notes
Nothing here is secret, and nothing leaves the device by itself. No serial number, address, account or file name is shown: the facts don't have them, and this item doesn't ask for them. One line that was there before, the page's own name (its user agent), says the device's **model**, as on the web; US-52 AC5 asks for it. The page's masking (`scrub.ts`) stays on top.

## 10. Out of scope
New facts from Android (HDR, 10-bit, the screen's rates: `AND-10`), a button that sends the report, a test that plays something, a word when the library's copies are blocked (`AND-03b`'s follow-up), the capability rows.

## 11. Open points
- Whether "Not known" for a picture that software draws on a phone is clear enough for a person. The owner's picture will say.
