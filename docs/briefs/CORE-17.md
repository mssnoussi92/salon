# CORE-17: the HandoffService, the TV's side and the phone's

| | |
|---|---|
| Release / milestone | v0.2 V2.1, built in round 14 (OD-16) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent; the TL also reviews (security: credentials in memory; the contract still to come) |
| Design PR first? | no: ADR-0012, amended by `DOC-0012b`, fixes the protocol, the match, the offers and Keep |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-21, from 07 §5 row 6, ADR-0012, US-05, 03 §4.7 and §6.2, 05 §4.3; review: TL |
| Status | In review (PR #49) |

## 1. Goal
The part of the phone-to-TV login that isn't a screen. The TV gets a code from the companion, polls for it, checks every account that comes and saves those the person keeps, in one go. The phone sends its saved accounts, or a new one. `US-05a` (S04) and `US-05b` (S05) only show its state and call it. Nothing shows for the household yet: no screen uses it, and staging has no companion before `INF-7`.

## 2. Acceptance criteria (copied)
- **07 §5 row 6:** "receive (create, poll every 2 s, check each account, match by server and user name, keep the ticked ones in one go without activating each) and send (the ticked saved accounts, or a new one after `ONB-06`)"
- **US-05 AC2:** "I tick one, several or all of them (20 at most), enter the code and send. An expired, disabled or refused account can't be ticked. … the phone runs `ONB-06` on them [new details] first"
- **US-05 AC3:** "Given a received account has the same server and the same user name as an account saved on the TV, then keeping it **updates** that account in place: its name, place, favourites, progress and language choices stay, and no copy is added. If its check fails or gets no answer, the saved account stays as it was."
- **US-05 AC7:** "If the companion stops answering while a handoff screen is open, that screen says so … On the phone, a send that got no answer never says that nothing was sent"
- **US-05 AC9:** "the TV shows one row per account and checks each one with its provider (`ONB-06`, 10 s, never retried). … Active accounts are ticked; an expired, disabled or refused one can't be kept and says why; a new one whose provider didn't answer can be ticked by hand. … **Nothing is saved before that press**"
- **US-05 AC10:** "Given a received account is new and **its check answered Active**, and the TV has a saved account on the same server that is expired, disabled or refused, or has under 6 h left, then its row offers **Replace “‹nickname›” with this account**, not ticked. … A saved account that a received account matches (AC3) is never offered, and each saved account is offered on one row only: the first such new account, in the phone's order."
- **US-05 AC11:** "The account in use stays the same; if there was none, or it is **still out after the ticked accounts are saved**, the first account kept as Active is used."
- **03 §6.2:** opening a code and sending have 10 s and are never retried; a poll has 5 s; after 3 failed polls in a row the TV says the helper isn't responding.
- **Task:** nothing logged with a credential; the poll token stays in memory; nothing saved is removed.

## 3. Contracts and types
- **Frozen, used as is:** `HandoffSession`, `HttpRequest`, `HttpResponse`, `SecretStore`, `Clock`, `Logger` (ports); `HANDOFF_CODE_EXPIRED`, `HANDOFF_RATE_LIMITED`, `COMPANION_UNAVAILABLE`, ops `receive-handoff`, `send-handoff` (domain).
- **Contract change needed, not made here** (own shapes meanwhile, in `envelope.ts` and `calls.ts`): `CORE-01c`'s version 2 envelope (`HandoffEnvelope` in the port and its schema are still version 1), and `'PUT'` in `HttpRequest.method`.
- **L3's own, new** (`@salon/core/app`, folder `handoff/`):
  - `createHandoffCalls({ http, baseUrl }): HandoffCalls { open, poll, send }`: the three requests and what each refusal means. Any `HttpTransport` fits `http`.
  - `createHandoffService({ calls, accounts, session, account, secrets, clock, log }): HandoffService { receive(), send(code, ids), sendNew(code, account, signal?) }`.
  - `HandoffReceiver { state, secondsLeft, newCode, retry, tick, tickAll, tickOffer, checkAgain, keep, dispose }`. `state.phase`: `opening`, `waiting` (the code), `expired`, `unavailable`, `unreadable`, `received` (`accounts: ReceivedAccount[]`, `counts`, `saving`). A row holds a masked nickname and server, `result`, `updates`, `canKeep`, `ticked`, `offer`; never a credential.
  - `SendOutcome`: `sent` with its count, or `failed` with `why`: `code` (404, 410), `limited` (429), `refused` (another refusal, 503, no companion: nothing was sent), `unsure` (no answer, 500, 502, 504), `check`, `accounts`, `too-many`.
- **L3's own, `AccountService`:** `keepAll(AccountToKeep[]): KeptAccounts`, `save` and `replace` for several without activating each, then at most one activation; `outReason(view)`: `expired`, `disabled`, `refused` or null, also for S05's rows that can't be ticked.

| Companion's answer | TV | Phone |
|---|---|---|
| 404 `unknown-code`, 410 | `expired` | `code` |
| 429 | n/a | `limited` |
| 404 of Caddy, 4xx, 503 | `unavailable` | `refused` |
| None, 500, 502, 504 | `unavailable` after 3 polls (at once for `open`) | `unsure` |
| 200 this build can't read | `unreadable`, nothing kept | n/a |

## 4. Doc sections that apply
ADR-0012 §1, §3, §6–§11; 03 §4.7 (the flow), §6.2 (timeouts), §6.6 (logs); 05 §4.3.1 (S04: rows, ticks, words), §4.3.2 (S05: problems); ADR-0020 §1.5 (what "out" means).

## 5. Files and lane
- **May write:** `packages/core/src/app/handoff/**` (new), `packages/core/src/app/accounts/{account-service,rules,types,index}.ts` and its specs, `packages/core/src/app/index.ts`, this brief.
- **New in L4 (BE-2 may write):** `server/companion/src/modules/handoff-service.test.ts`, both sides against the real companion.
- **Must not touch:** the frozen contracts; `core/app/companion` (CORE-12's client keeps refusing handoff calls until `CORE-01c`); `packages/ui`, `apps/web` (`US-05a`, `US-05b`); docs/03, 05, 07.

## 6. Dependencies
CORE-11a (accounts), CORE-12, CMP-02 (#46) are merged. `CORE-01c` isn't: see §3.

## 7. Test plan
- **Unit (`core`, a clock moved by hand):** `calls.test.ts` the requests, each status, bodies cut or of another shape; `receive.test.ts` the 2 s polls one at a time, the last one at 10 min, stop on expiry, `newCode` and `dispose`, 3 failures and the way back, the rows (checks 4 at once, one per server, every result), the match, the offers, Keep and what fails in it, no credential in state or logs; `send.test.ts` saved and new accounts, each problem, privacy; `account-service.test.ts` `keepAll`.
- **With the real companion (`server`):** two accounts from phone to TV, read once, the code dead after; 20 accounts; five wrong codes then `limited`; no account in either side's logs.
- **E2E, device checks:** with `US-05a` and `US-05b`.

## 8. Budgets
The handoff goes in the lazy chunks of `US-05a` and `US-05b`. Only `keepAll` is in the first download, with `AccountService`: +0.4 KB, 138.1 of 150 KB gzip. Requests: one poll every 2 s while S04 is open, at most 300; one check per account, 4 at once.

## 9. Privacy and safety notes
Credentials pass through on both sides: received accounts and the poll token stay in the receiver's closure until Keep, `newCode` or `dispose`; saved secrets are read for one call. Logs carry counts and codes. Every received or sent draft goes through `AccountService.draft`, so the logger masks its values too. At risk: non-negotiables 2, 7 and 12. No new host: same origin, `/api/v1`.

## 10. Out of scope
S04, S05, the QR code and their words (`US-05a`, `US-05b`); wiring in `apps/web`; encryption (AC8); `CORE-01c`.

## 11. Open points
1. **TL:** the task has the phone check each saved account first; ADR-0012 §7 as amended and 05 §4.3.2 say the TV does ("The phone sends no check of its own"). The ADR is followed: a saved account gets the form's checks only, a new one is checked with its provider.
2. **TL:** the 10 minutes count on the TV's monotonic clock from the request; `expiresAt` is ignored, because a TV's clock is often wrong.
3. **TL:** with no account in use and none kept as Active, the first one kept is opened, as `save` does today. A provider word Salon doesn't know leaves the row unticked but tickable, with no offer. One unreadable account makes the whole list `unreadable`.
4. **PO:** 05 has no words for `accounts` (a saved account's credentials are gone) and `too-many` (over 20), nor for `KeepOutcome.replaced`, counted apart from `saved` and `updated`.
5. **US-05a:** `dispose()` when S04 closes. After the browser deleted Salon's data, `apps/web`'s own save clears the leftovers; Keep doesn't, so S04 must do it first.
6. **UNVERIFIED:** nothing tried on a device or on staging.
