# ADR-0006: Input, focus and Back navigation

- **Status:** Accepted (2026-12-07). Key maps are revisited after Gate 0 (G0-1, G0-2, GA-3).
- **Related:** PRD US-11–US-15, §5.4, §5.8 (RTL), M5; research §3.1, §3.2; architecture §3.4.6, §3.6; UX §5.2–§5.3; CTO C-7, C-8

## Context
- Two of the four device types are driven by a remote, and the remotes differ:
  - LG has no CH± or number keys for apps, and Back is key 461. Its Magic Remote switches between pointer and arrow keys.
  - On the CHiQ (through the `DIST-07` WebView launcher, OD-02 D-2) the launcher bridges keys; which ones arrive is checked at G0a.
- Desktop must emulate the D-pad for testing.
- Focus moves must take **≤ 100 ms** on a Chromium 79 TV with grids of 2,000+ virtualised items, where most tiles aren't in the DOM.
- Back must go up exactly one level, must sometimes be **consumed** (a grid jumps to the top, the player hides its controls), must never leave the app on a single press, and must also work with the browser's back button.
- An Arabic interface (right-to-left) comes Later and must not need a rewrite.

## Decision
1. **Input normalisation.** Raw events are turned into a closed set of semantic `InputAction`s through a **`KeyMapProfile` per platform, stored as data**. The profile maps keys (by `key`, with a `keyCode` fallback such as `kc:461`) and declares `backDelivery: popstate | keydown | native-event`. Native shells add key bridges (Android `dispatchKeyEvent`) that feed the same `InputSource`. Each event carries `phase` (down, repeat, up) and `heldMs` for scrolling faster while a key is held (`NAV-06`). Received keys are logged for Diagnostics (amended 2026-12-24: only by its key test, while it is open).
2. **A logical focus tree, not DOM geometry:**
   - Node types: `item`, `row`, `column`, `grid`, `zone`, `trap` (dialog).
   - **Rows, lists and grids always move by index** (`count`, `columns`). The virtualiser renders the window around the focused index, so focus never depends on tiles being in the DOM, and no layout is measured on a key press.
   - Zones remember their last focused child and support explicit links between zones.
   - **Geometry is allowed only inside small free-form zones** (forms, dialogs, settings panels with an irregular layout), declared with `layout: 'free'`. Their rectangles are **measured once per layout** (on mount, on resize, on a change of UI mode, locale or writing direction) and cached; a key press reads only the cache. A free-form zone holds at most about 30 focusable elements; anything larger must be a row, list or grid.
   - Left and Right are mapped to logical **prev/next** using the writing direction, so RTL mirrors without code changes.
   - Real DOM focus is used (`focus({ preventScroll: true })`) so screen readers keep working. The engine controls scrolling.
3. **Pointer and keys coexist.** Hovering focuses an item while in pointer mode. When the mode switches to keys, focus continues from the last hovered item (US-13). The mode comes from webOS `cursorStateChange` or from which kind of event arrived last.
4. **One Back pipeline with an app-managed navigation stack plus one history trap entry** (PRD refinement A2, accepted by the owner on 2026-12-07, OD-02 D-11):
   - Hash routes mirror the current screen with `replaceState`, so a reload reopens it, and they hold **IDs only**.
   - After the first user input, the app pushes **one** "trap" history entry. Every `popstate` re-pushes it and emits `back`. Key 461, Android Back, Escape/Backspace and the browser's back button all end in the same handler chain:
     1. the focused node's `onBack`
     2. close the overlay
     3. pop the screen (restoring its model and focus snapshot)
     4. on Home: "Leave Salon?" with Stay focused, then `platform.exit()` or going back past the trap
   - **In the Android app there is no trap** (ADR-0021 §6): Android tells the app, the app sends the page one `back`, and it enters the same handler chain. On Home there is no question: step 4 is the `app.exit` message. `backDelivery` is `native-event` alone there.
   - This keeps the intent of PRD US-12 AC4 (the browser's back button works like the Back key, a reload reopens the screen, no URL holds credentials) without one history entry per screen.
5. **The focus engine is in-house** (`packages/focus`), framework-agnostic, about 600 lines, and fully unit-tested (PRD E7). The tech lead may swap in an existing library if it supports index-based, virtualised grids and the tree model above, without changing the `FocusEngine` contract. `US-11a` (the focus engine) starts with a design PR: interface and tests, no implementation (CTO M-9).

## Consequences
- **Positive:**
  - Focus moves are O(1) on rows, lists and grids.
  - Platform differences are data.
  - Back is consistent everywhere, and a handler can consume it.
  - RTL is supported by design.
  - Every TV flow can be tested on desktop with key events.
- **Negative:**
  - This is our own code to maintain.
  - Free-form zones need a re-measure hook when their layout changes; a forgotten hook gives a wrong move, never a slow one.
  - Chrome's history-manipulation intervention means the trap must be pushed after user input (UNVERIFIED on the TV browsers and the launcher WebView, GA-3).
- **Follow-up:** Gate 0 fills in the key-map profiles and `backDelivery` for the LG browser and the CHiQ launcher. UX §5.3 rule 2 uses the same wording as decision 2 (CTO m-5).

## Alternatives considered
- **Norigin Spatial Navigation:** mature and lists webOS as a target, but it's built around React hooks and measures DOM geometry, which doesn't suit virtualised grids on Chromium 79.
- **BBC LRUD:** tree-based and framework-agnostic, the closest fit, but its repository is archived.
- **The browser's native spatial navigation:** not available or reliable in our target engines (research §3.2).
- **Spatial (nearest element) movement everywhere:** rejected. It reads layout on every key press and can't reach tiles that aren't in the DOM.
- **One history entry per screen (pushState per route):** rejected. Back can't be consumed once `popstate` has fired, and overlays complicate it.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. A2 accepted by the owner: app stack plus one trap entry replaces "one history entry per screen" (C-7). Focus rule made precise: index-based for rows, lists and grids; geometry only in small free-form zones (`layout: 'free'`), from rectangles measured once per layout (C-8). CHiQ goes through the launcher. "Leave Salon?". RTL is Later. | OD-02 D-2, D-11; CTO C-7, C-8, m-5, M-9; OD-04 |
| 2026-12-24 | Received keys are recorded only while Diagnostics' key test is open (§1): a session's keys can hold a password typed on the remote. The input source is unchanged, the root hands its key log to the test alone. | US-52 AC5, `US-52b` |
| 2026-12-25 | §4: no history trap in the Android app; Back comes as a message. The browsers keep the trap. | `AND-01`; OD-22; ADR-0021; AM-47 |
| 2027-01-01 | §4: on Home the Android app leaves without a question. The browsers keep "Leave Salon?". | `AND-03`; OD-22 (J5, 05 §5.2 row 10) |
