# CHORE-BUDGET-3: Room in the first download

| | |
|---|---|
| Release / milestone | v0.2, after `CMP-08` and `UI-22` (room for what comes next) |
| Priority, size, lane | M; M; L1 Toolchain with L3 (`core/app/accounts`) and L5 (`apps/web`). Reviewer: a different agent. No design PR |
| Written, status | the author for the orchestrator, 2027-01-02. In review |

The CSS limit of 2026-12-25 (#201) is named `CHORE-BUDGET-3` too, in 02, 04, 07 and `UI-13b`'s brief. It had no brief of its own; this one is about the JavaScript only.

## 1. Goal
The first download (the page's JavaScript before the first screen, with the data worker) is at 149.0 of its 150 KB. 6 KB or more are to be free, so 144 or less, with no change that a person can see. The limit stays.

## 2. Acceptance criteria
1. `pnpm build:check` prints 144.0 KB or less for the first download. No limit moves, and no lazy chunk comes near its own.
2. Before the first screen the page asks for the files it asked for before, and no more. What a press needs is there before the press.
3. No existing test changes, but for the path of a module that moved.
4. The gate refuses each cut's return.

## 3. Contracts and types
None changes. `AccountServices` (`core/app`, not a port) gains `loadChanges(): Promise<void>`, which never rejects.

## 4. What was done
Bytes, gzip level 9, as the gate counts them. Each line is a build with those above it.

| First download | Bytes | Cut |
|---|---|---|
| `main`, dc24fe24 | 149,029 | |
| 1. The files' names without their hash | 146,538 | 2,491 |
| 2. The login form's check and Save, and the session of a browser that keeps nothing | 144,975 | 1,563 |
| 3. The page's `fetch` transport | 144,096 | 879 |
| 4. The changes of the saved accounts | 142,913 | 1,183 |
| The whole, built by `pnpm build` | **142,919** | **6,110** |

1. Vite writes the name of every lazy file into the entry, about 230, and gzip can't shorten a hash. The web's files live under `/r/<buildId>/`, and a `buildId` is never used again (ADR-0009), so the hash said nothing more. The Android app keeps it: every version serves its files at one address, for ever.
2. `login-check.ts` and `page-session.ts` leave `session.ts` and go with the reader of pasted logins, which both forms already ask for as they open (`login-parts`). Only a device whose browser keeps no data waits for it at the start: one more request there.
3. Only the companion's calls use the page's transport, and the first is made after the first paint (`CORE-12`). Its file comes with that first call.
4. `account-service.ts` keeps what a form asks at once (`draft`, `hostChange`) and the queue. `account-changes.ts` has the check, save, replace, rename, remove and clear, and is loaded once the first screen has painted. A change that waits for it keeps its place in the queue. If it doesn't load, the change fails for its own operation before it has touched anything, and the next one asks again.

**The lazy chunks** became lighter with their names, by up to 1.4 KB (Live TV 59.2 → 58.1, films and series 57.1 → 56.2 and 57.5 → 56.6). `paste-reader` (3.6 KB) is now `login-parts` (5.6). New: `account-changes` (2.1), `fetch-transport` (1.4).

**The gate:** `LAZY_PARTS` names the four modules, each by a text of its own; `inWorkerToo` is for the transport, which the data worker has too; a file name with a hash is refused.

## 5. Tried and left

| What | Gain | Why it stays |
|---|---|---|
| The playback controller and its parts | about 15 KB | The controller is made before the focus engine, which must not see a key first (03 §3.4.10). A design of its own |
| The worker's search among the lists it keeps | about 2.6 KB | Would be a second `importScripts` part with a copy of `core/domain` in it: `AppFailure` would be two classes |
| Diagnostics' storage | 0.5 to 2 KB | It writes within a second of every start, and an error at once: a later part would lose a crash |
| Opening a stream in another app | 0.8 KB | The browser asks for the press itself: no wait may come between |
| First-download files taken out of the preload lists | 97 bytes | A plugin for nothing |
| The focus lists, the finder's limits, the item of a record, each in its own file | 170 and 190 bytes | One more small file each on the first screens |
| Numbers for names | about 0.6 KB | Nobody could read a list of requests |

## 6. Test plan
- **Unit:** the part that doesn't load, and then does (`account-changes.test.ts`, `page-transport.test.ts`); several accounts in one go never reject; the presses' order; `loadChanges` after the first paint (`app.test.ts`); the gate's two rules (`check-budgets.test.ts`).
- **By hand,** the test build with the companion and the mock provider: section 8.

## 7. Budgets, privacy, out of scope
First download ≤ 150 KB, a lazy chunk ≤ 60 KB. Credentials go where they went: a draft's are masked in the log before anything is sent or said, and a part that fails to load gives a code, never its address. Out of scope: films and series (`UI-22`), Salon's own sources, the Android player, `server/`, another limit.
