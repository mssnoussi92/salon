# WSK-02: The saved account (no login after a reload)

| | |
|---|---|
| Release / milestone | v0.1 M1 (a small follow-up of WSK-01 the owner asked for after the 2026-12-10 staging test; no 07 row) |
| Priority, size | E; S |
| Lane, author | L5 Shell, focus, design system (the composition root and the skeleton feature); FE-1 |
| Reviewer | A different agent (BE-2, whose CORE-08 and CORE-11a it wires; or PLT, whose `createWebPlatform()` line it writes ahead); the TL for the open points |
| Design PR first? | no: it wires merged services (CORE-08, CORE-11a) into WSK-01's root and login |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-10, from the orchestrator's task and the owner's priorities; review: TL |
| Status | In review (PR #57) |

## 1. Goal
The owner's third priority after the WSK-01 test: the account is **saved**, so a reload opens Home instead of asking again. WSK-01's in-memory account store gives way to CORE-11a's `SessionService` and `AccountService` over CORE-08's `salon-library` and web `SecretStore`, and the root takes on CORE-08's start-up duties.

## 2. Acceptance criteria (the orchestrator's task, as checks)
- **Order (CORE-11a §11.6):** open `salon-library`, build the `SecretStore` and the `LibraryRepository`, create the `PlaybackController`, then `createAccountServices`; the `CatalogueService` follows `session.active`.
- **Track memory (PLY-01f's follow-up for the root):** the `LibraryRepository` is the track policy's `memory`, so a track pick is remembered per item; none when the library doesn't open.
- **CORE-08 start-up duties:** `canary.check()` before the accounts are read; `repo.pruneTombstones()` once (in the background); `evictCache` wired to the data runtime's catalogue `clear`; `canary.noteAccounts` through CORE-11a (`deps.canary`).
- **Login saves:** after a successful check the skeleton login saves the account (`AccountService.save`, which makes it active) and opens Home.
- **Start:** a saved active account goes straight to Home, with the short status check in the background as `SessionService` paces it.
- **Sign out** removes the account, its secrets and its catalogue cache, and returns to the login.
- **Words:** the login's "details stay on this page only" line is replaced (en, fr); if storage was lost (the eviction canary), the login says so in plain words.
- **Storage inspection:** no user name, password or stream URL in library records; only in the `SecretStore` (CORE-08).
- **Tests:** happy-dom component tests, and a browser test (platform-web project) where a reload keeps the account. `pnpm build && pnpm build:check` green.
- **Inherited from 03 §6.4:** IndexedDB unavailable still works, without persistence: the login keeps WSK-01's page-only session and says why.

## 3. Contracts and types
- **Frozen, consumed as is:** `DataClient`, `SecretStore`, `Db`, `StorageFactory`, `PlaybackController`, `Logger`, `AppError`/`ErrorCode` (`STORAGE_LOST`, `STORAGE_FULL`), op ids. **No contract change.**
- **CORE-08 and CORE-11a (L3), used as is:** `openLibraryDb`, `createLibrarySecretStore`, `createInstallCanary` (`BootStorage` = `window.localStorage`), `createLibraryRepository` (`evictCache`, `pruneTombstones`), `createAccountServices` (`draft`, `validate`, `save`, `removeAll`; `start`, `active`, `accounts`, `dispose`).
- **FE-1's own, changed:** `SkeletonSession` gains `keeping: 'device' | 'page'` and `problem: ReadableStore<StartProblem | null>` (`'storage-lost' | 'not-opened'`); `RootSession` goes. `AppParts` gains `storage?` (a test's `StorageFactory`) and `createAccountServices?` (the order test); `Browser.window` gains `localStorage`.
- **Stored:** CORE-08's `salon-library` v1 and `salon.boot`; nothing new. A nickname is the host and the date (US-04 AC1's pre-fill), never a user name.

## 4. Doc sections that apply
03 §3.4.10 (root order), §4.1 (start-up), §4.2 (login, save), §6.4 (IndexedDB unavailable), §6.5 (canary, quota); CORE-08 brief §11.3 (marker-only loss repaired silently); CORE-11a brief §11.5, §11.6; PRD US-04 AC1 (nickname), US-10 AC1, AC3.

## 5. Files and lane
- **May write (L5):** `apps/web/src/**` (not `data-worker.ts`), `packages/ui/src/features/skeleton/**`, this brief.
- **Outside the lane, allowed by the task:** `createLibrarySecretStore` is PLT's `createWebPlatform()` line; that function doesn't exist yet, so the root calls it (listed in the PR).
- **Must not touch:** the frozen contracts, `core/**`, `platform-web/**`, docs/07.

## 6. Dependencies
CORE-08, CORE-11a, CORE-10, PLY-01a, PLY-01f, WSK-01: merged.

## 7. Test plan
- **Unit/component (happy-dom, `focus-ui`):** the accounts start (`apps/web/src/accounts.test.ts`) over CORE-07b's in-memory storage and a stand-in `DataClient`: a first start, a saved account opened at start, the canary's loss (and the marker-only loss repaired), secrets gone, a library that doesn't open; prune and `evictCache`; the `LibraryRepository` usable before the services (a track choice kept and read back; a write past the quota before them fails). The root: the controller's track policy writes a pick to `salon-library`. The saved session: save after the check, refused and expired accounts, invalid fields, a left screen, leftovers replaced, sign out, the redactor; storage inspection of every store. The root: the order (controller, services, focus engine), the login's words in both keeping modes and with the lost notice. The skeleton: the login shows `keeping` and `problem`.
- **Browser (Chromium, `platform-web`), `app.browser.test.ts`:** after WSK-01's smoke, the app stops and starts again (a reload): Home at once, Films loads with the stored secrets; the real IndexedDB holds the credentials in `secrets` only; Sign out empties the stores and the next start is the login. Databases renamed for the test, so other browser files can't race it.
- **Device checks (the owner):** a reload on the laptop, the Fold and the TVs opens Home; Sign out then reload opens the login.

## 8. Budgets
First JS ≤ 150 KB gzip (CORE-08 and CORE-11a: "a few KB" once wired); no new screen chunk. Start-up adds one library open, one readonly schema check, the canary's transaction and the accounts read before the first paint; no network before Home.

## 9. Privacy and safety notes
Credentials go from the form to the `SecretStore` and the data runtime only; account records hold `{ baseUrl }` and a nickname (host and date). Every saved and typed credential is given to the logger's redactor (account services' list merged with what the login read from a paste). Logs carry codes and ops. Rules at risk: 4 (a sign-out stops playback first: `removeAll`), 6 (`getRandomValues` and `localStorage` only), 12.

## 10. Out of scope
The check card, nickname field and account manager (US-04, US-06), the status banner and expiry chip (US-07, US-09), restoring the screen a reload left (the address bar stays write-only; the real screens' routes), US-53's reset, `createWebPlatform()` itself, hls.js (PLY-01d).

## 11. Open points
1. PO: the skeleton keeps one account. Sign out is US-10 AC3's "Remove all accounts from this device", and a login after a start that couldn't open the saved account replaces it.
2. TL: the marker-only loss (`salon.boot` gone, library intact) opens the saved account silently; the lost notice shows only when no account is left (CORE-08 §11.3).
3. UNVERIFIED: that the LG and CHiQ browsers keep `salon-library` across a power-off (G0-15 was never run, OD-08).
