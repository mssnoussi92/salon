# US-69c: Movies and Series across the accounts, one account's grid at a time

| | |
|---|---|
| Release / milestone | v0.1, round 15: several accounts together, step 2 "All accounts" (OD-15 item 1; ADR-0020 §8, row 4) |
| Priority, size | M; M |
| Lane, author | L6 Features (`ui/features/browse`); FE-3 |
| Reviewer | A different agent: FE-2 (US-69b part 2 uses the same lists); the TL for the open points |
| Design PR first? | no: ADR-0020 §11, §12.2 and 05 §4.7 are the design |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-22, from ADR-0020 §11, PRD US-69 and 05 §4.7; review: PO, TL |
| Status | In review (PR #75) |

## 1. Goal
Under **All accounts**, Movies and Series show one rail with every account's categories, and the films of one account's category at a time. **From: ‹account› ▾** shows the same category from another account. Each card opens its own account's page. With one saved account, or one chosen, the screens are today's.

## 2. Acceptance criteria
- **US-69 AC3** (its part): "Movies and Series show one rail across the accounts and one account's category at a time, with a **From: ‹account› ▾** switch when the category has two or more sources (two accounts have it, or one account has it twice; its list then names the category too). A card opens its own account's detail page and plays from it."
- **US-69 AC7:** "Movies and Series under All accounts never hold more than one category of one account in memory (`CATEGORY_TOO_LARGE` stays on) …"
- **US-69 AC8:** "Given one saved account, then there is no All accounts row, no grouping, no account names on screens and no source line: everything is as before. Given two saved accounts of which only one takes part, the screens are that account's."
- **US-69 AC10:** "Changing the view clears focus memory for the lists it changes …"
- **The rail** (ADR-0020 §11.1): Favourites first, every library's, each card its own account's; then the entries as grouped Live TV's. An account that is slow or down never hides the others: what came shows after a second at most, the foot says who is missing, and nothing moves under the focus when the rest comes. "Hide this category" hides every visible member.
- **The switch** (§11.2): rows "‹name›", or "‹name› · ‹category›" when one account has two, the closed switch then says it too. With one source that isn't the account in use's, the toolbar names the account. The choice is kept per entry for the session, also through "Use this account", and forgotten when the view leaves All accounts. Another choice drops the list on screen first. A source that fails is named, and the switch still opens the others.
- **The route** (§12.2) names the member shown (`?acc=`); Back comes back to it. **OD-17:** next and previous film stay in that account's category.
- Ticks and progress bars come from the member's own library (§10.5). Sort stays per device and kind.
- A screen that is left stops its reads: the three sections share the turns (CHORE-LIB-15).

## 3. Contracts and types
**No contract change.** Three small additions outside `ui/features/browse`:
- `GroupedTitles.categories(accountId)` (`core/app/sources`): every category of an account as the rail last read it, the hidden ones too. A film's language chips come from all its categories (US-29 AC2). Reads nothing.
- `Navigation.locate(path | null)` (`ui/shell`): what the address says of the top screen; the stack and the screen stay.
- `SelectProps.name` (`ui/components/choice.tsx`): the switch's accessible name, "Source: Backup. 2 sources for this category."

**Shared with Live TV,** moved rather than written twice: `live/grouped-rail.ts` (the rail, its parts, its notes, hiding), `live/from.tsx` (the failure that is about an account).

**Inside browse:** `browse-view.ts` is what the screen reads; `browse-model.ts` (one account) and `grouped-model.ts` (the accounts together) give it, both over `browse-grid.ts` (one list, its order, its places); `browse-host.ts` swaps them when the view changes; `source.tsx` draws the switch.

## 4. Doc sections that apply
ADR-0020 §4.5, §9.8, §10.5, §11, §12.2; 05 §4.6 (foot), §4.7, §4.14, §4.15, §5.4, §5.5; 03 §3.6; `packages/ui/DESIGN.md` §3; briefs CORE-19f §3, US-69b §3, US-67.

## 5. Files and lane
- `ui/features/browse/**`; `ui/features/live/{grouped-model,grouped-rail,from,across,live-screen}` (the move); two lines in `apps/web/src/app.ts` (`takingPart`) and a test in `app.test.ts`.
- Outside the lane, small: the three additions of §3; one expectation in `ui/features/movie-detail/account-page.test.tsx`; docs/05 §4.7, docs/03 §2, §3.4.4, §3.6; DESIGN.md §3.
- **Not touched:** the contracts, `ui/features/{home,player}`, `core/sources`, docs/07.

## 6. Dependencies
CORE-11c, CORE-19f, CHORE-LIB-15, US-67, US-69a, US-69b part 1: merged. US-29b part 3 comes after.

## 7. Test plan
- `browse/grouped-model.test.ts`: the member shown, one list at a time, answers in any order, routes, Back and visits, a source that fails, Favourites, chips and badges by library, hiding, aborts.
- `browse/grouped.test.tsx`: the real shell and focus engine, with keys, a mouse and touch, in English and French; one account as before.
- `browse/browse-layout.browser.test.tsx`: touch from 344 to 884 px, upright and on its side, TV at 1920 and 1280, desktop from 900 to 1920, in French with long nicknames, in this font and a wider one: nothing is cut but the names, and nothing moves when the other accounts answer.
- `grouped-titles.test.ts`, `navigation.test.ts`, `choice.test.tsx`, `chips.test.ts` for the additions; `app.test.ts`: the real root with two accounts.
- **Device checks (owner, staging, the Fold 4 first).** With two accounts or more: Films → a category both have → **Depuis** → the other account; open a film, play it, come back: same account, same place. Then one account chosen: the screen is today's.

## 8. Budgets
First download ≤ 150 KB; each lazy chunk ≤ 60 KB. Requests: one category list per account and kind (cached 6 h), then one category for the source shown. UNVERIFIED on the TVs (ADR-0020 §11.4).

## 9. Privacy and safety notes
Nicknames are on screen only; the address has the random `AccountId`; nothing is logged. Most at risk: 5 (one category of one account at a time; the byte guard stays on). No stream starts here.

## 10. Out of scope
One card per title and search across accounts (the companion); Home (US-69b part 2); the visible part of clean titles (US-29b part 3); one account named on Movies and Series when only one takes part.

## 11. Open points
1. **PO: the order of Favourites.** The item asked for "newest first"; ADR-0020 §10.2 and §11.1, US-39 AC2 and today's screen have them in the order they were added. Built as the documents say.
2. **TL: a reload.** The address names the category and the account, but every page load still opens Home (`apps/web/src/app.ts`, `writeOnly`): reading these routes at start is a change for every section.
3. **L5: the TV header.** At 1920 × 1080 with one account too, the grid's second row makes the header slide out and in without end: the viewport grows as it leaves, and the grid no longer needs to scroll. In `ui/virtual` and the header; on `main` before this item.
4. Closed: the next film's own category, read without a list, uses its own server's language choices since US-69b part 2 (#76); tests in CHORE-SHELL-15.
5. UNVERIFIED on the devices: the owner's test.
