# UI-02b: Component kit v1 with every state in UX §8.1

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 16) |
| Priority, size | M; M |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | A different agent (FE-2 or FE-3, who build the first screens on the kit) |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-08 (no TL brief existed); to be reviewed by the TL |
| Status | Done (PR #45, merged 2026-12-09) |

## 1. Goal
Give the feature screens (US-01, US-02, US-51a, US-54, UI-08, then M2) one kit of controls, tiles, rows and feedback blocks, each with every state UX §8.1 designs, built on UI-02a's tokens and focus-ring classes, US-11a's focus binding and UI-03's catalogues, so a screen composes them instead of styling its own.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 16:** "Component kit v1 with every state in UX §8.1" (links UX §8; depends on UI-02a).
- **UX §8.1:** the state matrix (Default, Focused, Pressed, Selected, Disabled, Loading, Error) for `Button` (primary, secondary, ghost, destructive, icon), `ToggleButton`, `Switch`, `Tab`, `PosterCard`, `ContinueCard`, `ChannelTile`, `SectionTile`, `ChannelRow` (+ star), `EpisodeRow`, `CategoryRow`, `AccountRow`, `SettingsRow`, `TextField` (text, URL, password; TV editing), `Select` / `OptionsMenu`, `SeekBar`, `CheckRow`, `SegmentedTabs`, `OrderRow`, `Banner` actions. `CodeInput` is v0.2 (S05): out of scope.
- **UX §2.8:** Focused "Ring … Text controls: white fill + inverse text. Posters and tiles: also scale 1.08"; Pressed "On OK key-down: scale 0.96 for 100 ms, back on key-up … touch: surface-3 fill + scale 0.98 · desktop: surface-3 fill"; Selected "4 TV px accent bar on the inline-start edge + semibold text; a check icon in option lists"; Disabled "**Stays focusable on TV** and shows why … in a hint line. OK does nothing else"; Loading "The label stays and the width is fixed; a small spinner replaces the icon after 500 ms"; Error "Danger icon + message; fields get a danger border and a message under them".
- **UX §8.2** for the kit's non-interactive parts: `Artwork` + `InitialsTile` (placeholder always underneath, no fade on TV), `StatusBadge`, `LanguageChip`, `PlayabilityBadge`, `TagChip`, `WatchedBadge`, `ProgressBar`, `Dialog` ("Focus trapped, safe default focused, Back = Cancel"), `Sheet`, `Banner`, `Notice`, `ErrorPanel` ("Icon, title, sentence, actions, **Details**"), `EmptyState` ("One or two lines, at most one action"), `Skeleton` ("static on TV"), `Spinner` ("Appears only after 500 ms").
- **UX §4.2:** password "masked, **Show**/**Hide** button"; "TV text fields have two states. *Focused:* the arrows move between fields; OK starts editing. *Editing:* … Enter/Done … ends editing … Back closes the keyboard first." **PRD US-10 AC2:** "masked again after 30 s or when the screen is left."
- **UX §7.3:** "Toggles use `aria-pressed` … Switches use `role="switch"` … S20 review rows are check boxes named from the category and its state ('FR | News, shown')"; "Cards are one control each, named from their visible content"; "Dialogs and sheets: `role="dialog"`, `aria-modal`, labelled by their title"; "Seek bar: `role="slider"` with `aria-valuetext`". **§4.18:** chips text only, fixed order, at most two on a card (`FR` `+2`), read by their spoken names.
- **PRD US-61 AC1, AC4, AC5:** no literal interface text (`salon/no-jsx-literal-text`), `dir="auto"` on provider text, logical CSS. **AGENTS.md 8, 11:** no flexbox `gap`, logical longhands, no `style="…"`, no `eval`.
- **The task's checks:** a happy-dom test (focus-ui project) for every state and focus behaviour; the first-JS budget kept (`pnpm build && pnpm build:check`); `pnpm verify` green; knip no worse than `main`; no contract file changed.

## 3. Contracts and types
- **Frozen, consumed:** `InputEvent`, `writable` (`core/ports`); `LanguageChip` codes (`core/domain`). Unchanged.
- **FE-1's own, consumed:** `useFocusItem`, `FocusZone`, `useFocusEngine`, `FOCUS_RING_CLASSES`, `Icon`, `ProviderText`, `useTranslator`, `useApp().clock`, UI-04's `TileControl`. Unchanged.
- **New (`@salon/ui`):** the components in `packages/ui/src/components/index.ts`; `FocusableProps` (`id`, `focus`) for standalone controls, `ControlBinding` for tiles (UI-04's `TileControl`, or `{ ref: useFocusItem(id) }`); `createPressFeedback` and `PRESSED_ATTRIBUTE` (the TV pressed look, for the input wiring of US-11b / WSK-01); the `components.*` catalogue keys.

## 4. Doc sections that apply
05 §2.2–§2.11, §3.3, §4.2, §4.6, §4.7, §4.12.2, §4.14–§4.18, §5.2–§5.3, §5.6–§5.8, §7.3–§7.7, §8; 04 §2.1, §3.2, §7.3; `packages/focus/DESIGN.md` §6, §9; `packages/ui/src/virtual/types.ts` (tiles).

## 5. Files and lane
- **Writes (L5):** `packages/ui/src/components/**` (new); `styles/states.css` (new: the shared hover and pressed looks) with its line in `styles/index.css`, `INTERACTION_CLASSES` in `styles/classes.ts` and `styles/index.ts`, and its checks in `styles/styles.test.ts`; one line each in `packages/ui/src/index.ts`, `i18n/en.ts`, `i18n/fr.ts`; `class?: string | undefined` on `FocusZone` (`shell/focus/focus.tsx`) and `ProviderText` (`i18n/provider-text.tsx`), so a CSS Module class passes as it is; this brief.
- **Not touched:** `packages/focus`, the rest of the shell (its failed-screen block moves to `ErrorPanel` once WSK-01 puts a `FocusProvider` in the shell), `apps/web`, `core/**` (frozen), root configs, `docs/07`.

## 6. Dependencies
UI-02a, UI-03, US-11a, UI-04 (merged). Nothing waits on Gate 0. US-11b (input source) wires `createPressFeedback`; US-15 sets `data-ui`; US-30 adds the image queue behind `Artwork`.

## 7. Test plan
- **Component (happy-dom, focus-ui, the real engine and binding):** one test file per family (buttons, fields, select, tiles, rows, feedback, overlays, chips): each §8.1 state's markup and ARIA, OK through the engine (`element.click()`), disabled controls still focusable with their reason and inert to OK, loading guards, the TV text field's two states (OK edits, arrows are native while editing, Enter commits, Back stops editing), the password's 30 s with a manual Clock, traps with the safe default focused and the focus given back, the pressed attribute on OK down/up, initials and colours, chips' order and `+n`, French words.
- **Source checks (`stylesheets.test.ts`):** no `style="`, `eval`, `new Function` or HTML injection in the kit; every `var(--…)` defined in `tokens.css`; transitions and keyframes on `transform` and `opacity` only; no flexbox `gap` or filters; a reason on every physical `left`/`right`; every class a component asks for defined in its module. Stylelint (logical longhands, the Chromium 79 floor).
- **Build:** `pnpm build && pnpm build:check` (no screen imports the kit yet).
- **Device checks (owner, OD-08, with the first screens):** ring, fill and scale on both TVs; OK's pressed look; the TV keyboard opening from a field (UNVERIFIED, 05 §4.2); disabled reasons legible at 1.3× text.

## 8. Budgets
First JS ≤ 150 KB gzip: unchanged (nothing in the entry imports the kit yet); CSS ≤ 30 KB gzip total; TV ≤ 1,500 elements (a poster card is about 10 elements, a channel row about 14).

## 9. Privacy and safety notes
No network, storage or logging. Images: `src` only, decoded async, `alt=""`; the image queue is US-30's. The password field never logs or stores its value. Non-negotiables at risk: 8 (no `aspect-ratio`, no flexbox `gap`, no `inset-*`), 11 (styles through classes and the CSSOM only).

## 10. Out of scope
`CodeInput`, `PairingCode`, `QRCode` (v0.2); `OnScreenKeyboard`, `NumberPad`, `KeyHint` (Later); the player's `PlayerControls`, `InfoBanner`, `UpNextCard`, `StatusChip` (PLY items); `TopNav`, `BottomTabBar`, `SideRail`, `AccountChip` (UI-07, UI-06); `Rail`, `PosterGrid`, `CategoryRail`, `Toolbar`, `ContentLanguageStep`, `TrackOrderList` (their features); `PasteBox` (US-03); popover positioning and sheet dragging (UI-06, UI-07); the error words (US-51a); a kit page for the owner.

## 11. Open points
- **UX:** a Button without an icon shows its loading spinner in its inline-start padding, so the width stays fixed; with an icon, the spinner takes the icon's place.
- **US-11b / WSK-01:** wire `createPressFeedback(document)` before the engine in the input subscription; until then OK's pressed look on TV shows only for the pointer (`:active`).
- **TL:** `OptionsMenu` uses `menuitemradio`; `SegmentedTabs` uses `tablist`/`tab` with `aria-selected`.
- **UNVERIFIED:** focusing an `<input>` from OK opens the TV keyboard (05 §4.2, G0-1, G0-2); `-webkit-line-clamp` on both TVs.
