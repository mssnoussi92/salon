# US-51a: The error taxonomy end to end (code → condition → words → actions), ErrorPanel, Details

| | |
|---|---|
| Release / milestone | v0.1 M1.2 Core and accounts (07 §4.2 row 38) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services, BE-2 (the code → condition table in `core/app/errors`), with FE-2's words in L6 (`ui/features/errors`); the kit's `ErrorPanel` is FE-1's (a listed edit) |
| Reviewer | A different agent (FE-1 for the kit edit, FE-2 for the words); the TL for the open points |
| Design PR first? | no: data over the frozen `ErrorCode` and `OperationId` lists, no contract change |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-12, from 07 §4.2 row 38, PRD US-51, 03 §6.1, 05 §4.14 and the round's task; review: PO |
| Status | In review (PR #97) |

## 1. Goal
Every failure names its cause in plain words and offers the next step, the same way on every screen and in both languages. Today the skeleton, the player, the lists and the detail pages each carry their own error words; this item puts the mapping **code + op → condition → words → actions** in one place, shows it through the kit's `ErrorPanel` everywhere errors appear, and adds a **Details** line that never holds a credential, a host or a URL.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 38:** "The error taxonomy end to end: code → words → actions; `ErrorPanel`; **Details** without credentials; the account-check conditions" (DIAG-03, SEC-02).
- **US-51 AC1:** "Each condition below shows its plain-language message and actions. The main message never shows a generic "Error" or a raw code; codes go under **Details**."
- **US-51 AC2:** "When the message is about an expired or busy account, and another saved account is Active, it includes **Switch account**."
- **US-51 AC3:** "**Details** never contains credentials (`SEC-02`)."
- **03 §6.1:** "The UI maps `code + op` to a translated message and actions in **one** table. QA can trigger every row (M9)." `UNKNOWN`: "Message names the operation ("Couldn't open this category"), plus Retry and Back. Never a bare "Error"."
- **05 §4.14.1:** "**Details** shows the technical part for the owner: the condition, an HTTP code, the endpoint name and the time … It never contains credentials or a full stream URL." Panel in place: "icon, title, one sentence, actions, **Details**"; focus on "the panel's first action; the rest of the screen stays usable".
- **05 §4.14.2:** the words and actions of each condition (Wrong login, Expired, Banned or disabled, Account busy, Provider unreachable, Provider down, Device offline, Format not supported, Title removed, Not an Xtream server, Live channel failed, Category failed to load, Category too big, Pairing code expired), in English and French.
- **The task:** the account-check conditions US-04 shows next (wrong user or password, expired, disabled or banned, server unreachable, not an Xtream server, too many connections); replace the per-screen error words (skeleton, browse, movie-detail, series-detail, live, player) where they map one to one; keep the player's "This video stopped" after a first frame (BUG-SEEK-1); leave US-51b's seam (busy's automatic retry, format, removed, offline, provider down in playback and lists); Details as selectable text, no Clipboard API; keys, mouse and touch in `?ui=tv|desktop|touch`; looks finished.

## 3. Contracts and types
- **Frozen, consumed as is:** `ErrorCode`, `ERROR_CODES`, `OperationId`, `OPERATION_IDS`, `AppError` (`core/domain/errors.ts`). **No contract change.**
- **New, L3's own (`core/app/errors`):** `ERROR_CONDITIONS`, `ERROR_ACTIONS`, `ERROR_TABLE: Record<ErrorCode, ErrorRow>` (condition, actions in panels and on the account check, automatic retry), `placeOf(op)` (`check` · `play` · `area`), `describeError(error, context) → ErrorDescription` (condition, the actions this context allows, the facts the words take, the Details line), `errorDetailsOf(error)` (code · op · HTTP status · size · the error's own details, masked by the CORE-03 redactor's pattern rules and then anything URL- or host-like).
- **New, L6's own (`ui/features/errors`):** the words of every condition, action and operation (`messages.en.ts`, `messages.fr.ts`, typed so a missing condition fails the build), `AppErrorPanel` (the kit's panel with the table's words; a screen passes a handler for each action it can do, and, for a load, its own title "Couldn't load ‹Action›").

## 4. Doc sections that apply
03 §6.1 (codes, actions), §3.1 rule 5 (no user text in the core); 05 §4.14.1, §4.14.2, §4.15.1, §5.4, §5.8, §7.3, §8.2 (`ErrorPanel`); PRD US-51, US-04 AC2–AC6; DESIGN of `core/app/playback` §7 (the classifier) for US-51b.

## 5. Files and lane
- **May write (L3):** `packages/core/src/app/errors/**`, one export line in `packages/core/src/app/index.ts`.
- **May write (L6):** `packages/ui/src/features/errors/**`; the error panels of `skeleton`, `player` (panel and guide), `browse`, `live`, `movie-detail`, `series-detail`, their words and tests.
- **Listed edits outside the lanes:** `packages/ui/src/components/feedback.{tsx,module.css}` (FE-1: Details selectable, left to right and scrolled into view when opened; the panel entered on its first action every time, 05 §4.14.1); `packages/ui/src/i18n/{en,fr}.ts` (FE-1's aggregator: one line each).
- **Removed:** `skeleton/errors.tsx`, `player/errors.ts`, `browse/words.ts`, `live/words.ts` and their tests and words.

## 6. Dependencies
CORE-01, UI-02b, UI-03, WSK-01, US-42, US-19, US-26, US-27, US-32, US-33, BUG-SEEK-1: merged. The actions other items wire later stay hidden until a screen passes them: Replace (US-08), Switch account (US-07), Check account (US-50), Save anyway (US-04), Next channel (US-24), Open in another app (US-45), Receive from phone (v0.2).

## 7. Test plan
- **Unit (core):** every code has a row; every condition is reachable; the actions per place (check card vs panel vs player); Switch account only with another Active account; STREAM_FAILED's four words (film or channel, before or after the first frame); Details masks URLs, user-info, hosts and IP addresses, Xtream's credential parameters with no URL around them (`player_api.php?username=…&password=…`, `username=… password=…`, `token=…`, JSON) and stream paths (`/movie/<u>/<p>/…`), and keeps the fixed tokens.
- **Unit (ui):** every condition, action and operation has words in both languages; no title or sentence is empty, says "Error" or holds a code, for every code × op × place; French typography.
- **Component (happy-dom, the real shell, focus engine and kit):** `AppErrorPanel` shows the words, the first action focused, the actions without handler left out, Details toggled with the code and op as selectable text; each screen's panel (login, player, Movies, Live, film and series pages, the channel guide) in its new words.
- **Look:** Playwright against the mock provider in TV 1920×1080, desktop 1366×768 and touch 412×915.

## 8. Budgets
None new: one small table and one catalogue part per language (the lazy language chunk).

## 9. Privacy and safety notes
Details are built from the AppError's closed fields only (code, op, HTTP status, size, the error's own `details`, which producers keep to fixed tokens). `details` is masked again here (SEC-02, AGENTS.md rule 12): first by the CORE-03 redactor's pattern rules (rules 2–4: the `username`, `password`, `token` and `lvtoken` values in a query, a form body, JSON or prose; stream paths; URL user-info), then anything URL-, user-info-, host- or IP-like. A bare user name or password with no key or path around it is caught only by the redactor's rule 1, which holds the saved secrets and lives with the logger; producers never put one in `details` (03 §6.1). No Clipboard API (rule 6): the line is plain selectable text. Nothing is logged.

## 10. Out of scope
US-51b's automatic behaviour (busy's retry after 3 s, the offline wait, the format fallback), the actions' targets (US-04, US-07, US-08, US-24, US-45, US-50), the check card itself (US-04), the launcher's L1 screen (DIST-07).

## 11. Open points
See the PR body.
