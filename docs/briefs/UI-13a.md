# UI-13a: The new look's paint (tokens, font, icons, focus)

| | |
|---|---|
| Release / milestone | The new look (07 §6.1), first wave |
| Priority, size | M; M. One pull request, or two: a1, a4, a5, then a2, a3, a6 |
| Lane, author | L5 Shell, focus, design system; FE-1. The budget and licence tools with L1 (OPS) |
| Reviewer | FE-2 or FE-3, who builds on it next; the TL also reviews the font's files and its tool |
| Design PR first? | no |
| Brief written by, date | `UI-12` for the orchestrator, 2026-12-22 |
| Status | In review (PR #90) |

## 1. Goal
Every screen of the app takes the new look's colours, font, icons and focus (OD-22) on its present layout. Nothing changes place. The TV's stage (`UI-13b`), the touch table (`UI-13c`) and then the screens (`UI-14` to `UI-19`) build on it.

## 2. Acceptance criteria
- **a1** `tokens.css` holds every token of 05 §2.2 to §2.9 with the values written there, v2's names kept as roles. A test computes the pairs of 05 §2.2's contrast table and fails under their minimum. The page's ground is the wall's gradient (`wall-top` to `wall-low`). **The lamp's light isn't painted yet:** on today's layout words would stand on it; its tokens are there; `UI-13b` paints it on the TV and the laptop, `UI-13c` on touch.
- **a2** The font: `packages/ui/src/styles/fonts/` with the Latin and the Arabic `woff2` and `OFL.txt`; `tools/fonts/build-font.py`, run by hand (05 §2.4), makes them again byte for byte from the source's version and hash written in it. Latin ≤ 28 KB, Arabic ≤ 20 KB. The Latin file is preloaded with `crossorigin`, and requested once; the Arabic one is requested only when an Arabic letter is on screen. A clock and a countdown don't move when their digits change; U+202F shows no box.
- **a3** The sprite is the redrawn one, from [`docs/design/icons/sprite.svg`](../design/icons/sprite.svg): the 50 names stay valid; of the 24 new ones, only those the app uses are in the shipped file. `<Icon lit>` lights it (05 §2.10; `star-filled` and `tick-box-on` are always lit). The mark comes from `ic_launcher_monochrome.svg` beside it. `icons.test.tsx` checks the new drawing rules instead of v2's (2 px lines, one colour); it reads compact arc flags in the paths.
- **a4 No pale mark on a focused control on TV:** inside `.focusFill.is-focused` every mark token (05 §2.3) is ink or soft ink. A browser test puts the focus on each kit control that can hold a mark (switch, tick box, option, row with star, status chip, icon lit and unlit, thread) and measures ≥ 4.5:1 for words and ≥ 3:1 for marks. This closes what `CHORE-PLAYER-15` left.
- **a5** The four signs of 05 §2.8: frame and gap of 7 TV px, the scale of 1.08 at once, the halo, 24 TV px of room in every rail, row and grid; an edge answers with a 6 TV px nudge (not while a key repeats).
- **a6** The shared pieces take 05 §2.16's matter and radii where the present layout holds them. New: `Thread`, `EndsAt`, `Plate` (05 §2.15, §2.16), `Ornament` (05 §2.11, its recipe and [its 64 drawings](../design/ornament.webp)). `InitialsTile` stays for a channel's plate only.
- **a7** Every screen works as before (all existing tests, changed only where they name a colour or a size), and is looked at in both languages on TV, phone, Fold and desktop: nothing cut, nothing overlapping.

## 3. Contracts and types
None frozen. New props of the kit: `Icon` takes `lit?: boolean`; `Thread` `{ at: number; size: 'card' | 'small' | 'player'; ink?: boolean }` (0 to 1); `EndsAt` `{ endsAt?: number; leftMs?: number; paused?: boolean }`, which draws nothing for an unknown length; `Plate` `{ logo?: string; name: string }`; `Ornament` `{ title: string; year?: string; label?: 'plate' | 'none'; next?: boolean }`: `year` stands on the plate after the title, on touch and desktop; `next` takes the arrangement after its own (05 §2.11 has the order), set by the row or the grid when the neighbour before it draws the same. The halo: an ellipse 1.7 × 2.2 the picture's size, `color-glow` at 70 %, 42 % at half, 12 % at three quarters, 0 at the edge.

## 4. Doc sections that apply
05 §2.1 to §2.11, §2.15, §2.16, §3.3 (sizes), §8.2; `packages/ui/DESIGN.md` §1; 04 §3.3 and B6. Pictures: [`docs/design/`](../design/README.md); they show the layouts of later items, look at their colours, letters, icons and focus.

## 5. Files and lane
- **May write:** `packages/ui/src/{styles,icons,components,virtual}/**`, `packages/ui/src/shell/**` for colours only, `packages/focus/**` (the nudge), `apps/web/index.html` (the preload, `theme-color`), `packages/ui/DESIGN.md`, the `e2e/` helpers. With L1: `tools/{check-budgets,licences,precompress}.ts`, `tools/fonts/`.
- **Must not touch:** `features/**`, but for a line that no longer compiles.
- **Deletes in the same pull request:** `--color-tile-*`, v2's ring and selection bars.

## 6. Dependencies
None. `UI-13b` and `UI-13c` start when it is merged.

## 7. Test plan
- **Unit:** contrast pairs; `EndsAt` (paused, unknown length, midnight); the ornament's hash (same title, same drawing; two neighbours differ).
- **Browser mode:** digits of equal width in the real font; the widened `focus-fill.browser.test.tsx` (a4); each piece of a6 at TV and touch sizes, with a long French and a long Arabic title.
- **Chromium 79:** with the tools of `smoke-old-chromium`: the font loads, the sprite paints at rest and lit, the frame is round.
- **Without the font** (blocked): every screen readable, nothing cut.
- **Device checks** (owner, staging, Fold and phone): the colours at night, reading, the Arabic letters' size beside the Latin ones.

## 8. Budgets
| gzip | Today | Limit |
|---|---|---|
| First download, scripts | 147.0 KB | 147.5 for this item (150 for the app) |
| Entry styles · all styles | 8.5 · 38.2 | 15 · 45 |
| Own images | 2.2 | 50 (the whole sprite is 6.3) |
| Font: Latin in the first load · Arabic on demand | 0 | 28 · 20, new lines of `check-budgets` (`woff2` isn't gzipped again) |

Focus moves within 100 ms (US-11 AC5), on Chromium 79 with the processor slowed 6 times.

## 9. Privacy and safety notes
The font is a file of the build, same origin: `font-src 'self'` is already in the CSP. **No request to a font service**, in the app or in a tool that runs in CI. The licence text has web addresses, so it stays in the repository and not in `dist/` (`SEC-08`); About names the font through `tools/licences.ts`. No `style` attribute in HTML; no gradient inside the sprite (Chromium 79 paints none). The sprite's own colours come from tokens; a build holds no picture of `docs/design/`.

## 10. Out of scope, and what this item must not freeze
**The measure on the CHiQ (`AND-00`) may ask for a lighter look on the TV, or for screens drawn by the system (05 §3.7, ADR-0021). So this item:**
- exports **no** stage, wall, table, slot or window, no `--table-top`, and promises no geometry of a list or a grid;
- keeps each costly effect of the TV **behind one token or one class**, so that a lighter look is a change of `tokens.css`: the halo, the scale of 1.08, any fade (the lamp's light, when `UI-13b` paints it there, and `UI-13c` on touch, is one layer of its own, removable);
- writes the tokens' values as plain literals in one file, the icons as plain SVG and the font from a tool that makes it again: all three can be read by something else than a web page;
- keeps the new pieces independent of the wall and of the shell.

Also out: any screen's content or order; J1 to J18; the naskh typeface (07 §6.1.1); the Android project; a light theme.

## 11. As built, and open points
- The first download's scripts are 147.8 KB. That is over this item's limit (§8), which was set at 147.0: `main` had grown to 147.7 meanwhile, so the item adds 0.1.
- On touch the round icon keys are 48 × 48 (they were 44 wide, an oval once a key is a pill).
- What stands on a page that scrolls under it (the header, the languages' tabs and bars) has the wall behind it, at its own place of the window: `color-bg-canvas` is no longer a page's ground, and shows as a box on it.
- UNVERIFIED: that the server's Caddy sends `woff2` with its type (check on staging at the deploy); whether the Arabic file is better 6 % larger (look at both); whether the kerning's 8 KB are worth it (look at both).
