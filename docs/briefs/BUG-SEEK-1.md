# BUG-SEEK-1: A far seek in a film opens the stream again at the new place

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch (owner's bug on staging, round 8) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT (listed edits in L2's mock provider and L6's player feature) |
| Reviewer | A different agent; the TL for DESIGN.md (T21) and the proposed contract change |
| Design PR first? | no: PLY-01b left the seam (`reopen`, DESIGN.md §7.3) |
| Brief written by, date | PLT for the orchestrator, 2026-12-11; review: TL |
| Status | In review (PR #86) |

## 1. Goal
The owner's bug (staging build 20261211-2201-6521528, a film from the real provider, the Fold 4 folded, Chrome, French): dragging the seek bar to the middle sometimes stops the film with "Cette vidéo ne démarre pas / Le flux n'a pas démarré…", and −10 s / +10 s sometimes do too. A seek outside what the `<video>` holds makes Chromium ask the provider for a new byte range on the 302's token URL; a provider that allows one connection, or whose tokens are short-lived, can refuse it. Now such a seek opens the stream again at the new place with a fresh token, under the lease; the player shows the seek bar's buffering marker meanwhile, and words for a stream that stopped rather than one that never started.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-11)
- **Reproduce:** a mock-provider scenario (one connection, 206 ranges, 302 tokens) where a second connection is refused or a token is short-lived, and a contract test seeking far beyond the buffer that fails on `main`.
- **Fix:** a seek outside the buffered ranges, and an error or a lasting stall within a few seconds after a seek, re-opens the stream: release and wait for `emptied`, `resolvePlayback` again (a fresh 302), load at the target, paused or playing as it was; the player shows its buffering state, never an error unless the retries fail. A seek inside the buffer stays a plain `currentTime` change. The lease is held throughout: never a second stream.
- **Input:** a touch or mouse drag commits exactly one seek; quick ±10 s presses coalesce into one (the 500 ms commit).
- **Words and Retry:** a failure after the first frame doesn't use the "didn't start" words but 05 §4.14.2's (the stream stopped / the connection was lost), in English and French; Retry restarts at the position the viewer was at or seeking to, never at 0.
- **Tests on the new scenario:** a far seek, a drag, five quick +10 s presses each end playing at the right position, and the mock never counts more than one connection; a failure after the first frame shows the new words and Retry resumes at the position.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlayerEngine` (no buffered ranges in it), `PlaybackController`, `PlaybackState`, `AppError`. **No contract change in this PR.**
- **L7's own:** `SeekInPlace { canSeekInPlace(sec): boolean }` (core/app/playback/types.ts), feature-checked on the engine: the html5 engine has it (its `<video>`'s buffered ranges); an engine without it seeks in place, as before. `PlaybackTimings.seekWatchMs` (5 000) and `seekStallMs` (3 000). Transition **T21** `starting → recovering`: a seek's reopen that gave no first frame goes to recovery's tries at the seek's place.
- **A seek during a seek's reopen** moves its place (before the load: the load goes there; after it: the first frame seeks there), `seekBy` counting from the place; other states that aren't `playing` still ignore seeks.
- **Contract change proposed (TL):** `PlayerEngine.canSeekInPlace?(sec: number): boolean` in core/ports/player.ts, so the check needs no feature test.
- **Mock (QA-02, L2):** `MockConfig.connectionsPer` (`stream` | `request`), `tokenLifeMs`, `mediaBytesPerSec`, `longFilm` (a 60-s `vod-long.mp4`, about 400 KB, made by `tools/make-test-media`).

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §4.2, §7, §7.3, §10; 05 §4.11.1 (the 500 ms commit), §4.11.6 (player states), §4.14.2 (words), §8.1 (SeekBar buffering marker); ADR-0005 §1.

## 5. Files and lane
- **L7:** `packages/core/src/app/playback/` (controller, types, transitions, DESIGN.md, specs, the fake engine), `packages/platform-web/src/engines/` (html5 engine and its tests).
- **Listed edits outside L7:** `packages/test-fixtures/mock-provider/` and `tools/make-test-media/` (L2: the scenario and the film); `packages/ui/src/features/player/` (L6: the buffering view, the words, Retry's position); `apps/web/src/` (a browser test of the whole player against the mock, if added).
- **Not touched:** `core/ports`, `core/domain`, `docs/07`.

## 6. Dependencies
PLY-01b (`reopen`, recovery, T10), PLY-01c (the html5 engine's release waits for `emptied`), QA-02 (the mock), US-42 (the player's seek head and its 500 ms commit).

## 7. Test plan
- **Node (core, fake clock):** a seek the engine holds stays in place; one it doesn't reopens at the target, paused or playing, one stream at a time, the head at the target throughout; an error or a 3-s stall within 5 s of a seek reopens; a reopen that fails goes to recovery at the target (T21), then `failed` with `phase: 'playing'`; Back during it keeps the target; the table's T21.
- **Browser (platform-web, Chromium, the mock):** the engine's `canSeekInPlace`; the provider refusing a far range on a spent token (the bug: fails on `main`); the controller's far seek, the drag's one seek and five +10 s presses on short-lived tokens and on one connection per request: playing at the target, no `recovering`, no refusal, `maxOpenConnections ≤ 1`.
- **happy-dom (ui):** a drag commits one seek; five quick +10 s presses commit one; the reopen shows the film's controls with the buffering marker, not "Starting…"; a failure after the first frame shows the new words (EN, FR); Retry starts at the position.
- **Owner (staging, the Fold 4 folded, Chrome):** see the PR.

## 8. Budgets
No dependency; a few hundred bytes of JS (measured in the PR).

## 9. Privacy and safety notes
No URL is kept or logged: the reopen resolves the original URL again into a local, as recovery does. Rules at risk: 4 (one stream: the reopen re-acquires the lease after the detach; the mock counts it), 12, 13 (mock only).

## 10. Out of scope
hls.js VOD seeks (segment requests; films play in html5 in v0.1), the long pause's own failure path (PLY-01b), US-51b's error table, Next channel on a live failure (US-24).

## 11. Open points
- **UNVERIFIED (owner, OD-08):** which of the two the real provider does (one connection counted per request, a close it notices late, or short-lived tokens). The mock can do both. Short-lived tokens fail a far seek every time, and the reopen fixes it. A count per request fails only when Chromium opens its range at the place before closing its first request, which happened on loopback only with the whole suite running. The reopen has the same two requests, so on such a provider a seek can still show "Reconnecting" once before it plays (T21).
- **UNVERIFIED:** a provider whose token refuses any second request would fail a resume (`startAtSec`: the index, then a range at the place) and the reopen too; nothing shows one does.
- **UNVERIFIED:** how far ahead and behind Chromium on the Fold 4 keeps a film (what `buffered` reports after its cache dropped a range): an error after such a seek now reopens within 5 s.
- **TL:** the contract change above; T21.
