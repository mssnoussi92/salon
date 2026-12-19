# UI-02a: Design tokens, base CSS, TV root scaling, focus-ring classes, icon sprite

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 15; 07 §13 row 7) |
| Priority, size | M; M |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | A different agent (FE-2 or FE-3); UX approves `styles/tokens.css` (docs/lanes.md) |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-08 (no TL brief existed); to be reviewed by the TL |
| Status | Done (PR #35, merged 2026-12-08) |

## 1. Goal
Give every view one set of design tokens and one base stylesheet, so UI-02b's component kit and the feature screens style themselves from UX §2 values instead of literals. TV mode scales the 1920×1080 design from the root font size; touch and desktop keep the browser's root size. The focus ring, the white fill and the poster scale become three classes driven by the focus engine's class. A self-drawn icon sprite gives the v0.1 icon set.

## 2. Acceptance criteria (copied, not linked)
- **07 §13 row 7:** "Stylelint clean (logical longhands, no flexbox `gap`); tokens as UX §8."
- **UX §2.1:** "Tokens are CSS custom properties with semantic names" · "The UI mode sets `data-ui="tv" | "touch" | "desktop"` on the root element. Each mode overrides only the tokens that differ" · "**TV mode** sets the root font size to `100vw / 120` … Every TV token is in rem: **TV px ÷ 16 = rem**" · "**Touch and desktop modes** keep the browser's root size" · "only logical properties … only their **longhand** forms".
- **UX §2.2–§2.9:** the colour, type, spacing, radius, elevation, focus and motion tables, value for value. **§2.2:** contrast "4.5:1 for text, 3:1 for large text, controls and the focus ring" (PRD §5.7, `A11Y-01`).
- **UX §2.8 (ring):** "4 TV px `color-focus`, 2 TV px canvas gap, outside the element. Text controls: white fill + inverse text. Posters and tiles: also scale 1.08 and rise above their neighbours" · desktop: "Ring on keyboard focus only" · touch: "Not shown" · "Draw it with a pseudo-element (`::after`, offset −6 TV px …), not with `outline`" · "In TV mode the ring is driven by a class set by the focus engine, not by `:focus-visible`" · radius "the element's radius plus 6 TV px".
- **UX §2.9:** "Animate `transform` and `opacity` only" · reduced motion: "every duration becomes 0, except opacity fades of 100 ms or less".
- **UX §2.10:** "24 px grid, 2 px stroke, round caps, single colour (`currentColor`)" · sizes 20/24/32/40 · "back arrows, chevrons and 'next' arrows mirror. Play, pause, skip, the seek bar, clocks, search and star don't" · the v0.1 required set.
- **PRD US-60 AC3 (`A11Y-05`):** "A status is always shown with text and an icon, never with colour alone" (the status icons have distinct shapes).
- **PRD US-61 AC5 (`I18N-01`):** "The CSS uses direction-neutral ('logical') properties, enforced by a lint rule". **AC4:** provider text gets "`dir="auto"` and is isolated from the interface text around it".
- **AGENTS.md 11 (CSP):** no `style="…"` attribute, no inline style or script. **04 §3.2:** no raw colours outside `tokens.css`, no `!important`, camelCase classes.

## 3. Contracts and types
- **Frozen contracts:** none consumed or changed.
- **Consumed:** `FOCUS_CLASS = 'is-focused'` (`packages/focus`, US-11a): the ring classes key on it.
- **Proposed here (FE-1's own, `@salon/ui`):** `Icon` (`name`, `size?: 'inline' | 'control' | 'feature'`, `label?`), `IconName`, `ICON_NAMES`; `FOCUS_RING_CLASSES` (`ring`, `fill`, `scale`) and `UTILITY_CLASSES` (`visuallyHidden`, `truncate`, `tabularNums`); the stylesheet entry `@salon/ui/styles.css`.
- **Root attributes the stylesheets read** (set by later items): `data-ui` (US-15), `dir` (UI-03), `data-input="keys|pointer|touch"` (US-11b; desktop hides the ring for the mouse), `data-key-repeat` (US-11b; motion becomes instant while a key is held, UX §2.9).

## 4. Doc sections that apply
- 05 §2 (tokens), §3.1–§3.3 (families, TV canvas, sizes), §7.1–§7.7 (contrast, text size, reduced motion, RTL), §8.2 (`FocusRing`, `Icon`, `AppShell`), §9 items 1, 2, 7, 8, 10.
- 04 §1.6 (CSS 1–3 layers), §3.2 (styling rules), §3.3 (mixed direction), §6.1 (test levels), §7.3 (coding standards).
- PRD §5.3, §5.7, §5.8.

## 5. Files and lane
- **May write (L5):** `packages/ui/src/styles/**`, `packages/ui/src/icons/**`, `packages/ui/src/shell/**` (tokens in the shell's CSS; the focus keeper's link selector, which matched an icon's `<use href>`), `packages/ui/src/index.ts`, `packages/ui/src/*.d.ts`, `apps/web/src/**` (not `data-worker.ts`), `apps/web/index.html`.
- **Small edits outside the lane (announced in the PR):** `packages/ui/package.json` (the `./styles.css` export); `vitest.config.ts` (focus-ui project: `css.include` for `?raw`, because Vitest empties every stylesheet it doesn't process, `?raw` included).
- **Must not touch:** `packages/focus` (FOCUS_CLASS stays), `core/**`, other root configs, `tools/**`, docs/07.

## 6. Dependencies
FND-05 (Done: Stylelint rules). UI-01 (Done: the shell to wire into). US-11a design (Done: `FOCUS_CLASS`). No new package: the icons are self-drawn, so `lucide-static` (listed in toolchain-lock) and `tools/build-icons.ts` (L1) are not needed now.

## 7. Test plan
- **Lint (04 §1.6 CSS 1, CSS 2):** Stylelint on every stylesheet: logical longhands, no flexbox `gap`, no `:focus-visible`, no hex outside `tokens.css`.
- **Unit (focus-ui, happy-dom):** `tokens.css` holds every UX §2 token with the UX value per mode (TV in rem = TV px ÷ 16); the UX contrast table recomputed from the token colours meets PRD §5.7; every `var(--…)` the package's stylesheets use is defined; the TV root formula gives 16 px at 1920, 10.67 px at 1280, 32 px at 3840; reduced motion zeroes the durations; no physical property in the stylesheets.
- **Component (happy-dom):** `Icon` is decorative (`aria-hidden`) without a label and an image with its name with one; it points at the sprite; mirrored icons carry the mirror class. The sprite: one `<symbol>` per name with a 24×24 view box, the UX required set present, stroke 2 with round caps and joins, `currentColor` only, no `style` attribute, no `<script>`, no external reference.
- **Build:** `pnpm build && pnpm build:check` (SEC-08 matches the sprite to `packages/ui/src/icons`, CSS ≤ 30 KB, es-check).
- **One-off, not committed:** the build on the Chromium 79 snapshot with a demo page in TV mode at 1280 × 720 and 1920 × 1080, left to right and right to left: root scale, ring and gap on a white poster, fill, scale, external `<use>`, mirrored icons; the app page under the Caddy CSP.
- **Device checks (owner, OD-08):** UX §9 items 1, 2, 7, 10 once US-15 sets `data-ui="tv"`.

## 8. Budgets
CSS ≤ 30 KB gzip (B6); the app's own images ≤ 50 KB (the sprite is 2.1 KB gzip (12 KB as written)); first JS ≤ 150 KB: `Icon` adds well under 1 KB. The sprite is a separate file, so it adds no element to the page (TV ≤ 1,500 elements).

## 9. Privacy and safety notes
No data, no network host (the sprite is served from `'self'`), no logging. CSP: stylesheets are files; SVG presentation attributes only; no `style` attribute. Non-negotiables at risk: 8 (engine floor: logical longhands, no flexbox `gap`, no `:focus-visible`, no `inset`), 11 (CSP).

## 10. Out of scope
The components and their states (UI-02b), the UI-mode detection and `?ui=` (US-15), the input-mode and key-repeat attributes themselves (US-11b), the header and tab layouts (UI-07), the touch layouts and safe-area insets (UI-06), `ProviderText` and the catalogues (UI-03), the text-size setting (`A11Y-02`, Later; the root formula has the hook).

## 11. Open points
- **UX/TL:** the sprite is a separate same-origin file (`<use href="…sprite.svg#name">`), not inlined in the page as UX §2.10 says: zero page elements and zero JS (04 §3 "zero JS"); one cached request.
- **UX/TL:** self-drawn icons instead of Lucide (UX §2.10 recommends it; 04 §3 names `tools/build-icons.ts`). The `Icon` names stay if OPS later generates the sprite from `lucide-static`.
- **UX:** sizes UX leaves open, chosen here: desktop and phone `feature` icons 24 px; `inline` icons follow the text; the TV page block margin is the 54 TV px safe area, 0 elsewhere.
- **UNVERIFIED:** external `<use>` and the ring on the LG browser and the CHiQ WebView (owner's test); `text-size-adjust` on iOS 16 through Lightning CSS's `-webkit-` prefix.
