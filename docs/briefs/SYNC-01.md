# SYNC-01: One library for the home's screens

| | |
|---|---|
| Release / milestone | Feature 4 of OD-33, part 1, first delivery: rows 1 to 4 of [ADR-0025](../adr/0025-salon-anywhere.md) §9 |
| Priority, size | S; L, in seven small pull requests (§5), about 10 agent-days (UNVERIFIED) |
| Lane, author | TL (contract); L4 (BE-1, BE-2); L1 (the server's step); L2, L3, L7; L5, L6 for the screens |
| Reviewer | A different agent for each; the TL for the contract; the security reviewer for PR 2 to 5 |
| Design PR first? | The design is ADR-0025, part 1. The pictures of PR 7 are shown to the owner before it is built |
| Brief written by, date | The architect, 2027-01-02 |
| Status | **Written, not started.** Nothing is built before the orchestrator says so: the actors' pages (`UI-23`) come first |

## 1. Goal
The same favourites, places and choices on every screen that has the Android app: phones, tablets, the TV. **No browser joins in part 1,** whatever the device: they work as today. A new screen is let in once, by a code. **No login is stored on the server, and nothing is opened to the internet.** Each device keeps its whole copy and works as today when the server is off.

## 2. Acceptance criteria
Checks, each a test of its own name. The story (US-76) is written from them in PR 1.

*Letting a device in, and out*
- **A1** A new device shows a 6-digit code, good for 10 minutes and once. A phone or a tablet that is in types it, sees the new device's name and kind and "approve only a device that you have in front of you", and approves. **A TV can't approve:** the server refuses it, whatever the page shows.
- **A2** The key (256 random bits) goes once, to the holder of the poll token, never to whoever has the 6 digits. The server keeps its SHA-256 only. It works, and approves, at the home's own entrance only.
- **A3** Remove ends a key at once, and offers those that this device let in. 180 days without use end a key too. **No answer of a server ever empties a device.**
- **A3b** **A 404 to the proof isn't "removed":** a stranger's machine gives it too. The app says that it doesn't recognise the server at this address, keeps its own copy, sends nothing, and never offers by itself to join again. A person joins again in Settings → Devices, where it says "only at home"; the old key stays until a new one has come.
- **A4** The first device: a command on the server takes the code that it shows. Staging and production each have their own, and neither's user can use the other's.
- **A5** Limits: 4 open codes in all; from one address, 10 asks an hour and 5 wrong codes a minute; a request with a valid key isn't counted in those two (the 300 a minute stay for everybody). The name that a device gives itself is short, and shown as plain text. No code, key, question or device's name in a log.

*The proof*
- **B1** Before the app sends its key or a record to an `http` address, the server answers a random question with its HMAC. A wrong answer, a redirect, no answer or a 404: nothing was sent but the device's ID and the question, and the app goes on alone.
- **B2** Asked again each time the app is shown or its network changes. An exchange under way when that happens is cut.
- **B3** The key stays on Android's side, in the Keystore. The page has it once, when it arrives, and keeps no copy. **The app itself makes the question,** fresh each time and used once, and checks the answer: the page never hands it a question with its answer. It refuses to add the key for another address, after a redirect, or without a right answer since B2's last event.
- **B4** **No browser joins,** whatever the device: it has no proof, since its page comes from the address itself. Its pages show nothing of this, and the server refuses a code to a request with an `Origin`, which every browser sends with a `POST` and the app doesn't.

*The library*
- **C1** Two devices change one record: the last change wins, whole, by the device's time, corrected by its clock's difference with the server's and never later than the server's own; at one same time, the device's ID decides. Tests: a TV an hour ahead, a phone back after a month.
- **C2** Only a removal removes. An empty, an older or another server (another number) deletes nothing: the device joins again (A3b) and brings what it has, with what it removed since its first joining.
- **C3** A first joining brings what the device has, not what it removed before; later removals count for all. A removal not sent yet isn't pruned at 90 days; the server keeps its marks for good. A device back after a year is approved anew (its key has ended), gets every removal, and brings back none.
- **C4** An exchange cut at any byte, then asked again, gives the same library as one that wasn't. Pages: 200 records, 256 KB.
- **C5** Shared: favourites, places, hidden categories, languages, tracks, and the settings that Export carries. **Not shared:** accounts, logins, the last channel, `showAdult` (a child's tablet keeps its own), what a device can play.
- **C5b** **A picture's address can hold a login.** A record goes through the check that an export makes (`backup-pictures.ts`) before it is sent. A test sends one with the user name and the password in it, plain and encoded: the picture is gone, the record arrives.
- **C6** Before a joining, in words: one library for everyone, each sees what the others watch, and it can't be taken apart again. Yes or no.
- **C7** In the file, a provider's address, a title or a name is found nowhere by a search of its bytes. A record moved to another name or date doesn't open.
- **C8** Without the key file, or with the switch off: `features.sync` is false, and no screen shows anything new.
- **C9** **A joining doesn't wait for index builds.** It begins at once: the build under way goes on beside it, and the next one begins after it. Joinings go one after another, and one that sends nothing for 10 s loses its turn. A device waits a minute at most, then says: "The home's server is busy. Your list is safe on this device; Salon will try again." Joinings hold the builds back for 2 minutes at most.

## 3. Contracts and types
**Proposed in PR 1,** a contract PR (TL, one agent of each lane); names may change there, the rules may not.
```ts
// core/ports/companion.ts; `features.sync` exists. The key goes in a header, `X-Salon-Key`, never in an address.
POST   /api/v1/devices/codes            { name, kind: 'tv' | 'touch' } -> { code, pollToken, expiresAt }
GET    /api/v1/devices/codes/<code>     // X-Poll-Token: waiting, or once { deviceId, key }. X-Salon-Key: who asks
POST   /api/v1/devices/codes/<code>/approve
POST   /api/v1/devices/proof            { deviceId, question } -> { answer }   // unknown or removed: one same 404
GET    /api/v1/devices                  DELETE /api/v1/devices/<deviceId>
POST   /api/v1/sync  { library: string | null, cursor, now, records: SyncRecord[] }
                  -> { library, cursor, now, records: SyncRecord[], more: boolean }   // a second one at once: 503, Retry-After
interface SyncRecord { store: SyncStore; key: string; at: number; removed?: true; body?: unknown }   // checked by the backup's schemas
```
- **The answer:** `HMAC-SHA-256(SHA-256(key), 'salon-home-1|' + deviceId + '|' + question)`, a question of 32 random bytes. PR 1 says in which form each part goes in, with one worked example that both sides test.
- **The bridge, protocol 3** (`core/ports/native.ts`): give the app the key with its address, forget it, "prove this server" (the app asks and checks by itself), and a mark on a request, "add the key". The HMAC is Android's own (`Mac`): no library, no cryptography in the page.
- **The file:** `/var/lib/salon/<instance>/sync/`; the key file `/etc/salon/secrets/<instance>/library.key`, 32 random bytes. From it, one key for names (HMAC) and one for seals (AES-256-GCM, a random nonce each time; store, name, date and mark bound in).
- **On a device:** new stores only (`library-db.ts`: "what can't be lost goes in a new store").

## 4. Doc sections that apply
ADR-0025 §2 (without its part 2), §3 "The proof", §4, §5, §9's notes for rows 2 and 3; ADR-0011 §6; ADR-0007 §5; ADR-0010 §3; ADR-0012 §6 (the handoff's code, whose limits are reused); ADR-0021 §3; 06 §3.6, §6.1, §8.5; 03 §5.2, §5.5.

## 5. The pull requests
| PR | What | Lane | Tests | What the owner sees |
|---|---|---|---|---|
| **1** | The contract, its schemas, the story, the mock's answers | TL | Specs that the mock and the server both pass | Nothing |
| **2** | Devices: codes, keys, the proof, the command | L4 | A1 to A5, B4 | Nothing |
| **3** | The sealed file and the exchange; the benchmark with a joining beside a build | L4 | C1 to C4, C7, C9, §8 | Nothing |
| **4** | The server's step `E4`: key files, folders, the nightly backup without them, the command | L1 | A dry run; the archive holds neither | Nothing |
| **5** | The app: the key in the Keystore, the proof | L7, L2 | B1 to B3, against a false server | Nothing |
| **6** | The device's service: joining, exchange, removals in `backup-merge.ts`, the clock | L3, L2 | A3b, C1 to C5b, C9 | Nothing |
| **7** | The screens: Devices, the code, approve, remove, the words before joining | L6, L5 | A1, A3, A3b, B4, C6, C8, C9 | **Everything above, to test** |

2 and 3, then 5 and 6, can go beside each other. 4 after 2 and 3 are merged: staging has no library before it.

## 6. Dependencies
`UI-23` delivered. **Production's first promote** (`GZ-09`, then `REL-05`): the household's library is production's, which has no companion yet. No new dependency, no change of a firewall.

## 7. Files
L4: `server/companion/src/modules/{devices,sync}`. L1: `infra/runbook/v0.2/E4-library.sh`, `infra/runbook/lib.sh` (`BACKUP_LEFT_OUT`), `infra/ct/salon`. L3: `core/app/sync`, `core/app/library/backup-merge.ts`. L7: `apps/android`, `packages/platform-android`. L6: `ui/features/devices`, `settings`. **Must not touch:** the handoff's wire, the index builds (but PR 3 may hold the next one while a joining runs, C9), the player, `SourceSecrets`.

**The command** runs as the instance's own user, through one more `sudo` rule for `deploy`. It takes no argument and reads the code from its standard input, since `sudo` logs arguments; the rule forbids them. `E2` checks for exactly two rules, so it changes with `E4`. It gives `deploy` nothing new: who installs a version can already have everything opened (ADR-0025 §4). It leaves the code in a file that only that user can write, read once and deleted, not on a route: the two instances share the loopback.

## 8. Test plan and budgets
Two real companions, and three devices that ask as the app does, by its bridge and without an `Origin` (three browser pages would be refused, B4); the mock provider, made-up names. A false server that answers all it can. Every check of §2 in the app on the emulator; the shared code keeps Chromium 79.

| What | Limit | Here |
|---|---|---|
| The companion (ADR-0011 §6) | 15 MB above the rest; a build alone 300 | A build takes 292 on a busy machine, in a thread with a heap of its own. At most one build and one exchange at the same moment: 315 on staging, 415 in production with the indexes. The key is checked before the body is read; a second exchange is refused, never queued |
| First download, JS | 150 KB (144.3 on 2027-01-02) | Nothing of it in the web version; in the app a part of its own, loaded after the first screen |
| An exchange, 200 records | 100 ms at P95 on the server (UNVERIFIED; 12 to 49 on a laptop) | Never while a list is scrolled |

## 9. Privacy and safety
On the LAN everything travels in clear: who listens on the home's Wi-Fi reads the favourites and can take a key that works at home only. Titles and providers' addresses are in the library: never in a log, an error or a name of a file. Most at risk: AGENTS.md rules 2, 6, 9 and 12. Staging: the QA accounts only.

## 10. Out of scope
Logins on the server, the weekly copy, the sheet (rows 5 and 6). **Anything of part 2, which isn't agreed:** a public address, `https`, a relay, the way of an account, browsers. Who is watching what, profiles, one list for each person.

## 11. What the owner does, and when
One at a time; the orchestrator asks. **The first four are this delivery's.**

| # | What | When | Time |
|---|---|---|---|
| 1 | Looks at the pictures of the two screens, yes or no | Before PR 7 is built | 5 min |
| 2 | **The one administrator step on the server:** says yes to a window; the orchestrator runs `E4` in it, for staging and production. Nothing to type. The old test page can go in the same window (`GZ-09`) | PR 2 and 3 merged, before the first test | 20 min |
| 3 | Tests on "Salon staging", with the test accounts: reads the first code to the orchestrator, then approves the TV from the phone | PR 7 on staging | 30 min |
| 4 | Says yes to production's first version, then joins each screen with "Salon": **the last moment to say no to one list for all** | After 3 | 30 min |
| 5 | **The passphrases** on the two keys of the laptop, typed by the owner alone, never told to an agent. From then on, one unlock after each start of the laptop, or nothing can be delivered | Before the next delivery (row 5) starts on the server; earlier is welcome | 10 min |
| 6 | **The printed sheet:** prints it, puts it away elsewhere, never beside the server, and tells a second person where it is | Row 5, the day of the first weekly copy | 15 min |
| 7 | Says that 5 and 6 are done: only then may a login be stored | Before row 6 | 1 min |

**Open, for the TL in PR 1:** a device that isn't to bring its own list (a child's tablet, one used for tests): "take the home's list only" as a second answer in C6? **For the designer:** two codes of 6 digits on a TV, this one and the accounts', must not be taken for each other.
