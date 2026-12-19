# US-11b: Input normaliser and key-map data

| | |
|---|---|
| Release / milestone | v0.1 M2.1 Browse (07 §4.3 row 1) |
| Priority, size | M; M |
| Lane, author | L5 Shell, focus, design system + L7 data; FE-1 + PLT (data) |
| Reviewer | A different agent (PLT for the key-map use and the controller's order, or FE-2/FE-3, who consume it in US-42 and US-14a) |
| Design PR first? | no: it implements a frozen port (`InputSource`) on the design of ADR-0006 §1 and focus DESIGN.md §6 |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-10, from 07 §4.3 row 1 and the orchestrator's task; review: TL |
| Status | In review (PR #55) |

## 1. Goal
Replace WSK-01's minimal desktop key input with the real input source: the device's key map (PLT-03) turns keys into actions with their phase and hold time, the input mode follows the keys, the mouse and the finger and drives the focus ring, motion turns instant while an arrow is held, and every key received goes to the key log, so the owner's device test shows what each remote really sends (OD-08: no G0a ran).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 1:** "Input normaliser and `KeyMapProfile` data (desktop, default TV, the G0a profiles); key phases; key log" (NAV-01, NAV-05).
- **ADR-0006 §1:** "Raw events are turned into a closed set of semantic `InputAction`s through a `KeyMapProfile` per platform, stored as data. The profile maps keys (by `key`, with a `keyCode` fallback such as `kc:461`) and declares `backDelivery` … Each event carries `phase` (down, repeat, up) and `heldMs` for scrolling faster while a key is held (`NAV-06`). Received keys are logged for Diagnostics."
- **PRD US-11 AC4:** "Given a desktop browser, then the arrow keys, Enter, and Escape (or Backspace outside text fields) act as the D-pad, OK and Back. Every TV flow can then be tested on the laptop."
- **03 §3.4.10 root attributes** (DOC-SYNC-M1a, #46): "`data-input="keys|pointer|touch"` (`US-11b`) and `data-key-repeat`, present while an arrow is held and for 100 ms after (`US-11b`; UX §2.9)."
- **05 §2.8:** the ring on touch "Not shown"; desktop "Ring on keyboard focus only". **05 §2.9:** "while a key is held, scrolling and focus moves use `motion-instant` … The normal timing returns 100 ms after the key is released."
- **The task's checks:** the root keeps the order the PlaybackController requires (it sees every key before the focus engine, playback DESIGN.md §15); pointer and touch set `data-input`, so the ring hides on touch; tests in happy-dom and pure functions; no contract change; the history trap and Back pipeline (US-12) and media keys (US-14a) are not here.

## 3. Contracts and types
- **Frozen, consumed as is:** `InputSource`, `InputEvent`, `InputMode`, `InputAction`, `KeyMapProfile`, `Clock`, `UiMode`, `writable` (core/ports); `keyMapFor`, `actionForKey` (core/capabilities, PLT-03); `createRingBuffer` (core/app, CORE-03). **No contract change.**
- **New, FE-1's own (`@salon/focus`):** `createInputSource(options): InputSourceHandle` (`InputSource` plus `dispose()`); `InputSourceOptions` `{ document, window?, keys: KeyLookup, clock, mode, keyLog? }`; `KeyLookup = (key: { key; keyCode }) => InputAction | undefined` (the root passes `actionForKey(keyMap, key)`: focus imports ports only); `KeyLogEntry` `{ at, phase, key, code, keyCode, action?, consumed }`; `INITIAL_INPUT_MODE` (tv → keys, touch → touch, desktop → pointer); `INPUT_MODE_ATTRIBUTE`, `KEY_REPEAT_ATTRIBUTE`; `holdStage(heldMs, thresholds)`. Re-exported by `@salon/ui` for the root.
- **Key-map data:** PLT-03's v1 profiles are used as they are (desktop, the default TV `android-tv-browser`, the LG browser, the CHiQ launcher, the iPhone); `dataVersion` stays 1: no device evidence exists yet to change a value.

## 4. Doc sections that apply
ADR-0006 §1, §3; 03 §3.4.6 (input types), §3.4.10 (root order, root attributes), §3.6; 05 §2.8, §2.9, §5.3 rule 5, §5.6, §5.7, §6.1–§6.3; `packages/focus/DESIGN.md` §6, §13; `core/app/playback/DESIGN.md` §15.

## 5. Files and lane
- **Wrote (L5):** `packages/focus/src/input/**`, `packages/focus/src/index.ts` (one export line), `packages/focus/DESIGN.md` (§2, §6, §11, §13), `packages/ui/src/shell/index.ts` (re-exports), `packages/ui/src/styles/focus-ring.css` and its test (the ring hides for `data-input='touch'`), `apps/web/src/app.ts`, `apps/web/src/app.test.ts`, `apps/web/src/platform/platform.test.ts`; removed `apps/web/src/platform/key-input.ts` (WSK-01's stand-in). This brief.
- **L7 (PLT data):** read only; no change to `packages/core/src/capabilities`.
- **Not touched:** `core/ports` (frozen), `docs/07`.

## 6. Dependencies
US-11a (Done, #29), PLT-03 (Done, #26), WSK-01 (Done, #51), CORE-03 (the ring). Gate 0: none (OD-08); every TV key is UNVERIFIED.

## 7. Test plan
- **Unit (happy-dom, `focus-ui`), `packages/focus/src/input/source.test.ts`:** mapping and the code fallback (`''`/`'Unidentified'` + 461, one press across names); phases and `heldMs`; a repeat before the page listened; a lost key-up; an orphan up; `holdStage`; blur ends held keys; consumption order, defaults, a press consumed on its down, unsubscribe during dispatch; text fields (typing keys, IME, textarea, checkbox), shortcuts; a press belongs where its down came (a typed key's repeat and key-up after Enter or Tab moved focus out, a modifier, dead key, IME key or shortcut in a field, an orphan key-up in a field, a typed key held across a blur, a Back whose action focused a field ending there); `data-key-repeat` (first repeat, 100 ms tail, a repeat in the tail, the 1 s stale end, arrows only, blur); `data-input` and the store (keys, real and still mouse moves, press, touch, pen, wheel, modifiers, typing); the key log (down, first repeat, up, unmapped, shortcut, orphan, consumed flag, nothing typed, no synthetic up); `dispose()`.
- **Component (happy-dom):** `platform.test.ts` runs PLT-03's profiles through the input source (desktop, LG, CHiQ launcher, default TV, iPhone); `app.test.ts`: the controller still sees a key the engine consumes; `data-input` from the UI mode; the key log through the root. `styles.test.ts`: the hidden-ring selectors.
- **E2E:** none (the `@tv` Back and focus specs come with US-12 and the screens).
- **Device checks** (owner, staging): on the laptop the ring shows after an arrow and hides when the mouse moves; held arrows scroll a long grid without lag and stop on release; on the phone no ring after a tap; on the TVs (when the owner chooses) the arrows, OK and Back work, and holding an arrow moves fast.

## 8. Budgets
The input source counts toward the ≈ 20 KB gz app shell (04 §2.2; ≈ 200 lines, 04 §3). No work on a key press beyond one map lookup, one attribute write at most and the subscribers.

## 9. Privacy and safety notes
No network, URL or credential. The key log never holds a key pressed in a text field unless it is an action (characters, Backspace, Delete, dead keys, IME keys, modifiers, Tab, shortcuts are not), nor that key's repeats and key-up when they land outside the field (rollover: Enter commits the field or Tab moves on while the last character is still held), so a password typed on the laptop or the TV keyboard never reaches it; it is in memory only (CORE-14 decides persistence). No `Logger` call. Non-negotiables at risk: 8 (Pointer Events, `KeyboardEvent.isComposing` and passive listeners exist in Chromium 79 and iOS 16; ES2019 output), 11 (attributes only, never a `style` attribute).

## 10. Out of scope
The history trap, `popstate`, the launcher's Back bridge and the one-press pairing of BackDeliveries (US-12); "Leave Salon?" (US-12); media keys' meaning in the player (US-14a, US-42); pointer hover focus and the ‹ › paddles (US-13); one screen per repeat (US-14b); the persisted key log and the Diagnostics screen (CORE-14, US-52a).

## 11. Open points
- UNVERIFIED (owner's device test): whether the TVs flag key repeats (`KeyboardEvent.repeat`) and always send key-ups; what the LG sends for 461; the CHiQ's key names; whether webOS fires a `pointermove` when its cursor hides or shows at the same place. The key log is how to find out once US-52a shows it.
- Until US-12 merges, Alt+← and the browser's Back button leave the page (no trap yet); before this item Alt+← was eaten as Left.
- `data-input='touch'` hides the ring only; on a TV layout opened on a phone (`?ui=tv`) the focused text control keeps its white fill. TL/UX to say whether the fill and scale should hide too.
