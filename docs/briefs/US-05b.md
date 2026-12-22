# US-05b: Send to TV (S05), one or several saved accounts, or a new one

| | |
|---|---|
| Release / milestone | v0.2 V2.1, built in round 14 (OD-16) |
| Priority, size | M; M |
| Lane, author | L6 Features; FE-3 |
| Reviewer | A different agent; the TL also reviews (credentials on the screen, the root's lazy chunk) |
| Design PR first? | no: ADR-0012 (amended by `DOC-0012b`) and 05 §4.3.2 fix the screen and its words |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-22, from 07 §5 row 8, 05 §4.3, §4.4, ADR-0012 §5, §7, §11, US-05 |
| Status | In review (PR #51) |

## 1. Goal
The phone's half of the phone-to-TV login (OD-16). On the phone, the tablet and the desktop, **Send to TV** sends the saved accounts the person ticks (with **All**), or a new one typed there, to the TV that shows a 6-digit code. It goes through CORE-17's `HandoffService`; the TV (US-05a) checks and keeps them. Without the companion nothing of it shows.

## 2. Acceptance criteria (copied)
- **07 §5 row 8:** "Send to TV (S05, phone, tablet and desktop): code input; the saved accounts with checkboxes and "All"; the new-details path; `#/send?code=`. Hidden without the companion"
- **US-05 AC2:** "Given the code, when I open Accounts, then **Send to TV** on my phone or laptop, then: my saved accounts show with a checkbox each, and **All** first; I tick one, several or all of them (20 at most), enter the code and send. An expired, disabled or refused account can't be ticked. Opened from one account's menu, that account comes ticked · new details can be sent too, from there or from the QR page: the phone runs `ONB-06` on them first"
- **US-05 AC7:** "Given no companion answers, or it doesn't offer the handoff, then **nothing of it shows** on any device (no disabled button) … If the companion stops answering while a handoff screen is open, that screen says so … On the phone, a send that got no answer never says that nothing was sent: it says to look at the TV first."
- **05 §4.3.2** (rules, words, focus order, the four frames): six boxes as one field (`inputmode="numeric"`, `autocomplete="one-time-code"`, a paste fills all six; the keyboard closes after the sixth digit); Accounts' order, **All** first from two; nothing ticked from Accounts, one account ticked alone, the menu's account ticked; an account that is out can't be ticked and says why; **Send ‹3› accounts**, disabled with its reason; "Sent. Look at the TV." with **Done**; a code that doesn't work keeps the ticks and clears the code; 503: **Try again**; no answer: look at the TV first, no Try again; the foot line; rows 56 px, the whole row ticks; tablet and desktop a 480 px column.
- **05 §4.4:** Accounts' top action **Send to TV** after **Add account** (on the phone an icon beside **+ Add**), and **Send to TV** in each account's menu after **Status**, on the phone, the tablet and the desktop, only with the companion.
- **Task:** never a password or a whole server address on the screen; nothing logged with a credential; `#/send` without the companion says that sending needs the home server.

## 3. Contracts and types
- **Frozen, used as is:** `ReadableStore`, `AccountId`, `AppError`, `ServerCapabilities.features.handoff` (ports, domain).
- **L3's, used as is (CORE-17):** `HandoffService.send(code, ids)`, `.sendNew(code, { draft, nickname, save }, signal)`, `SendOutcome`, `SendProblem` (`code`, `limited`, `refused`, `unsure`, `check`, `accounts`, `too-many`), `HANDOFF_MAX_ACCOUNTS`; `AccountView`, `outReason` (CORE-11a, CORE-17); `AccountService.draft`.
- **New, L6 (`ui/features/handoff`):** `sendToTvFeature(deps)` with the route `/send` (03 §3.6), `sendToTvPath(id?)`, `SendToTvDeps { available, accounts, sender, form, manage, welcome }`, `SendForm`, `HandoffSender`, `HandoffAvailability = 'unknown' | 'yes' | 'no'`.
- **New, L6 (`ui/features/accounts`):** `AccountsDeps.send?: SendToTvEntry { shown, path(id?) }`: the manager's entry and the menu's.
- **Root (`apps/web/src/handoff.ts`, shared with US-05a):** `handoffParts(...).send` (S05's deps and Accounts' entry; null without saved accounts) and `answered()`; whether it shows comes from `companion.capabilities`, as Receive does, and S05 says it is asking until `CompanionClient.start()` resolved. The page's one `HandoffService` comes from US-05a's lazy chunk (`handoff-service.ts`), at the first send or the first S04.
- **No contract change.**

## 4. Doc sections that apply
05 §4.3 (where it's offered, only with the companion), §4.3.2 (S05), §4.4 (Accounts' top action and menu), §3 (breakpoints), §5.4, §5.8, §4.14–§4.15; ADR-0012 §5, §7, §11; 03 §6.2 (what a send failure means).

## 5. Files and lane
- **May write:** `packages/ui/src/features/handoff/send*` and `index.ts` (US-05a writes `receive*` in the same folder), `packages/ui/src/features/accounts/{types,index,accounts-model,accounts-screen,accounts.module.css,messages.*,test-support}` and a test, the i18n aggregators' two lines, `packages/ui/src/index.ts`'s export line, this brief.
- **Outside the lane, small:** `apps/web/src/app.ts` (the feature mounted, `answered()` after `/capabilities`, the address bar read for `#/send` only), `apps/web/src/handoff.ts` and `handoff-service.ts` (US-05a's slot and chunk, widened to both sides).
- **Must not touch:** the frozen contracts, `core/app/handoff`, `server/companion`, S04 (US-05a).

## 6. Dependencies
CORE-17 (#49), CMP-01 (#43), CMP-02 (#46), CORE-12, US-06, US-02, US-51a are merged. US-05a runs at the same time.

## 7. Test plan
- **Unit (happy-dom, the real shell, a fake HandoffService):** the code input (digits only, paste, six fills it); the list (Accounts' order, All from two, the out rows, one account ticked alone, the menu's account ticked); the main button's count and reasons; each outcome (sent, code, limited, refused with Try again, unsure without it, accounts, check); the new-account path (paste, missing fields, Check and send, Save it on this phone too); unknown, yes, no availability; the Accounts entry and menu shown only with the companion; TV, touch and French.
- **Root:** the availability after `/capabilities` answers, 404s or has `handoff: false`; `#/send` read at start.
- **Look at it:** a local companion (`pnpm companion:dev`), the mock with accounts a and b: 412x915 (French), 884x1104, 1366x768, TV 1920x1080.
- **Device checks (owner):** the Fold 4 sends two accounts to the laptop's S04; the QR page.

## 8. Budgets
First download: the route, the Accounts entry and the availability store only (under 1 KB gzip). The screen, the code input and the HandoffService (Valibot with it) are lazy chunks. Requests: one `PUT` per press of Send, never repeated by itself.

## 9. Privacy and safety notes
The new account's fields live in the screen's model, never in the route or a log (`#/send?code=` carries the TV's code only, `#/send?id=` an AccountId only; nothing else of the route is read at load). Rows show the nickname as every screen shows it and the host partly hidden (US-10). The draft's credentials go to the redactor (`AccountService.draft`). Non-negotiables at risk: 2, 6 (no Clipboard API: the browser's own paste), 11, 12.

## 10. Out of scope
S04 and the QR code (US-05a); the check card's **Save and send to TV** (05 §4.2); the TV's entries; encryption (AC8); a contract change.

## 11. Open points
1. **PO:** 05 §4.3 says `#/send` typed by hand opens Accounts without the companion; the task says it shows that sending needs the home server. Done: the words, with **OK** to Accounts (or Welcome).
2. **PO:** words that 05 doesn't have: the companion still being asked, saved accounts that can't be read (`accounts`), more than 20 ticked.
3. **UNVERIFIED:** the iPhone's QR page in Safari; `autocomplete="one-time-code"` on Android Chrome; nothing tried on a device.
