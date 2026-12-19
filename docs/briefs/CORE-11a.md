# CORE-11a: `SessionService` and `AccountService`

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.2 core and accounts; 07 §4.2 row 33) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (BE-1, whose `DataClient` and runtime it calls; or FE-2, whose US-04, US-06, US-09 screens use it); the TL for the open points |
| Design PR first? | no: the services' shapes are 03 §3.4.4's, and every port they use is frozen (CORE-01) |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-09 (no TL brief existed); review: TL |
| Status | In review (PR #54) |

## 1. Goal
Saved accounts for real: the app keeps several accounts with their secrets apart, opens the active one's session, switches in one call, replaces an expiring trial in place, and knows each account's status and countdown without breaking the one-login-per-30 s rule. US-04, US-06, US-07, US-08, US-09 and US-50 build on it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 33:** "`SessionService` (active account; status refresh, which paces account checks to at most once per 30 s with the classifier's `'play-refused'` bypass, moved here from `CORE-06`, and makes no `'timer'` checks while a stream plays, OD-08 G0-14; clock offset; countdown) and `AccountService` (validate, save, rename, delete, replace in place, host-change rule)" (ACC-01 to ACC-04, ACC-15, NOTIF-01, ONB-06).
- **US-04 AC3:** "Given the status is Expired, Banned or Disabled, then a specific message shows […] and the account isn't saved." **AC4:** "An account saved this way [Save anyway] is checked again the next time it's used."
- **US-06 AC3:** "I can rename and delete an account. Deleting […] doesn't delete the library, because the library is keyed by host (`LIB-05`)." **AC4:** "each account's status is refreshed at most **once every 30 s** (`PERF-09`)."
- **US-07 AC2:** "Given something is playing, when I switch, then playback stops and the connection is released **before** the switch (`PLY-27`)." **AC3:** "Given the account I switch to is expired or unreachable, then the switch still happens".
- **US-08 AC1:** "the nickname, the account's place in the list and whether it's active all stay the same, and the old credentials are deleted." **AC2:** same host: the library stays. **AC3:** different host: "**Save as a new account** (the default) and **Replace anyway**". **AC4:** "Given the new credentials fail the check, then the old credentials are kept, unchanged."
- **US-09 AC1:** chip within 7 days, amber under 6 h, red under 1 h. **AC2:** `exp_date` null: "No expiry". **AC3:** "The countdown corrects for a wrong device clock […] within ±1 min of the truth." **AC5:** "the expired state shows at the next play or at the next status refresh (at least every 30 min)."
- **US-10 AC1:** credentials only in this device's storage; **AC3:** "Remove all accounts from this device".
- **US-55 AC4:** "the account check at most once every 30 s per account"; "a failed login is never retried automatically".
- **03 §4.2:** replace in place: "the new secrets first, then the account record; if the record write fails, the old secrets are put back". **03 §4.9:** stop playback → `closeSession(old)` → `openSession(new)` with secrets from the SecretStore → status check in the background.
- **OD-08 (G0-14):** "No `'timer'` account checks while a stream plays; `'play-refused'` and `'user'` checks still run".
- **Checks** (orchestrator's task): CORE-10's `CatalogueService` follows `SessionService.active` (WSK-01's root store keeps working); deleting an account that isn't active clears its catalogue cache without a contract change (CORE-07c open point 1); unit tests with fakes; core coverage floor (85 % lines, 80 % branches for `app`) or better.

## 3. Contracts and types
- **Frozen, used as is:** `DataClient` (`openSession`, `closeSession`, `checkDraft`, `checkAccount`, `catalogue(id).clear`), `OpenSessionRequest`; `SecretStore`, `Db`, `Clock`, `Logger`, `ReadableStore`, `PlaybackController` (`state`, `stop`), `PlaybackState`, `SourceCapabilities`; `Account`, `AccountStatus`, `AccountState`, `SourceSecrets`, `AccountId`, `SourceKey`, `LibraryKey`, `FieldError`, `Result`, `AppFailure`; codes `ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED`, `STORAGE_LOST`, `UNKNOWN`; ops `start`, `check-account`, `save-account`, `replace-account`, `switch-account`, `rename-account`, `remove-account`, `remove-all-accounts`. `LibraryRepository` has no account methods, so the `accounts` store of `salon-library` (CORE-08) is read and written over the `Db` port here. No contract change.
- **New in `core/app/accounts` (L3, not contracts), exported from `@salon/core/app`:** `createAccountServices(deps: AccountServicesDeps) → { session: SessionService; accounts: AccountService }`, deps `{ data, db, secrets, playback: Pick<PlaybackController, 'state' | 'stop'>, clock, log, randomBytes, canary?, setSecrets?, sources? }`; `SessionService` (`accounts`, `active`, `start`, `activate`, `refreshStatus(id, 'start' | 'timer' | 'play-refused' | 'user')`, `dispose`); `AccountService` (`draft(sourceType, form)`, `validate(draft, signal?)`, `save(draft, status, nickname)`, `hostChange(id, draft)`, `replace(id, draft, { keepLibrary })`, `rename`, `remove`, `removeAll`); `AccountView` (nickname, `maskedHost`, order, `isActive`, status, `countdown`, `checkError`, `checking`), `ActiveSession` (an `AccountView` with `libraryKey` and the source's capabilities; it is CORE-10's `ActiveAccount`), `Countdown` (`band`, `minutesLeft`), `ExpiryBand` (`never`, `unknown`, `later`, `week`, `warning`, `danger`, `expired`), `AccountDraft` (`{ sourceType, config, secrets }`), `HostChange`, `AccountSource` and `xtreamAccountSource` (the pure half of the Xtream source only); `UNCHECKED` ("Save anyway"'s status), `countdownOf`, `maskHost`, `STATUS_MIN_INTERVAL_MS` (30 s), `STATUS_REFRESH_MS` (30 min).

## 4. Doc sections that apply
03 §3.4.4 (the two services), §4.1 (start-up), §4.2 (login, replace in place), §4.9 (switching), §5.1–§5.3 (scopes, `Account`, `accounts` store), §5.6, §6.2 (status refresh row), §6.3 (the classifier's check); ADR-0007 §6; UX §1 ("`http://pro•••:8080`"), §2.3 (status recipes), §4.4 (switcher, manager); CORE-07c §11.1, CORE-08 §11.3, CORE-10.

## 5. Files and lane
- **May write:** `packages/core/src/app/accounts/**` (new), one export line in `packages/core/src/app/index.ts`, this brief.
- **Must not touch:** the frozen contracts; `core/data`, `core/worker`, `core/rpc` (L2); `core/app/playback` (L7); `apps/web` (WSK-01's root keeps its own store: `createCatalogueService` takes `SessionService.active` as it is, so the root's swap is one line when the screens that use saved accounts arrive); docs/07.

## 6. Dependencies
CORE-07c (`DataClient`), CORE-08 (`salon-library`, the web `SecretStore`, the canary's `noteAccounts`), CORE-10, PLY-01a: merged. PLY-01b's classifier calls `refreshStatus(id, 'play-refused')`.

## 7. Test plan
- **Unit (Node, `core`):** a fake `DataClient` answered by hand, the real `salon-library` on the in-memory `StorageFactory` with CORE-08's `SecretStore`, a fake playback (`state` store, `stop`), the test clock, a recording logger. Pacing (30 s, shared in-flight check, one `'play-refused'` bypass per window, a failure replayed, `'timer'` skipped while a stream plays and run when it stops, the 30 min timer); the countdown (bands, clock offset, a device clock that jumps, minute ticks); start-up; switching (order: stop, close, open; flags kept; failures); save, validate, replace (same host, host change, `keepLibrary`, failed check, rollback of the secrets), rename, remove (active and not, the cache cleared through a short session), remove all; `CatalogueService` over `SessionService.active` across a switch; storage inspection of the `accounts` store.
- **E2E, device checks:** none here; the owner's staging test sees it once the screens (US-04, US-06) and the root use it.

## 8. Budgets
A few KB in the first JS once the root wires it (main thread). Account checks: at most one per 30 s per account, plus one classifier bypass in that window.

## 9. Privacy and safety notes
Secrets pass from a draft to the `SecretStore` and the data runtime only; account records and views hold none (storage inspection); every saved account's and every typed draft's credentials go to the logger's `setSecrets`. Logs carry codes and ops only, never a nickname, host or URL. Rules 4 (one stream: playback stops before a switch, a replace or a removal of the active account), 6 (`AbortController` only), 12.

## 10. Out of scope
The screens (US-02, US-04, US-06, US-07, US-08, US-09, US-50) and their banner rules (dismiss); smart paste and the address clean-up (WSK-01's root, US-03); the root's wiring (`apps/web`); account order changes; v0.2 handoff and `indexRef` builds.

## 11. Open points
1. TL: clearing a non-active account's cache opens a short session with its stored secrets (`openSession` sends nothing), clears, and closes it. With no secrets left the cache is left to the LRU budget (US-55 AC5) and a warning is logged.
2. TL: `replace` checks the draft itself unless the same draft object passed `validate` (no second login); on a host change it also clears the account's cache (another server's catalogue); `keepLibrary: true` on a host change is A5's "Later" option, which v0.1's UI doesn't offer (US-08 AC3).
3. TL: the `'play-refused'` bypass is one per 30 s window (03 §6.3 "bypasses the 30 s throttle once"): a burst of failing zaps sends at most two checks per 30 s. A paced call gets the last answer again, a failure included.
4. TL: after `AUTH_REFUSED` the 30 min timer stops for that account (US-55 AC4: providers block repeated failed logins); a `user`, `start` or `play-refused` check, or a replace, starts it again. A `timer` check skipped while a stream plays runs once playback stops.
5. PO: deleting the active account leaves no active account (the UI picks the next one); `save` activates the new account (03 §4.2) and rejects with op `switch-account` if only that part fails.
6. FE-1: the root keeps WSK-01's own store for now; wiring the services needs `openLibraryDb`, `createLibrarySecretStore` and the controller before the services (the classifier reaches `refreshStatus` through a closure), then `createCatalogueService({ active: session.active })`.
7. UNVERIFIED: the countdown on a TV whose clock moves after start (NTP): a check made in this page counts from the monotonic clock, so it holds; a status read back from storage uses the stored offset until the next check.
