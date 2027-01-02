# `core/app/playback`: PlaybackController design (PLY-01a)

| | |
|---|---|
| Item | `PLY-01a` (07 §4.2 row 20; §8.1 rule 5): design PR #30 (reviewed by the TL, merged), then the implementation PR |
| Lane | L7, PLT |
| Sources | ADR-0005 §1, §3, §5, §7; 03 §3.4.5, §4.5, §4.9, §6.3; PRD US-20, US-22, US-23 AC1, US-24 AC3, US-43 AC3, US-44, US-45, US-47; ADR-0019 §6; decisions-log OD-08 |
| Contracts | Frozen, consumed as they are (CORE-01): `ports/playback.ts`, `ports/player.ts`, `ports/external.ts`, `ports/source.ts`, `ports/lifecycle.ts`, `ports/input.ts`, `data/api.ts` (`DataClient.resolvePlayback`). **No contract change.** |
| Design PR | `types.ts` (construction, seams, timings), `internal.ts` (the parts), `transitions.ts` (the US-47 machine as data, tested), `zap.ts` (pure helpers, tested), `testing/` (fakes and a harness, tested), `controller.test.ts` and `lease.test.ts` (the behaviour as `it.todo`); outside L7, the export line in `core/app/index.ts` |
| Implementation PR | The files below §2's line, the specs (§12), and `testing/spec.ts` |
| PLY-01b | No design PR: it fills the seams this design left (§4.2 T9–T13, §6.5, §7.1–§7.3); brief `docs/briefs/PLY-01b.md` |
| US-47 | The release acceptance (`docs/briefs/US-47.md`): `release.test.ts` and platform-web's `controller-release.test.ts` (§12); the `activity` seam (§3, §9) |
| BUG-PLY-12 | Round 12's three defects (`docs/briefs/BUG-PLY-12.md`): no stream starts while the page is hidden, a failure stays through the page hidden and through another app given its item (§5.4, §11); `page-hidden.test.ts` |
| BUG-PLY-13 | Round 13's follow-ups (`docs/briefs/BUG-PLY-13.md`): "in use" only on a refusal the engine saw, with one quiet retry when it can't see (§6.5, §18); a channel a stop left on the player's screen stays the one to zap from (§5.4, §8.1); a newer press while another app's link is prepared, a zap not settled included, supersedes it (§11) |
| PLY-28 | Other sources (ADR-0020 §3, §6; `docs/briefs/PLY-28.md`): the policy `createOtherSources` (§18), and in the controller the `refuse` hook, `intents`, no busy retry for a context with an origin, the history and the settle check by chosen item, now/next by account, resume and next episode under the origin (§3, §6.5, §7.2, §8.3, §8.4, §16); `other-sources.test.ts` |

## 1. What the controller is
One object per app, on the main thread (ADR-0005 §1), and the only code that loads a stream. It owns the US-47 state machine (§4), the connection lease (§5; AGENTS.md rule 4), zapping (§8), the live idle timeout (§9), the GA-4 watchdog (§9.1), muted start, pause, seek, tracks and position (§10), and handing a stream to another app (§11). It knows no screen, route or focus, and never stores or logs a URL (§13).

| Item | Builds |
|---|---|
| `PLY-01a` | This design, then everything below except the next rows |
| `PLY-01b` | Recovery (stall timers, waits of 1, 2, 4 s; §7.1), resume saving (`observer.position` and `createResumeSaver`; §7.2), the reopen and the long-pause reload (§7.3), the 03 §6.3 classifier as data and the busy retry (§6.5) |
| `PLY-01e` | The platform-web `Lifecycle` adapter (`createWebLifecycle`: `visibilitychange`, `pagehide`, `pageshow`, `freeze`, `resume`, `online`) and the 30 s watchdog here (§9.1, `watchdog.ts`) |
| `PLY-01f` | The `TrackPolicy`: `createTrackPolicy` (ADR-0019 §6 table, preferences, category hint, per-item memory) and the menus' `chooseTrack` (§10.1) |
| `US-43` | The `RouteSelector` (`route-selector.ts`, §17): the table refined by the engines' prerequisites, `canPlayType` and the learned failures, and the screens' playability answer. It replaced `route-basic.ts`, `WSK-01`'s stand-in over `selectRule` |
| `US-36` | The next episode just in time (§16): `next-episode.ts`, beside the controller, not in it |
| `US-24` | Live auto-reconnect's acceptance (`live-reconnect.test.ts`, and on hls.js against the mock), and the classifier's reading of a failure after recovery's tries (§6.5) |
| `US-46` | Film recovery's acceptance (`film-recovery.test.ts`, and on html5 against the mock: a line that stalls, a pause past the token's life), and the long pause's reload made a reopen like the far seek's: the old stream let go at once, recovery's tries if it gives no first frame (§7.3) |

## 2. Module structure
```
packages/core/src/app/playback/
  index.ts         module surface, re-exported by core/app/index.ts: createPlaybackController,
                   createStreamLease, createRouteSelector, the types and the pure helpers
  types.ts         deps, handle, seams (classifier, observer, track policy, now/next), timings
  transitions.ts   the US-47 table as data, canTransition
  zap.ts           wrapIndex, contextAt, zapTarget, bannerOf
  internal.ts      the parts' interfaces
  testing/         fake clock, fake engine + StreamMeter, fake source provider, platform fakes,
                   fixtures, harness, and spec.ts (the end-of-spec checks); never exported
  --- implementation PR ---
  controller.ts    createPlaybackController: the public API, the attempts (resolve, routes,
                   engine, lease, load; fallback; muted retry; timeout; §6), external players
                   (§11), the Lifecycle and InputSource listeners
  state.ts         StateCell: the one writer, generation- and canTransition-checked (§4.3)
  lease.ts         createStreamLease (§5.1)
  engines.ts       EngineSlot (§6.2)
  classify.ts      03 §6.3's classifier as data: createFailureClassifier, FAILURE_RULES (§6.5;
                   PLY-01b)
  resume.ts        createResumeSaver: the observer that keeps positions in the library (§7.2;
                   PLY-01b)
  episode-place.ts episodePlaceIn: an episode's season and number, for its record (§7.2) and for the
                   other sources (§18)
  zapper.ts        banner and now/next, settle timer, pending target, previous channel (§8)
  idle.ts          IdleWatch (§9)
  watchdog.ts      Watchdog, the GA-4 fallback (§9.1; PLY-01e)
  tracks.ts, position.ts   the two stores (§10)
  track-policy.ts  createTrackPolicy and chooseTrack (§10.1; PLY-01f)
  track-langs.ts   the ADR-0019 §6 language table: trackLangOf, carriesLanguage (§10.1; PLY-01f)
  route-selector.ts  createRouteSelector: the RouteSelector and the playability answer (§17;
                   US-43)
  next-episode.ts  createNextEpisodes: the episode after the one playing, worked out just in time
                   from the series details (§16; US-36)
  outside-text.ts  the subtitles from outside the stream, kept for one item: createOutsideText,
                   outsideSubtitlesOf (§10.2; PLY-07a)
  subtitles.ts     SubRip and WebVTT to cues, cues to WebVTT with the offset (§10.2; PLY-07a)
  subtitle-file.ts a picked file's bytes to text (UTF-8, UTF-16, Windows-1256, Windows-1252) and
                   to subtitles, or why not: readSubtitleFile (§10.2; PLY-07a)
  subtitle-reader.ts  loadSubtitleReader: the two above as a chunk of their own (§10.2;
                   CHORE-SIZE-17)
```
The implementation PR moved a few things from the design PR's plan. `attempt.ts` and `external.ts` are part of `controller.ts`: an attempt and an external hand-over share the hold, the generation and the release path, and splitting them only passed those around. In `internal.ts`: `Attempt.done` replaces `run()` and `grant` (the controller owns the hold); the zapper owns the banner store (`show`, no `setBanner` dep, no `pending` getter); the tracks model has `begin` (each load) and `adopt` (§8.5) instead of `attach`; `PositionModel.sample` is told whether the content is live.

Imports: `core/ports`, `core/domain`, the `DataClient` type, `core/capabilities` (`selectRule` and `mimeOf`, in `route-selector.ts` only) and `core/app/library` (`LIBRARY_STORES`: `route-selector.ts` and `track-settings.ts`; the snapshot and service types: `resume.ts`). No DOM; every timer goes through `Clock` (04 §7.3); `AbortController` from the Chromium 79 subset (`env.d.ts`). The design aimed at ≈ 700 lines without tests; as built, the implementation files hold about 1,200 lines of code without comments (`controller.ts` about 680 of them, formatted at the repo's line width). PLY-01b brought `controller.ts` to about 950 (recovery, the reopen, the busy retry, the positions) and added `resume.ts` (about 40). Coverage floor 85 % lines, 80 % branches (`core/app`).

## 3. Construction
`createPlaybackController(deps: PlaybackControllerDeps): PlaybackControllerHandle` (types.ts): the frozen `PlaybackController` plus `dispose()` for tests. Required: `clock`, `log`, `resolver` (`DataClient.resolvePlayback`: the SourceProvider lives in the worker), `routes`, `profile`, `device`, `engines`, `host`, `external`, `lifecycle`, `input`. Optional seams: `lease` (the root makes it, to show `holder` in Diagnostics), `server` (v0.2), `prefs`, `classify` (PLY-01b: `createFailureClassifier`, §6.5; default: the same without an account check), `observer` (DomainEvents, DIAG-10, resume saving through `observer.position` and `createResumeSaver`, §7.2), `activity` (US-47: taps, clicks and mouse moves, §9; platform-web's `createPointerActivity`), `tracks` (PLY-01f), `nowNext` (US-23; with the account the channel plays from, §8.4), `refuse` (PLY-28: the other-sources policy's, asked before every start, §6.5, §18), `timings` (tests, G0-10), `strict` (tests: a refused transition throws, §4.3). The handle adds `intents` (PLY-28): a count bumped at once by `play()`, `zap()`, `previousChannel()` and `stop()`, before any state changes, so the policy cancels a run on a press (§18).

Who calls `stop(reason)`:

| Reason | Caller |
|---|---|
| `back` | The player feature, on Back or Stop (US-47 AC3) |
| `hidden` | The controller, on `Lifecycle` `hidden` or `frozen` (US-47 AC1); from `failed` it keeps the failure (§5.4) |
| `idle-timeout` | The controller, at the "Still watching?" deadline (§9) |
| `account-switch` | `SessionService` (CORE-11a), awaited before `closeSession` (03 §4.9) |
| `zap`, `ended`, `error`, `external` | The controller itself (§5.2) |
| `handoff` | The handoff feature (v0.2) |

## 4. The state machine (US-47)
### 4.1 States
| State | Lease | The UI shows | Notes |
|---|---|---|---|
| `idle` | No in-app holder (an external one may hold) | Nothing, or a pending zap's banner | |
| `starting` | Granted (written right after the grant) | "Starting…" after 500 ms (UX §4.11.3) | `route`: the route being tried; `since`: `monotonic()` |
| `playing` | Held | The video | `paused`, `muted` mirror the engine (§7, §10) |
| `recovering` | Held during a try only: released at the start of each wait (§4.3) | "Reconnecting… (n of 3)" | `attempt` is the try (§7.1); the position shows the last one known |
| `releasing` | Being detached | The last picture | `reason` |
| `failed` | Free (an external holder may hold, §11) | DIAG-03 message, `external` | Entered only after the release (03 §6.3); the page hidden and another app given its item keep it (§5.4) |

### 4.2 Transitions
Source of truth: `transitions.ts` (`TRANSITIONS`, `canTransition`), table-tested.

| # | From → to | On | Item |
|---|---|---|---|
| T1 | idle → starting | `play()`, a settled zap or previous channel: URL resolved, routes known, lease granted | 01a |
| T2 | idle → failed | `play()` found no URL or no in-app route: nothing was requested | 01a |
| T3 | idle → idle | `stop()` with nothing playing (an external holder is let go) | 01a |
| T4 | starting → starting | format or CORS error: the next in-app route, once; `blocked`: the attached source muted, else the same route reloaded muted, once (§6.3); `play()` of the live channel being started adopts its context (§8.5) | 01a |
| T5 | starting → playing | `load()` resolved: the first frame | 01a |
| T6 | starting → releasing (not `ended`) | `stop()`, page hidden, a newer `play()`, a zap press, a load failure or the start timeout (`error`) | 01a |
| T7 | playing → playing | engine `pause` or `playing`, `unmute()`, `play()` of the live channel already playing | 01a |
| T8 | playing → releasing (any) | `stop()`, page hidden, a settled zap, a newer `play()`, a zap press while a newer attempt resolves (§8.2), `ended` (VOD), an engine error, external, idle timeout | 01a |
| T9 | playing → recovering | a stall over 8 s live or 10 s VOD, an engine error, a live stream ended: try 1 after 1 s | 01b |
| T10 | playing → starting | Play after a pause over 5 min (VOD): reload at the paused position, at once (US-46 AC2); a seek to a place the engine doesn't hold, or an error or a 3-s stall within 5 s of a seek (VOD): reload at that place (§7.3, BUG-SEEK-1) | 01b |
| T11 | recovering → recovering | try n failed, n < 3: try n + 1 after 2 s, then 4 s | 01b |
| T12 | recovering → playing | a try's `load()` resolved | 01b |
| T13 | recovering → releasing (not `ended`) | try 3 failed (`error`); a zap press, `stop()`, a newer `play()`, page hidden (US-24 AC3) | 01b |
| T14 | releasing → releasing (not `ended`) | `stop()` while a release runs: the newer reason | 01a |
| T15 | releasing → idle | the detach resolved and no newer attempt waits | 01a |
| T16 | releasing → starting | the newer attempt's lease is granted after the detach | 01a |
| T17 | releasing → failed | released for an error, then classified; or the newer attempt found no URL or route | 01a |
| T18 | failed → starting | `play()`, Retry, a settled zap (Next channel, US-24 AC2) | 01a |
| T19 | failed → failed | `play()` found no URL or no in-app route again | 01a |
| T20 | failed → idle | `stop()`: the lease is already free. Not the page hidden, nor another app given the failed item: both keep `failed`, with no write (§5.4). A `play()` of another item while the page is hidden (§5.4) | 01a |
| T21 | starting → recovering | a reopen (a far seek's, the long pause's) gave no first frame: recovery's tries at its place (§7.3) | BUG-SEEK-1, US-46 |

Refused, and tested: `failed` from `starting`, `playing` or `recovering` (release first); `idle` from those three; `playing` from anything but `starting`, `recovering`, `playing`; `recovering` from anything but `playing`, `recovering` and (T21) `starting`; `releasing` from `idle` or `failed`; `releasing('ended')` from anything but `playing` (so a `stop('ended')` during a release keeps the reason under way).

### 4.3 Writing the state
- One writer (`StateCell.write(next, gen)`): a write from a superseded attempt is dropped; one `canTransition` refuses is a bug. With `deps.strict` (the test harness sets it) the write throws; without it (production) it logs an error and keeps the old state. The core has no build flag, so the dep is the switch.
- A generation number is bumped by `play()`, a committed zap, `stop()`, a zap press that aborts an unwatched attempt (§8.2) and `openExternally`. Every continuation (resolve, engine creation, lease grant, load, timers, engine events) checks its generation first.
- Every write is a new object; `playing → playing` is written only on a real change.
- `play()`'s promise resolves at T5, on reaching `failed`, when superseded, or at once when refused while the page is hidden (§5.4); it never rejects.
- **Internal re-acquisitions** do not pass through the `releasing` state, and call no `observer.releasing` and no `playbackEnded`. T4's fallback and muted retry: the next `acquire` detaches the previous grant. PLY-01b's tries: the grant is released at the start of each 1, 2 or 4 s wait (03 §4.5), so the provider has the wait to free the slot (U5), and the try acquires a fresh grant; the long-pause reload (T10) acquires again as T4 does. Between two tries nothing is held and the state stays `recovering`: a stop, a zap press or a newer `play()` then takes T13 with nothing to detach, and `observer.releasing` still hears it, with the last position (§7.1).

## 5. The lease and the `release()` guarantees
### 5.1 `createStreamLease` (implements the frozen `StreamLease`)
- **L1** One holder at a time; `holder` mirrors it.
- **L2** `acquire` calls are served one at a time, in call order. Each runs the current holder's `detach` (once, shared with any `release` of that grant) and grants only after it resolved (US-20 AC4).
- **L3** An `acquire` whose signal aborts before its turn rejects with `LeaseAborted` and leaves the holder alone; aborted during the detach, the detach finishes, the lease stays free, and it rejects. After the grant the signal changes nothing (G4).
- **L4** `grant.release(reason)` runs `detach` once; later calls, and an `acquire` replacing the grant, wait for the same run; then the lease is free if that grant still held it.
- **L5** A `detach` that rejects is logged as an error (no URL) and the lease is freed anyway, so an engine bug can't lock playback for good. PLY-01c/01d's contract tests prove `release()` never rejects. A detach that never resolves keeps the lease: it is never freed on a timer (TL, v0.1). The controller's detach logs one warning once it runs past `releaseWarnMs` (2 s, US-47 AC1's budget), so a stuck engine shows in Diagnostics (§6.1 step 5).
- **L6** An external holder's `detach` resolves at once: the other app's connection is outside our control.

### 5.2 Guarantees
- **G1 Never two streams.** `load()` is called only by the holder of a grant obtained after the previous holder's detach resolved (L2). Every spec checks `meter.maxOpen ≤ 1`.
- **G2** `stop()` resolves only after the detach; concurrent stops share it; with nothing held it resolves at once.
- **G3 Nothing after a release** (US-47 AC4): engine listeners are removed in the detach, the start and settle timers are cancelled, every continuation checks its generation, so no `load`, `play` or `seek` of a released attempt reaches an engine.
- **G4** An aborted attempt that still receives a grant releases it at once.
- **G5 By exit:**

| Exit | Path | Before the detach |
|---|---|---|
| Stop, Back | `stop('back')` | Cancel a pending zap, abort the attempt, close "Still watching?", banner null, `observer.releasing` with the position |
| Zap, newer `play()` | the next attempt's `acquire` (state `releasing('zap')`) | The old channel plays until then (§8.1) |
| Error | `releasing('error')`, detach, **then** classify (03 §6.3) | Abort the load |
| Page hidden or frozen | `stop('hidden')` | Read the position, synchronously. From `failed`, nothing to let go: the failure stays (§5.4) |
| Account switch | `SessionService` awaits `stop('account-switch')` | As stop |
| Idle timeout | the deadline calls `stop('idle-timeout')` | As stop |
| Ended (VOD) | `stop` path with `ended` → `idle` | As stop |
| External | `openExternally` calls `stop('external')` before resolving | As stop. From the failure of the same item, nothing is held: the failure stays (§5.4) |
| Handoff (v0.2) | `stop('handoff')` | As stop |

Every row calls `observer.releasing` (kind and ID, the reason, the position) synchronously as the state enters `releasing`, so resume saving (PLY-01b) and `playbackEnded` see every end, zaps included.

- **G6 Two seconds** (US-47 AC1): from the `hidden` event to `engine.release()` nothing is awaited (the observer is synchronous); the engine's own release finishes the budget.

### 5.3 What the engines must do (PLY-01c, PLY-01d contract tests)
`create()` never touches the `<video>` source (only `load()` attaches, under the lease); `release()` never rejects, is idempotent and resolves when no request can follow; `load()` resolves on the first frame and rejects with `aborted` when its signal aborts, `blocked` when autoplay is refused.

The html5 engine (PLY-01c, `platform-web/src/engines/`), as its contract test shows in Chromium:
- After `blocked` the source stays attached and keeps its stream: `setMuted(true)` then `play()` starts it with no new 302 and no new token, at `startAtSec`. `play()` with nothing attached rejects `aborted`.
- `release()` pauses, removes `src` and calls `load()`, then waits for the element's `emptied` (at most 1 s on the clock): the server sees the connection close a moment after the call, and a `load()` that comes sooner waits for it, so the provider never sees two streams. One exception, Chromium's: a release just as the answer's headers arrive, before its first body byte, can leave that connection open until the body starts, or about 5 s if it doesn't (seen with the mock, PLY-01c brief §11). A zap during a start from a provider slow to send the body may then find the slot still held (U5; PLY-01b's busy retry). UNVERIFIED with a real provider and on the TVs.
- Events reach listeners only while a source is attached; a release with nothing held leaves the element alone (hls.js shares it, PLY-01d).
- **A film with no picture doesn't start** (CORE-20): where the device's `<video>` tells the picture's size by the first frame (`pictureSize`, from `core/capabilities/picture-size.ts`), a VOD source whose container holds a picture and whose `videoWidth` is 0 then rejects `load()` with `decode`, as does the muted `play()` after `blocked`. The error says `soundAlone` too (`SoundAlone` in `types.ts`, an L7 extension: the frozen `EngineError` has no such field), and the classifier writes it in `details` (`NO_PICTURE`), so that the words don't blame the file's format (`CHORE-CARDS-18`). Desktop Chromium plays the sound of an HEVC film it has no decoder for and reports no error (`cards/DESIGN.md` §7 of `core/app/sources`).
- A stream that fails before its metadata is `MediaError` 4 whatever the HTTP status: `format` only when `canPlayType` says '' for the container, otherwise `network` with `mediaErrorCode: 4` (html5 sees no status, 03 §6.3).
- `canSeekInPlace(sec)` (BUG-SEEK-1; `SeekInPlace` in `types.ts`, an L7 extension the controller feature-checks, as the frozen `PlayerEngine` has no such method): true only inside a range `video.buffered` holds. A seek elsewhere makes Chromium ask the post-302 token URL for a new byte range: the contract test shows a token past its life refusing it (403), which the element reports as a `network` error after the first frame. An engine without the method (hls.js) seeks in place, as before.
- `setOutsideText(track | null)` (PLY-07a; `OutsideTextEngine` in `types.ts`, the same kind of L7 extension): the subtitles from outside the stream as a `<track kind="subtitles">` of their own, from a `blob:` URL of the WebVTT text (`OutsideTrack`), only while a source is attached; off is the `hidden` mode, a new text replaces the element and revokes the old URL, `null` and the release remove it. The source's tracks leave it out and never count it in their place-based ids (a `<track>` element comes first in `textTracks`), and picking or turning off the source's subtitles leaves its mode alone. An engine without the method (hls.js: films never route there) is offered no file (§10.2).

The hlsjs engine (PLY-01d) keeps the same contract (its header in `hlsjs-engine.ts`). Under the app's `media-src` (03 §7.3, which keeps `blob:` and not `data:`; BUG-CSP-VTT-1): hls.js shows a subtitle track on a `<track>` node the engine makes first, from a `blob:` URL of an empty WebVTT file (`hlsjs-track-nodes.ts`; hls.js's own node would load `data:,WEBVTT`), given on hls.js's `SUBTITLE_TRACKS_UPDATED` and `MEDIA_ATTACHING`, just before hls.js would make its own; hls.js then sets its modes, adds the cues and removes it. ID3, emsg and date-range metadata cues and CEA-608/708 captions are off in hls.js's settings: Salon reads none of them, and each would get a `data:` node of hls.js's.

The controller never relies on `load()` replacing a source: before every `load()` it has released the previous one through the lease (L2, G1), on the same engine as on another. The fake engine (§12) holds it to that: it counts requests, not engines, so a `load()` while the engine still has a stream open, or has a release in flight, is a second open stream, and `maxOpen` shows it.

### 5.4 The page hidden, and a failure kept (BUG-PLY-12)
- **What the page is.** The controller keeps what the `Lifecycle` said last: hidden from `hidden` to `visible`; frozen from `frozen` to `resumed` (a page unfrozen may still be hidden, as the Page Lifecycle has it) or `visible`. The frozen port gives no way to read it now, so a page that loads hidden counts as shown until its first `hidden`; nothing starts a stream at boot.
- **Nothing starts while the page is hidden or frozen** (US-47 AC1, AC4; 05 §4.11.6 "Released (page hidden): nothing plays"). `play()` is refused: logged `playback: not started, the page is hidden` (kind, id), no resolve, no request, no banner, and its promise settles at once. The state stays as the hidden stop left it: `idle`, which the player shows as "Playback stopped" with Play again, or the failure of that same item. Under the failure of another item (Next episode from a failed episode, its details late), the failure ends first (T20), so its words don't stay under the item the screen moved to. `zap()` and `previousChannel()` do nothing: no banner, no settle timer. Every other way to a stream is ended by the hidden stop itself (the settle, the busy retry, recovery's waits).
- **Refused, not deferred** (decided by BUG-PLY-12). A start kept until `visible` would play when the person comes back, without a press: US-47 AC1 and AC3 and 05 §4.11.6 rule that out ("nothing plays"; the page shown again doesn't restart live TV, §15), and the household's other screens could lose the account's one stream meanwhile (OD-10). Play again is one press.
- **Input shows the page.** An `InputSource` event or an `activity` report (a tap, a click) while the page counts as hidden means someone sees it: the controller takes it as shown, logged once (`playback: input while hidden, the page is taken as shown`). So an adapter that misses `visible` on a device nobody tested (GA-4) can't block playback for good, and the person's Play still starts: the key reaches the controller before the screen's handler (§15, input order), the pointer's `pointerdown` before its `click`. User-driven calls don't count: a late `play()` is exactly what the rule refuses.
- **A failure stays through the page hidden.** `failed` holds nothing in-app (§4.1), so `stop('hidden')` from `failed` (the page hidden or frozen) has nothing to let go: no T20, no new generation, no write. A zap pressed from the failure and not settled is dropped, and the banner names the failed channel again; an external holder goes, as with any stop. The failure's words, its banner (the player names the channel from it) and its attempt stay: on return the panel is as it was, and CH+/CH−, a swipe, previous channel and Try again work from it. Logged `playback: failure kept` (kind, id, reason). Before BUG-PLY-12, T20 showed "Playback stopped" in place of the failure's words.
- **Another app from a failure** (`openExternally` for the failed item: the panel's Open in another app or Copy stream link): the same keep, in place of `stop('external')`. PLY-13 still holds, as no in-app stream is held. Before BUG-PLY-12 the stop moved the generation on, so `zap()` and `previousChannel()` had no base, and it cleared the banner while the state was still `failed`, which ended the player's `keepFailure` and showed "Playback stopped". Another item handed over from a failure still stops (T20). The page hidden while the URL resolves supersedes the hand-over (§11), as the stop's new generation did.
- **A stop that leaves the player on screen keeps its channel** (BUG-PLY-13): another app or a copied link given the channel *playing*, the page hidden while it played (the other app covering Salon does that too, and the two can't be told apart) and "Still watching?" unanswered all end `idle`, as before, with nothing held and no banner; CH+/CH−, a swipe and previous channel then step from the channel stopped (§8.1). Nothing starts by itself: a zap is a press.
- **Unchanged:** a failure still being let go (`releasing('error')`, or being classified) when the page goes ends `idle` (T14, T15); Back, an account switch, the idle timeout and every other stop from `failed` take T20.

## 6. A start attempt (`controller.ts`)
### 6.1 Steps
1. `play(ctx)` or a committed zap: new generation, abort the previous attempt, note input, banner (live: `bannerOf(ctx)`; VOD: null). The `PlayTarget` comes from `ctx.item` (`live`, `movie`, `episode`; a `series` item fails with `UNKNOWN`). `prefs()` defaults to `{ liveFormat: 'm3u8' }`: every v0.1 live route plays HLS; `ts` needs an engine that plays it (`mpegts`, Later).
2. `resolver.resolvePlayback(accountId, target, prefs)`: no network; a result for a stale generation is dropped (it takes no signal).
3. `routes.routes(source, profile, server.get())`, already refined (§17). In-app routes: `direct` ones whose engine is available (the selector dropped the others already; the check stays as a guard), in order; `relay` is skipped in v0.1 (logged). None: the failure path with `FORMAT_UNSUPPORTED`, before any request.
4. `engines.get(route.engine)` before the lease: the old channel keeps playing while a chunk loads.
5. If an in-app holder exists, state `releasing('zap')`. `lease.acquire({ itemKey, via, engine }, detach, signal)`; the detach removes this engine's listeners, then awaits `engine.release()`, and logs one warning (engine, reason) if that runs past `releaseWarnMs` (L5).
6. State `starting` (T1, T16, T18, T4); engine listeners on; `zapper.tuned(ctx)` (live); `idle.setLive`; start timer armed.
7. `marks.request`; `engine.load(source, { startAtSec, muted, signal })`.
8. Resolved: `playing` (T5) with `paused: engine.paused()`; tracks and position read; the selector's `forgetFailure(source, engine)` where it has one (US-43, §17.3), then `observer.started(info, route, marks, ctx)`, once per attempt; `play()` settles. The source goes out of scope.

### 6.2 Engines
`EngineSlot` creates each engine on first use with `factory.create(host)` and keeps it; the one `host` is the reused `<video>`. A rejected creation is forgotten (the next play retries) and fails the attempt as a `network` error, not a route fallback.

### 6.3 Fallback and muted retry (T4)
| `EngineFailure.kind` | First time | Again |
|---|---|---|
| `format` | `rememberFailure(source, engine)` (US-28 AC3), then the next in-app route | Failure path |
| `decode` | The next in-app route, no memo (US-43: see below) | Failure path |
| `cors` | The next in-app route (no memo: the stream chain refused, not the format) | Failure path |
| `blocked` | The attached source muted (`setMuted(true)`, `play()`); else the same route reloaded `muted: true` (see below) | Failure path |
| `aborted` | Superseded: nothing; the superseding path owns the lease | |
| `network`, `http`, `timeout` | Failure path; a start the classifier finds `ACCOUNT_BUSY`, or `maybeRefused`, gets one retry (§6.5) | |

At most one route fallback (US-43 AC3) and one muted retry per attempt.

Only `format` is remembered (US-43, changed from PLY-01a's `format` and `decode`): PRD US-28 AC3 says "fails with a format error", and HTML's `MEDIA_ERR_DECODE` comes after the element took the source as playable, so a decode error says more about one file than about its container on this device; remembered, it would mark every film of that container (the source carries no codecs, §17.3). The selector decides the rest: it never remembers live (one channel's failure would demote hls.js for every channel, PLY-01d's TL note).

`blocked` (decided by PLY-01c's contract test: the source stays attached in Chromium): `setMuted(true)` then `play()` on the attached source, same grant, no new request, under a start timeout of its own (§6.4). If that `play()` is refused again, rejects `aborted` (the engine let the source go) or throws something that is no EngineError, the fallback reloads the same route with `muted: true` under the lease, once. If it fails with the source's own error (`network`, `format`, ...: a refused stream, a 404), that error goes through the table above as a first failure: a reload would only ask the provider again. `playing.muted` is true either way.

### 6.4 Start timeout
`startTimeoutMs` (15 s) from each entry into `starting`: on firing, the load's signal aborts and the failure path runs with `timedOut`. The muted start after `blocked` (§6.3) has one of its own, from the `blocked`.

### 6.5 Failure path, the classifier and the busy retry
With a grant: `releasing('error')`, `observer.releasing`, `grant.release('error')`, then `classify(failure, ctx, signal)` and `failed` (T17). Without one, in a recovery between its tries (§7.1): T13, then classify. Nothing held and nothing recovering: classify, then T2 or T19. `StartFailure.phase` is `resolve`, `start` (before the first frame) or `playing` (recovery's third try failed, a reopen's included: a reopen that gives no first frame goes on as recovery, §7.3).

`createFailureClassifier({ online, check?, rules? })` (`classify.ts`, PLY-01b) is 03 §6.3's flow, `op: 'play'`, with the HTTP status the engine saw kept on the error:

| Step | Finds | Code |
|---|---|---|
| 1 | `online` is false | `DEVICE_OFFLINE` |
| 2 | A resolve failure | Its own code (`toAppError`) |
| 3 | `rules.removed` (404) | `TITLE_REMOVED` |
| 4 | `rules.down` (500–599, the 52x included) | `PROVIDER_DOWN` |
| 5 | No `check` | `FORMAT_UNSUPPORTED` for `rules.formatKinds` (`format`, `decode`), else `STREAM_FAILED` (PLY-01a's minimal classifier) |
| 6 | `check(accountId, signal)` rejects | Its code if in `rules.checkFailures` (`AUTH_REFUSED`, `ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED`, `PROVIDER_UNREACHABLE`, `PROVIDER_DOWN`, `DEVICE_OFFLINE`), else `STREAM_FAILED` |
| 7 | A state in `rules.accountStates` | `expired` → `ACCOUNT_EXPIRED`; `banned`, `disabled` → `ACCOUNT_DISABLED`; `unknown` → `STREAM_FAILED` |
| 8 | Active | In order: `rules.formatKinds` → `FORMAT_UNSUPPORTED`; an HTTP status in `rules.refusedAtStart` (`[[400, 499]]`; 404 is step 3's) → `rules.refused` (`ACCOUNT_BUSY`); anything else, the start timeout and a failure with no status included → `STREAM_FAILED`. After recovery's tries, see below |

The thresholds and the order of the last two branches are data (`FAILURE_RULES`, 03 §6.3); a test passes other rules.

**Busy only on a refusal seen** (BUG-PLY-13). Before, step 8 read every other failure of an Active account as `ACCOUNT_BUSY`, so a broken film on html5, which never sees a status, said "Account already in use… stop playback on another device" (staging, round 13). Now it says "This video isn't playing." with Try again (05 §4.14.2; the channel's words on live), and other sources look for copies as before (`STREAM_FAILED` is a trigger, §18). The account's reported connections are not evidence: 03 §6.1 has `ACCOUNT_BUSY` "never from `active_cons`" (OD-08), the limit is a hint (OD-10), and a panel still counted a stream 30 s after it closed (docs/09 §2.3; "the app never decides anything from it", G0-13), so a broken film just after another film would read as busy again.

**After recovery's tries** (`phase: 'playing'`; US-24): the account was streaming a moment before, so fewer statuses read as a refusal. `rules.refused` applies only when the last try's HTTP status is in `rules.refusedAfterPlay` (`[403]`, the mock's refusal; a real panel's is GA-7's): the provider said no, so "Account in use". Any other failure is `STREAM_FAILED`, which the error table words as "This channel isn't playing. We tried 3 times. The channel may be down at the provider." (or "This video stopped") with Try again, Next channel (live) and Back: PRD US-24 AC2 and 05 §4.14.2's "Live channel failed after 3 tries". Steps 1–7 still apply (offline, 404, 5xx, an expired account). html5 sees no status, so there it is always `STREAM_FAILED`; Try again is a start, which step 8 reads, with its one retry. Before US-24 every such failure with an Active account read as `ACCOUNT_BUSY`. The root passes the session's check, `SessionService.refreshStatus(id, 'play-refused')` (it bypasses the 30 s pacing once, 03 §2.3), else the data runtime's `checkAccount`. No probe request ever goes to a stream URL.

**The busy retry** (03 §6.1): a start (`phase: 'start'`) the classifier finds `ACCOUNT_BUSY`, or an Active account's start that failed with no status to read (`maybeRefused`, a hint on the classifier's answer that the controller drops: a slot not freed yet looks the same, BUG-PLY-13), waits `error.retryAfterMs`, else `busyRetryMs` (3 s), in `releasing('error')` with nothing held, then runs the attempt again from the resolve (T16), once per attempt. A refusal after recovery's tries is not retried: three tries already waited. A stop, a zap or a newer `play()` during the wait cancels it like any attempt. Both waits show "Starting…"; the log says `account busy, one retry` or `failed, one retry`. US-51b shows the message after the retry failed. A context with an `origin` (a copy from another account, PLY-28) gets no busy retry: the next source is its retry (ADR-0020 §3.3 item 4). Nor does a start that **hung to its timeout** and has a next copy in its own account (CORE-20): the controller asks `deps.movesOn(ctx)`, the policy's answer (§18), so one waits 15 s and not 33. A hook that throws is logged and changes nothing.

**The `refuse` hook** (PLY-28; ADR-0020 §3.3 item 8): `play()`, a settled zap and previous channel ask `deps.refuse(ctx)` before anything else. An error fails the start at once as a resolve failure (`phase: 'resolve'`, so the classifier keeps its code): no resolve, no lease, no engine, no busy retry (T2, T17 or T19). Recovery's tries, a reopen and the busy retry run the attempt again without asking. A hook that throws refuses nothing (logged).

### 6.6 Order compared with 03 §4.5
03 draws release → resolve → routes → load. Here resolve and routes come first (a worker round trip and a table lookup, no network), then the release, then the load: `starting` must name its route and the `LeaseHolder` its engine, and the old channel plays meanwhile. G1 is unchanged: no stream request before the previous detach resolved.

## 7. Engine events
| Event | `starting` | `playing` | `recovering` (a try's load) |
|---|---|---|---|
| `pause` | Ignored (read at T5) | `paused: true` (T7); position saved (§7.2) | Ignored |
| `playing` | Ignored | `paused: false` (T7); cancels a stall's timer | Ignored: `load()` resolves the try (T12) |
| `stall` | Ignored (the start timeout covers it) | Unless paused: a timer of 8 s live, 10 s VOD → T9 (§7.1); within a seek's watch, `seekStallMs` (3 s) → the seek's reopen (§7.3) | Ignored (the try's start timeout covers it) |
| `error` | Ignored: `load()` rejects and decides | T9 (§7.1); within a seek's watch, the seek's reopen (§7.3) | Ignored: `load()` rejects, the try failed |
| `ended` | Ignored | VOD: stop path, `ended`; live: T9 | Ignored |
| `tracks` | `tracks.update` | `tracks.update` | Ignored |
| `timeupdate` | `position.sample` | `position.sample`; a sign of life for the watchdog (§9.1); the 10 s save (§7.2) | Ignored |

After a release nothing is handled: the listeners are gone and the generation is checked anyway.

### 7.1 Recovery (PLY-01b; US-24 AC1–AC4, US-46 AC1; 03 §4.5)
- **Into it (T9):** in `playing`, a `stall` that lasts `stallLiveMs` (8 s) live or `stallVodMs` (10 s) VOD with no `playing` or `pause` in between, an `error`, or a live `ended`. A paused stream never counts a stall. The position is read first and saved (`recovering`, §7.2), and the attempt keeps it with the sound and the pause.
- **Each try n (1, 2, 3):** the hold is released at once (`grant.release('error')`, no `releasing` state, no `observer.releasing`: §4.3), the position store shows the last position, then the wait `recoveryWaitsMs[n-1]` (1, 2, 4 s), then the attempt runs again from the resolve: `resolvePlayback` with the original target, so the provider gives a fresh token; the URL is never kept (AC4, US-46 AC3). The route list is asked again; no route fallback (the route played), no muted retry beyond the start's. The load goes at the last position (VOD, ±0; US-46 AC1 allows ±2 s) or the live edge, muted if it was.
- **A try fails** when its resolve fails, its load rejects, or it gives no first frame within `startTimeoutMs`: T11 to the next try, or after the third the failure path (§6.5) with `phase: 'playing'`, then `failed` (AC2: no more tries by itself). A try's failure is not classified: a refusal (the slot not yet free, U5) just waits for the next try; only the third is, once its stream is let go, and reads as "the channel stopped" unless the provider refused it by status (§6.5, US-24).
- **A try plays (T12):** `playing` again, paused if it was, from the load on (§7.3); `observer.started` is not called again (one start per attempt); a later stall or error starts at try 1.
- **Cancelled (AC3):** a zap press, `stop()` (Back, hidden, idle timeout, account switch), a newer `play()`: during a wait (T13 with nothing held) or a try (T13, the detach). Every wait and continuation checks its turn, so nothing is requested after. `play()` of the same live channel adopts the new context (§8.5) and the tries go on. A wait that ends this way (or by its own failure) empties the position store, as a detach does: the item's last position shows neither while idle nor while the next item starts (CHORE-UI-9).
- **Play/Pause meanwhile** (AND-04, 2027-01-02): `togglePause()` in `recovering`, in the waits and the tries, flips `keepPaused`, as during a reopen (§7.3): the stream opens paused or playing as asked last. So Play pressed just after a call isn't lost while the line comes back. On a channel, which a person can't pause, the press takes the platform's pause away, and a second one gives it back; a channel that played ignores it.
- **Still watching** (§9) counts on in `recovering`; the watchdog (§9.1) doesn't, the tries are bounded, but for a stream that the platform had paused.
- **Logs:** `playback: recovering` (kind, id, engine, `cause`: `stall`, `error` or `ended`, the error kind and status), `playback: recovery try failed` (try), `playback: recovered` (engine, try).

### 7.2 Resume saving (PLY-01b; US-40 AC1, AC5; 03 §4.6)
- `observer.position(ctx, at, moment)` gets a film's or an episode's position (never live, AC5): every `resumeSaveMs` (10 s) of play, from the `timeupdate` that comes due (`tick`, no timer of its own); on a pause (`pause`); when recovery starts (`recovering`, the position before the release); and at every end, with its release reason (`back`, `hidden`, `zap`, `error`, `ended`, ...) as `observer.releasing` is called.
- Only a position the item really has: none before the first frame, and none read from an engine already let go. While a try or a reopen loads, the last position known is used, so a Back then keeps it and never saves 0.
- `createResumeSaver({ library, catalogueOf })` is that observer: `LibraryService.recordProgress(ProgressInput, { ended })` with the item's snapshot (`itemSnapshotOf`: clean title, image, container, categories, the series id), then `flush()` for every moment but `tick` (the library paces its writes, 1 per item per 5 s). `library` is read at each call: the root binds it once the account's library exists, and nothing is saved before. A hook that throws is logged and changes nothing.
- **An episode's place** (CORE-20): the record says its season, its number and its series' year. `PlayContext` has no field for the place, so `started` asks `episodePlaceIn` once for the chosen episode (`origin`'s for a copy), from the series' details of its own account (`catalogueOf`; cached 24 h, background lane). Until it is known, or when it can't be, the position is saved without it. Why: `core/app/sources/cards/DESIGN.md` §8.
- **For US-40:** the saved position is `LibraryService.resumeAt(itemKey)` (and `progressOf`); Resume passes it as `PlayContext.startAtSec`, which every load honours, a recovery's first position included.
- **A copy from another account** (PLY-28, ADR-0020 §3.9): `progressInputOf` writes under the item the person chose, `origin.itemKey` (its library, `origin.item.kind`), with `origin.seriesId` and the snapshot of `origin.item` with `origin.langHint`; never the copy's series ID or tags. Resume and Continue watching on the account in use keep the film.

### 7.3 The reopen, the long pause and the far seek (PLY-01b; US-46 AC2; BUG-SEEK-1)
- `reopen(hold, atSec, paused, why)` (internal, `controller.ts`) opens the item of the hold again at `atSec`, without a `releasing` state: the original URL resolved again (a fresh token), the lease re-acquired (the old stream detached before the request: G1), loaded at `atSec` with the sound as it is, and paused if `paused` (below). T10 at once (below), then T5. If it gives no first frame, recovery's tries go on at `atSec` (T21, below), never the start's failure path; Back or a zap during it saves the reopen's position, not 0. Logged `playback: reopen` (kind, id, engine, `why`).
- **It opens paused** (AND-04, AM-85), a reopen as a recovery's try: `engine.load` gets `paused: true`. `media3` shows the picture without a sound; the web's engines ignore it and play. So the first frame pauses the engine whichever it is, or plays it when Play was pressed since the load. `keepPaused` says whose pause it is, the user's or the platform's, and the new hold keeps it for §9.1: a channel can only have the platform's.
- **The long pause:** `togglePause()` to play a VOD paused for more than `longPauseMs` (5 min, from the engine's `pause`) calls `reopen(hold, position, false, 'long-pause')`: the token may be gone. A shorter pause plays the same stream.
- **The far seek (BUG-SEEK-1).** A seek to a place the engine doesn't hold (`canSeekInPlace(target)` false, §5.3) calls `reopen(hold, target, paused, 'seek')`: playing it from the stream would need a new byte range on the old token, which a provider refuses when its tokens are short-lived or when it counts each request as a connection. A seek the engine holds is a plain `engine.seek` and starts a watch of `seekWatchMs` (5 s): an `error` meanwhile reopens at the seek's place (`'seek-error'`, logged `playback: seek failed`), and a stall that lasts `seekStallMs` (3 s) meanwhile reopens at the engine's position (`'seek-stall'`). Every seek fires a short `stall` (Chromium's `waiting`), so a stall alone is not a failure. Outside a watch, errors and stalls go to recovery (§7.1) as before.
- **Every reopen** lets the old stream go at once, the far seek's and (US-46) the long pause's: `starting` now (T10), the hold's listeners removed, the engine paused, the position store at the target, so the head stays where the user put it and nothing about the old stream reaches the state. Before US-46 the long pause's reload stayed `playing` (paused) until the lease's grant, which waits for the old engine's release (html5 waits for `emptied`, up to 1 s): a Play/Pause pressed meanwhile started a second reload, and a seek went to the old stream and was lost. The old stream is still detached by the lease before the new request (G1); the lease is held throughout. A seek during it moves the place: before the load, the load goes there; after it, the first frame seeks there (in place, or another reopen). A reopen that gives no first frame (its resolve or load fails, or the start timeout) goes on as recovery at the target (T21: `recovering` 1, then tries 2 and 3 after 2 and 4 s), so the provider has the waits to free its slot and the user sees "Reconnecting", never a start failure; after try 3, the failure path with `phase: 'playing'`. The long pause's reload too (US-46 AC1: the film was playing, a network error now is recovery's): before US-46 it took the start's failure path, where the root's classifier read an Active account's refusal as `ACCOUNT_BUSY` ("Account in use", one busy retry after 3 s) for the film the account itself was playing. Logged `playback: recovering` with `cause` `seek` or `long-pause`.
- **Play/Pause during a reopen** (CHORE-UI-9): `togglePause()` in `starting` after the attempt's first frame (a seek's reopen or the long pause's, VOD only) flips the pause the reopen ends in (`keepPaused`, which T21's tries keep): the reopen ends paused or playing as asked last. A first start and a busy retry before a first frame still ignore it. Recovery's own waits and tries: §7.1.
- The view (`features/player`, BUG-SEEK-1) shows `starting` after its item's first frame as the film still there, buffering: the controls with the seek bar's Loading marker, never "Starting…". `failed` after a first frame says the stream stopped, never that it didn't start; Try again starts at the last position, or the place a reopen was going to.

## 8. Zapping (US-20, US-22, US-23)
### 8.1 Settle delay
`zap(step)`: note input; the base is the pending target, else the current attempt's context (`starting`, `playing`, `recovering`, `failed`, a failure kept through the page hidden or another app included, §5.4), else, while `idle`, the item a stop left on the player's screen (`kept`, BUG-PLY-13: every stop but Back and an account switch, which leave the player; §5.4); none, no list or the page hidden (§5.4) → no-op. When a stop ends a channel still resolving over an older one still playing, the older one is kept: its picture and its banner's channel are what the screen had tuned. A `play()` refused while hidden keeps its own item, which the screen moved to. A film kept has no list: no-op, as while it plays. `zapTarget(base, step)`; the banner is set synchronously (≤ 100 ms, AC3); the settle timer (`settleMs`, 400) restarts. When it fires: if the target is the channel playing now, nothing (the burst came back); else an attempt starts with marks `{ input: last press, settled: now }`. Only the last target's stream is requested (AC3). While the newest attempt is `playing`, its channel plays until then (03 §4.5).

### 8.2 A press while nothing is watched yet
Until the newest attempt reaches its first frame, a zap or previous-channel press aborts it at once (then T15): it isn't watched yet, and freeing the slot early helps a provider slow to free it (U5). The state may then be `idle` with a banner until the settle ends.
- During `starting` or `recovering`: T6 or T13 with `zap`.
- While it still resolves or creates its engine (steps 1–4), an older channel's hold may still show `playing`. The press releases that hold too (T8 with `zap`): the attempt would have released it and loaded its own stream within moments, a channel the user has moved past (US-20 AC3, review of PR #36). A burst that comes back to that older channel requests it again after the settle, as it does after a press during `starting`.

### 8.3 Previous channel
History `{ previous, current }` of live contexts, updated when a context reaches `starting` with another item. `previousChannel()` targets `previous`, whole (its own list), through the same settle path; again goes back (US-22 AC1, AC2). No previous, or VOD: no-op.

PLY-28 (ADR-0020 §3.9): "another item" and the settle check's "the channel playing now" compare the item the person chose, `sameChosen`: `(origin?.accountId ?? accountId, origin?.itemKey ?? itemKey)`. A copy from another account that starts takes its failed origin's place, so previous channel goes to the channel before the failed one, and back to the copy replays the copy's context whole. The same-channel adopt (§8.5) and the hidden page's refusal keep comparing a context's own account and key (`sameChannel`). A zap from a copy walks the origin's list with no origin, from `entry.accountId ?? origin?.accountId ?? accountId` (`contextAt`). The player's own copy of this history (ui `features/player/zapping.ts`) compares the same way.

With a target pending, the base is that target, as for `zap()`: if it is the history's current channel (a burst that came back), the target is `previous`; otherwise it is `current`. So a second quick press, or a press after a zap that hasn't settled, goes back to the channel playing, and the settle then requests nothing.

### 8.4 The banner
Set by `play()` (live), `zap()` and `previousChannel()`; null on `play()` of VOD and on `stop()`. It stays during the attempt and on failure (it names the channel). Each set is a new object; the UI hides it after 4 s and shows it again on the next value (US-23 AC1). With `deps.nowNext`, the zapper asks for the banner's channel with the account it plays from (`ctx.accountId`: a copy's or a grouped entry's, never the account in use's by default; PLY-28, ADR-0020 §4.8; aborted when the banner changes) and, if the banner still shows it, sets a copy with `nowNext`; no data or an error adds nothing (US-23 AC2, AC3).

### 8.5 The same live channel
`play(ctx)` for the live channel already playing or being started (same `accountId` and `itemKey`) adopts `ctx` (its zap list, its `langHint`) with no new stream: `playing` → `playing` (T7), or `starting` → `starting` with the same route and `since` (T4; `Attempt.adopt`). While starting, the attempt goes on, and this `play()` settles with it, at T5 or on failure. `recovering` (PLY-01b) adopts the same way.

## 9. "Still watching?" (US-47 AC2)
- `lastInput`: every `InputSource` event (the listener never consumes), every tap, click, mouse move or wheel turn the optional `activity` source reports (US-47: the frozen `InputSource` sends key presses only, so on the Fold 4 and a laptop a person tapping or moving the mouse would otherwise be asked after 4 h; the web root passes platform-web's `createPointerActivity`), and every user-driven call (`play`, `zap`, `previousChannel`, `togglePause`, `unmute`, `seekBy`, `seekTo`, `selectAudio`, `selectText`, `confirmStillWatching`).
- The count runs while a live context is `starting`, `playing` or `recovering`. One timer, due at `lastInput + liveIdleMs` (4 h); if input came since, it re-arms for the rest, so key presses don't churn timers.
- Due: `stillWatching = { deadline: now + 60 s }` and a deadline timer → `stop('idle-timeout')`.
- `confirmStillWatching()`: null, and the count restarts. Input while open doesn't close it; the dialog's buttons do (a tap goes to the dialog's scrim, not the picture).
- **The question on screen** (US-47, L6): the player's `still-watching.tsx` opens the shell's Dialog while `stillWatching` is set, in 05's words (English and French): Continue (focused) and Back answer it; Stop leaves the player (`stop('back')`); at the deadline the controller stops and the dialog closes, and the player's panel ("Playback stopped", Play again) takes the focus.
- Closed and timers cancelled on `stop()`, when the content is not live, and on `dispose()`. VOD has no 4-hour rule.

### 9.1 The watchdog (GA-4; PLY-01e)
A device that doesn't report `hidden` when it leaves the app (03 §1.4 GA-4: a TV switching input or going to its Home screen) must still let the stream go. Whether any device needs it is UNVERIFIED (Gate 0 did not run, OD-08).
- **When it counts:** the state is `playing` and the user didn't pause it. A pause the platform made counts (the engine's `pause` with no `togglePause()` before it: a TV that stops the picture, an audio interruption). The user's pause (`togglePause()` on VOD) doesn't, until the engine plays again; a long user pause is PLY-01b's (US-46 AC2). Not in `starting` (the 15 s start timeout covers it) nor in `recovering` (PLY-01b's three bounded tries), but for a stream that the platform had paused: its count goes on through the tries, or a line that breaks every few seconds would keep the provider's stream for nobody; `releasing`, `idle` and `failed` hold nothing.
- **Signs of life:** every `timeupdate` of the holder's engine while it plays, and the inputs of §9 (every `InputSource` event, every `activity` report and user-driven call). One timer, due at the last sign + `watchdogMs` (30 s, `WATCHDOG_MS`), re-armed for the rest when it fires early, so a playing stream arms one timer per 30 s. Entering `playing`, or playing again after the user's pause, starts a fresh count.
- **Due:** logs `playback: watchdog` (kind, id, `quietMs`, and the engine, which there is none of between two tries) and calls `stop('hidden')`: the path, the `observer.releasing` and the release of a hidden page (§5.2 G5). Nothing restarts afterwards (US-47 AC3).
- **Off:** `timings.watchdogMs: 0`. The specs whose fake engines play for hours with no `timeupdate` (`idle.test.ts`) turn it off; `watchdog.test.ts` runs the default, "Still watching?" included.
- A stall moves the state to `recovering` after 8 s live or 10 s VOD (§7.1), long before the watchdog's 30 s, and the watchdog doesn't count in `recovering` then.
- **The adapter** (platform-web `createWebLifecycle`, PLY-01e) fires `hidden` once per hiding, on `visibilitychange` to hidden or `pagehide`, whichever comes first, and `visible` once on the way back (`visibilitychange`, or `pageshow` from the back/forward cache); `frozen` and `resumed` on `freeze` and `resume`. Its listeners run inside the browser's event, so G6 holds: the source is gone before the handler returns. It logs which event hid the page, for the owner's device test.

## 10. Muted start, pause, seek, tracks, position
- **Muted (US-20b, G0-16).** Every load passes `muted: profile.startsMuted === true` (OD-08: absent everywhere), or `true` for the `blocked` reload; `playing.muted` is that value, or true after the muted start on the attached source (§6.3). `unmute()` in `playing` with `muted` calls `engine.setMuted(false)` synchronously, inside the key press's user gesture, then writes `muted: false`. Each new load starts muted again on such a profile.
- **Pause.** `togglePause()`: VOD in `playing` calls `engine.pause()` or `engine.play()`; `paused` follows the events, not the call. Live: resumes a platform pause, otherwise does nothing (LIVE-20 is Later). A rejected `play()` is logged. After more than 5 min paused, Play reopens the stream at the paused position (§7.3, T10). During a reopen's `starting` and in `recovering` it sets whether the stream opens paused (§7.3, §7.1).
- **Seek.** `seekTo`, `seekBy`: VOD in `playing`, clamped to 0..duration; the position is sampled at once. A place the engine holds is a seek in place, watched for 5 s; any other reopens the stream there (§7.3, BUG-SEEK-1). During a seek's reopen (`starting` after a first frame) a seek moves the reopen's place, `seekBy` counting from it; any other state ignores seeks.
- **Tracks.** Empty lists, null ids, `'engine'` while nothing plays. After T5 and on every `tracks` event: `PlaybackTrack`s with `trackLang` from `policy.langOf` (absent without a policy); the selected ids keep the user's pick or the current id while that track exists, else the `isDefault` one (audio: else the first; text: else null), chosen by `'engine'`. With a policy and no user pick, `choose()` gets both lists and the selected audio id, and its answer is applied through `selectAudio`/`selectText`, never a reload (ADR-0005 §7), as `'auto'`, or as `'user'` where the answer says so (the item's remembered choice); a late answer is dropped. `selectAudio`/`selectText` ignore unknown ids, mark `'user'` and call `policy.remember` with the track's place in its list (-1 for subtitles off) (US-44 AC1, AC2, AC7).
- **Position.** `{ current, duration? }` from `timeupdate`, at most every 250 ms; forced at T5, a seek and a pause; `{ current: 0 }` when nothing plays, except during recovery and a reopen, which show the last position known (`PositionModel.show`); equal values notify nobody. `duration` comes from `engine.duration()` for VOD only: live has none, whatever the engine reports (a live `<video>` says `Infinity`).

### 10.1 Track preferences (PLY-01f)
`createTrackPolicy({ log, clock, prefs?, memory? })` is the `TrackPolicy`; the root passes it as `deps.tracks`. `prefs` is the device setting `playback.trackPrefs` (`TrackPreferences`, read at each choice; default `DEFAULT_TRACK_PREFERENCES`), `memory` the `LibraryRepository`'s `itemPrefs` and `setItemPrefs` (without it nothing is remembered). ADR-0019 §6, in its order:

| Step | Rule | Answer |
|---|---|---|
| 1 | The item's remembered choice, if a track with the same `lang` and `label` is still there (at its remembered place if it can be). Subtitles off (`textTrack: null`) counts | That id, or `null`, credited to `'user'` |
| 2 | Audio: the first track whose language is in the audio order (FR → AR → EN) | Its id; none: no `audioId`, the engine's stays (US-44 AC4) |
| 3 | The audio's language: the chosen track's, else the selected one's; a track with no language (no code, or `und`, and no recognised name): the category hint, `ctx.langHint` or its zap entry's. `sub` → other; else `fr`, `ar`, `en` or `dub-ar` → preferred; else only `other` → other; no tag → unknown. A code outside the three (`tr`, `deu`) → other | |
| 4 | Subtitles, when the list has any: other language and `autoSubtitles` → the first text track in the subtitle order (AR → FR → EN); if no text track carries any language, the one the engine shows, else the first (US-44 AC6: "on if a track exists"); otherwise, and for preferred or unknown audio → off | `textId`; no text track: none |

- **Languages** (`track-langs.ts`): `lang` as a code (`fr`, `fre`, `fra`, `fr-CA` → `fr`; `ar`, `ara`; `en`, `eng`), then `lang` as a name, then a name among the label's words after `normaliseText` ("Français", "French"; "العربية", "Arabic", "Arabe", "عربي"; "English", "Anglais"), then a label that is only a code ("FR"). A code inside a longer label doesn't count ("Audio en français" is French).
- **Remembering** (US-44 AC1, AC2): `remember` stores `{ lang, label, index }` as the engine gave them, merged with the item's other choice, in order, through `setItemPrefs`. The last item read or written is kept, so one playback's `tracks` events read storage once. A failed read or write is logged (`playback: could not read/save the item’s track choice`, no fields) and the rules apply.
- **The menus' call** (US-44a, US-44b): `chooseTrack(playback, track | null)`, over the frozen `selectAudio`/`selectText`: a track of either list by its kind, `null` for "Subtitles: Off". The menus read `PlaybackController.tracks` (both lists with `trackLang`, the selected ids and who chose them).
- **UNVERIFIED** (GA-10, G0-18): what each engine reports as the selected track, whether the provider's subtitled content carries separate tracks at all, and how hls.js treats a FORCED subtitle rendition (the policy turns it off like any other when the audio is preferred).

### 10.2 Subtitles from outside the stream (PLY-07a; OD-09 §2)
Chrome plays a film's picture and sound but shows none of the subtitle tracks inside MP4, MKV or WebM files (OD-09), so the player loads subtitles from a file on the device; v0.2's online search (PLY-07b) hands the same path its text (`OutsideSubtitles.source: 'online'`). The frozen `PlaybackController` and `PlayerEngine` have no room for them: both sides are L7 extensions feature-checked at run time, as BUG-SEEK-1's `SeekInPlace` (the contract change is written down in the PR).

- **A chunk of its own** (CHORE-SIZE-17): `subtitle-file.ts` and `subtitles.ts` are neither in the first download nor in the player's chunk. `loadSubtitleReader()` (`subtitle-reader.ts`) asks for them when a file is chosen; it rejects when they don't load, the player's toast says so, and the next file asks again. The subtitles it gives write themselves (`OutsideSubtitles.vtt(offsetSec)`), so the controller, which is in the first download, holds no writer, and no playback waits for one: a film the picker stopped starts again at once. A file is for the item it was chosen on: when it, or its reader, comes after the player was left or the screen moved to another item (Previous or Next film, Next episode, autoplay), the player drops it and says nothing.
- **Reading** (`subtitle-file.ts`, `subtitles.ts`; pure): a file over 2 MB is refused (`too-large`); the bytes are UTF-16 by their BOM, else UTF-8 when they are (`fatal` decoder, BOM dropped), else Windows-1256 when more than half of their high bytes are Arabic letters there (the bytes it shares with Windows-1252's French small letters left out), else Windows-1252. SubRip or WebVTT, told by the timing lines: cue numbers and identifiers dropped, a number just above the next timing line taken as that cue's, comma or dot decimals, hours optional; `<i>`, `<b>`, `<u>` kept, other tags dropped with their words kept, `{\an8}`-style codes dropped, entities read then `&`, `<`, `>` escaped once; cues with no words or that end before they start left out, the rest sorted by start. No cue: `no-cues`. The subtitles are named by the file, less its `.srt` or `.vtt` (the whole name when nothing else is left); the player's trigger cuts a long name to one line with an ellipsis, and the menu and the toast show it whole (05 §3).
- **The handle** (`OutsideSubtitlesControl`, which `PlaybackControllerHandle` implements; `outsideSubtitlesOf(playback)` finds it): `addSubtitles(subtitles)` for the film or episode of the last attempt (playing, loading, or stopped: a phone's file picker may hide the page) → true; false for live, nothing started, or an engine held without the extension (logged `playback: outside subtitles not offered`, its engine). Left as is: subtitles added while no engine is held (a stop by the page hidden), then played again on an engine without the extension (an hls.js route), stay listed and checked but never show; films and episodes route to html5, so this is not expected in v0.1. New subtitles are on, the offset at 0. `shiftSubtitles(deltaSec)` moves the offset to the millisecond, within ±600 s (never −0). `outsideText` is `{ track, source, offsetSec }` or null.
- **In the tracks store** (`tracks.ts`): their `PlaybackTrack` (`id: OUTSIDE_TEXT_ID`, `label`: the file's name) comes last in `text`. Added or listed while on, they are the user's pick (`'user'`): the policy is done for the playback, never sees them, still chooses the sound but no subtitles, and an engine track shown by default is turned off (`selectText(null)`) so only one shows. `selectText(OUTSIDE_TEXT_ID)` turns them on and the engine's off; `null` or an engine track turns them off (still listed). Not remembered for the item: the file goes with the session.
- **On the engine** (`outside-text.ts`): the WebVTT text with the offset applied (made once per file and offset; a cue moved before 0 is cut at 0, or left out) goes to `setOutsideText` at once when an engine of their item is attached, and again at every first frame of that item: a far seek's reopen, recovery's tries, the long-pause reload, Try again and Play again. Every load lets the old source go, and the engine's release takes the `<track>` with it. An engine that throws is logged (`playback: outside subtitles not shown`), never fatal.
- **Dropped** when another item starts (`play()`, a zap, Next episode), and on `stop('back')` or `stop('account-switch')` (the user left the player); a stop by the page hidden keeps them for Try again. Session only: the cues live in memory, nothing is stored, and no log line names the file or holds a word.
- **Which devices** (`core/capabilities/subtitle-files.ts`, data): desktop browsers, the iPhone and an Android phone or tablet (`android-browser`, its own family since OD-13); not the LG, the CHiQ launcher or the APK; `android-tv-browser` only when its user agent said a phone or a tablet (no row says so since OD-13). The player offers the file rows from this, never from the UI mode.
- **UNVERIFIED** (the owner's check): the Fold 4's picker hiding the page (the player plays on once it closes), the `accept` list on Android's and iOS's pickers, and the cues' look under `::cue` on each device.

## 11. External players (US-45, PLY-13)
`externalOptions(ctx)` = `external.options({ mode, container })`, with the item's container, or `prefs().liveFormat` for live: no URL, so a detail page can draw its buttons. `play()` never opens another app; `failed.external` lists the external kinds of the attempt's routes, in order, deduplicated, kept only if `externalOptions` offers them (`[]` after a resolve failure).

| `openExternally(option, ctx?)` | Outcome |
|---|---|
| No `ctx` and nothing playing, or `option` not in `externalOptions(ctx)` | `{ result: 'failed' }`, logged |
| Otherwise | `stop('external')` first, always (PLY-13); from the failure of the same item, the failure kept instead, as nothing in-app is held (§5.4). Then resolve the URL (`op: 'open-external'`) |
| A newer start, a zap or previous channel (not settled yet too), a stop or the page hidden since the press, the release included (`intents`, BUG-PLY-13) | `{ result: 'failed' }`, logged `external: superseded`: no other app over what the person does now, and no external holder taken from it |
| Resolve fails | `{ result: 'failed' }`, logged by code |
| `copy-link` | `{ result: 'show-link', source }`, for a selectable field; never stored or logged (US-45 AC3) |
| `vlc-ios`, `android-intent`, `launcher-bridge` | An external lease holder for Diagnostics (L6), then `external.open()` → `opened`, `unknown` (the hint after 2 s, AC1) or `failed` |

## 12. Tests
- **Fakes** (`testing/`, tested by `fakes.test.ts`):
  - `createFakeClock` (`advance`, `run`, `flush`).
  - `FakePlayerEngine` and `FakeEngineFactory` with a shared `StreamMeter`, the network log of US-20 AC4 and US-47 AC4 (open streams, `maxOpen`, `requestsSince`). It counts requests, not engines: an aborted load stays open until a `release()` called after it has finished, and a second `load()` on one engine detaches nothing (§5.3), so a missing or late release shows as two open streams. A live source reports no duration. In `hold` release mode every `release()` waits for `finishRelease()`, even with no stream open.
  - `FakeSourceProvider` and `resolverFor` (the DataClient slice).
  - Fake `Lifecycle`, `InputSource`, external port, route selector and logger; placeholder fixtures; `createPlaybackHarness`.
- **Specs** (implementation PR), each against `createPlaybackController` or `createStreamLease`, split by area:
  - `lease.test.ts`: L1–L6;
  - `controller.test.ts`: the state machine, the exits and G1–G6;
  - `attempt.test.ts`: §6;
  - `zapping.test.ts`: §8;
  - `idle.test.ts`: §9;
  - `watchdog.test.ts`: §9.1 (PLY-01e);
  - `opens-paused.test.ts` (AND-04, AM-85): §7.3's load that opens paused, and §9.1's count through the tries;
  - `media.test.ts`: §7, §10;
  - `external.test.ts`: §11, and (BUG-PLY-12) another app from a failure: Open in another app, Copy stream link and no `ctx`, the failure, its banner and its holder-free state kept, then CH+, CH− and previous channel from it, Try again, another item handed over (T20), a zap not settled dropped, the page hidden or a newer start while the URL resolves, a failed film; (BUG-PLY-13) another app and a copied link from a channel *playing*: `idle`, the other app's holder, then CH+, CH− and previous channel from that channel, the holder let go first, one stream; a burst from it, handed over twice, a zap not settled or still resolving at the press (the channel on the picture is the base), Back leaving nothing to zap from; and a zap, a `play()`, the page hidden or Back while the stream is let go or the URL resolves: no other app;
  - `page-hidden.test.ts` (BUG-PLY-12): §5.4, a late Next episode, a channel during the hidden stop's slow release, frozen then resumed while hidden, frozen alone, zaps while hidden, a late play() under a failure of the same item and of another, a key and a tap while the page counts as hidden; a failed channel, the page hidden or frozen, then CH+ and Try again on return, a zap not settled, a failed episode, Back still T20 and a failure still being let go still `idle`; (BUG-PLY-13) a channel stopped by the page hidden is the one to zap from on return, while reconnecting and with a zap still starting too, and the item of a `play()` refused;
  - `parts.test.ts`: the paths the controller hardly reaches (engine slot, a port that throws, a selector that can't remember or forget);
  - `route-selector.test.ts` (US-43): §17 on the v1 table per device family, the learned failures on the real `salon-library` (in memory), and the controller playing through the selector on the fakes;
  - `track-langs.test.ts`, `track-policy.test.ts`: §10.1 (PLY-01f), the policy alone and inside the controller on the fake engines (tracks that arrive late, a remembered choice on the next play);
  - `recovery.test.ts` (PLY-01b): §7.1 and §7.3, the busy retry of §6.5, and "Still watching?" through recovery;
  - `resume.test.ts` (PLY-01b): §7.2, the observer's moments and `createResumeSaver`;
  - `classify.test.ts` (PLY-01b, BUG-PLY-13): every step of §6.5, the rules as data, `ACCOUNT_BUSY` only with a status that says no, and `maybeRefused` only on an Active account's start with no status;
  - `seek.test.ts` (BUG-SEEK-1): §7.3's far seek, the seek's watch, a seek during the reopen and T21 (the fake engine's `held` ranges answer `canSeekInPlace`).
  - `film-recovery.test.ts` (US-46): the story's acceptance for a film and an episode: the 10-s stall to the millisecond, a network error, a media error and a refused range at once, the tries at 1, 2 and 4 s with the stream log, each loading where the film stopped (±2 s; the fakes load exactly there), "This video stopped" with Try again and Back after the third (the root's classifier, an Active account), nothing more by itself, a later stall from its own place; Play after 5 min and 1 ms paused (exactly 5 min plays on), at once, never a `play()` of the old stream; Play/Pause and a seek while the old stream is still let go (one reload, ending as asked last); a reload that fails or times out going on as recovery, never "Account in use"; a try asking only after a slow release; Back and the page hidden during the 10-s count, the wait, a try's resolve, a try's load and the long pause's reload (idle at once, nothing asked after, the place kept), and Back while the engine is slow to let go.
  - `live-reconnect.test.ts` (US-24): the story's acceptance on live: the 8-s stall to the millisecond, the tries at 1, 2 and 4 s with the stream log (each request after the previous detach), the panel after the third (read through the error table, with the root's classifier and an Active account), Next channel and Try again from it, a zap during each wait and each try's load, during a slow release and during the third failure's account check, Last channel, a burst that comes back, Stop, and a refused try.
  - `next-episode.test.ts` (US-36): §16, on a catalogue the test answers, then on the real CatalogueRepository (CORE-07b's fakes) with this controller on the harness.
  - `release.test.ts` (US-47): the story's acceptance on the fakes. The page `hidden`, `frozen` and Back at 16 moments (a channel, a film, an episode playing, a film the user paused, the URL resolving, the engine loading, the first frame awaited, a reconnect's wait and its try's load, the far seek's reopen, the long-pause reload, a zap pressed and on its way behind a slow release, a refused start waiting for its retry, "Still watching?" open, a failed channel, which the page hidden or frozen keeps on screen since BUG-PLY-12): released within the call (a slow engine warns at 2 s and keeps the lease until it lets go), the place kept, no timer left, nothing asked for 6 h after `resumed` and `visible`, one request on Play again. "Still watching?" at exactly 4 h, the 60-s deadline, Continue at its last moment, the count restarted by a key, a zap, a channel from the list and an `activity` tap (not by a timeupdate, and a tap doesn't answer an open question), the deadline during a reconnect, never for VOD. Back before the next screen: `engine.release()` within `stop('back')` and the next film's request only after the detach. The 30-s watchdog: released as hidden, a platform-paused film with its place, an `activity` tap keeping a still picture.
  - `subtitles.test.ts`, `subtitle-file.test.ts`, `outside-text.test.ts` (PLY-07a): §10.2, the parser and the encodings alone (the code pages' bytes from their own tables), then the controller on the fake engine (`setOutsideText` logged in `calls` by label, never by text): added, picked, turned off, shifted, kept across the far seek's reopen, recovery, the long-pause reload and a stop by the page hidden, dropped for another item and on Back, never touched by the policy.
- **After every spec** (`testing/spec.ts`, `afterEach(specs.verify)`, itself tested by `spec.test.ts`): stop, then no open stream, `maxOpen ≤ 1`, no request after the stop, `idle`, no timer left after `dispose()`, no `provider.example`, `USER` or `PASS` in a log line, no `USER` or `PASS` in a store value or observer payload.
- **Done in the design PR:** `transitions.test.ts`, `zap.test.ts`, `types.test.ts` (type-level), `fakes.test.ts`.
- **Engine contract tests** (PLY-01c, PLY-01d, real Chromium against QA-02's mock server) prove §5.3. PLY-01c's: `html5-engine.test.ts` (the engine alone) and `controller-html5.test.ts` (this controller over it: the muted start, release before the next start, the failed states). PLY-01e's: `lifecycle/web-lifecycle.test.ts` (the adapter on the real document and window), and the page hidden, `pagehide` and `freeze` in `controller-html5.test.ts` and `controller-hlsjs.test.ts` (released within 2 s, no request after, nothing restarts when shown). PLY-01f's, in `controller-hlsjs.test.ts` on master playlists written over the synthetic media: French audio picked over a default Arabic rendition on the same stream (one 302), Arabic subtitles shown for Turkish audio before French ones, and with no LANGUAGE in the playlist the category hint (Sub on, FR off). PLY-01b's, with short timings: in `controller-hlsjs.test.ts`, a stall (the old token's requests hang) and a drop (they fail) each recover with a second 302 and a new token, one stream at a time, none refused, and Stop during the wait asks nothing more; in `controller-html5.test.ts`, the long-pause reload (a fresh 302, the same place ±2 s) and the busy retry (the last film's slot held 2 s: refused once, retried, playing). BUG-PLY-13's: in `controller-html5.test.ts`, a film that never plays with the account Active (one quiet retry, then `STREAM_FAILED`), and the far seek's and recovery's old tokens refused by a rule of the mock (their own `403`), never by a token's age, so a slow machine changes nothing; in `controller-hlsjs.test.ts`, the same account's `403` read as busy, retried once, playing. PLY-07a's: in `html5-engine.test.ts`, the `<track>` from a `blob:` URL (loaded, left out of the source's tracks, hidden when off, replaced and its URL revoked, gone with the release, no CSP violation under the app's `media-src`); in `controller-html5.test.ts`, the cues active at their time on the element, at the shifted time after the offset, and again after a reload of the same film; in `subtitle-files.test.ts`, the self-written files of `subtitle-fixtures/` (Windows-1252, UTF-8 with BOM, Windows-1256, WebVTT) read in Chromium. US-24's, in `controller-hlsjs.test.ts`: a stalled channel's reconnect try loading (its master playlist held), then Up: the try's connection closed before the next channel's 302 (none refused), nothing more for the old channel; and a channel that stays down (its stream and every new 302 dropped): three tries, `STREAM_FAILED` with the root's classifier, nothing more by itself, then Next channel playing. BUG-SEEK-1's, on the mock's 60-s film paced at 12 or 24 kB/s with tokens that take no request after 1.5 or 5 s: in `html5-engine.test.ts`, `canSeekInPlace` and the far seek's 403 on the old token (the bug); in `controller-html5.test.ts`, a far seek (and on a provider counting every request: never two connections, a refused range at the place recovered by T21), five quick `seekBy(10)` then a drag back, each playing at its place with a fresh 302, one stream at a time, none refused, no stale token, and a seek in the buffer asking nothing. US-46's, in `controller-html5.test.ts`, on BUG-SEEK-1's slow line and 5-s tokens: a film whose line stalls (the mock's `stallStreams`: the streams given out so far stop mid-body, keeping their connections) recovers after the stall with a second 302 and a new token, playing where it stopped (±2 s), one stream at a time, none refused, no stale token, then Back during the next stall's recovery asks nothing more; and Play after a pause past `longPauseMs` and the token's life is `starting` at once, then plays at the paused place with a fresh 302 and nothing on the old token. BUG-CSP-VTT-1's: `hlsjs-engine.test.ts`, `controller-hlsjs.test.ts` and `hlsjs-track-nodes.test.ts` run under the app's `worker-src` and `media-src` and fail on any violation; the Arabic subtitles on (by `selectText` and by the track policy), then ID3 and CEA-608 samples handed to hls.js's parsing events on the same stream, and a media recovery with the subtitles on: one `<track>`, the subtitles', from `blob:`, loaded, with cues, and no metadata or captions track. US-47's, in `controller-release.test.ts` on the mock's own `release` suite with its request counters (`streamRequests`, `lastStreamRequestAt`, `lastStreamClosedAt`): a live channel hidden by `visibilitychange` and a film left by `pagehide` (the place kept), "Still watching?" unanswered (short timings), Back then a film at once, and the watchdog over a paused `<video>`: the connection closed within 2 s, no request on any stream path for 2.5 s after, and the page shown again starts nothing; Play again asks once more, never two streams, none refused.

## 13. Privacy and logging
- The `PlaybackSource` is a local of one attempt or one `openExternally` call: given to `engine.load()` or `external.open()`, or returned once for `copy-link`. Never in a state, a store, an observer payload, an error or a log (AGENTS.md rule 12; lint `salon/no-raw-stream-url-log`).
- Logs go through `Logger` with `kind`, the provider item `id`, `engine`, `via`, `reason`, `code`, `op` and the attempt number: never the URL, the source, the `ItemKey` (it holds the provider host) or a title. A caught error is logged as its `EngineError.kind` or `AppError` code and op.
- The specs check that the fake logger's text holds none of `provider.example`, `USER`, `PASS`.

## 14. Changes from 03 (accepted by the TL, review of PR #30)
1. Resolve and route before the release (§6.6).
2. Internal re-acquisitions skip `releasing` (§4.3).
3. A zap press before the newest attempt's first frame aborts at once (§8.2).
4. Transitions the US-47 diagram doesn't draw: T2, T3, T4, T7, T10, T14, T16–T20.
5. A `play()` that replaces an in-app holder releases it as `zap`.
6. `togglePause()` on live only resumes a platform pause (§10).
7. The lease frees itself when a detach rejects (L5).
8. The controller subscribes to `Lifecycle` and `InputSource` itself (03 §4.5 doesn't say who wires them).

On 4: the PRD's Starting → Failed and Recovering → Failed pass through a short `releasing`, as 03 §6.3 and ADR-0005 §5 require. On 7: logged at error level and shown in Diagnostics.

## 15. Decided in review, and still open
- **Input order** (TL: accepted). `InputSource` stops at the first consumer, so the root creates the controller before the focus engine. FE-1 and `WSK-01` record it in the composition root, ideally with a test that a consumed key still restarts the idle count.
- **`blocked`** (TL: decided by PLY-01c). The muted start on the attached source, the reload as the fallback (§6.3). UNVERIFIED on the TVs and the iPhone: only Chromium was tested.
- **No detach timeout** (TL: accepted for v0.1). The lease is never freed on a timer; a detach past 2 s logs a warning (L5).
- **Start timeout per route try** (TL: accepted). A fallback is a new start, and PRD §8 gives 15 s per stream start, so a fallback can make 30 s in total.
- **Banner on failure** (TL: accepted). It stays (§8.4); the view can hide it.
- **The far seek** (BUG-SEEK-1): why the owner's seeks failed on the Fold 4 is UNVERIFIED. A token refusing a later range fails a seek outside the buffer, and the reopen avoids it (the mock shows both). A provider that counts every request as a connection is only partly helped: Chromium plays a place (a far seek, a resume, a reopen) with two requests of one stream, its index then the range at the place, and sometimes opens the second before it lets the first go (seen with the mock while the whole suite ran, never alone). Such a provider refuses the second; after a seek, recovery's tries at the place (T21) then play it, with "Reconnecting" meanwhile. `seekWatchMs` (5 s) and `seekStallMs` (3 s) are timings the root can change. A provider whose tokens refuse any second request would also fail a resume (`startAtSec`) and the reopen; nothing shows one does.
- **"In use" on html5** (BUG-PLY-13, §6.5): a film a provider refuses because the account is in use elsewhere says "This video isn't playing", as the browser gives no status; saying more would need a probe request, which 03 §6.3 rules out. The reported connections could become evidence only by an owner decision (OD-08, OD-10).
- **After recovery's tries** (US-24, §6.5): only a 403 reads as busy, at a start any 4xx but 404; which status a real panel gives a stream past its connections, and whether it ever cuts the older stream instead (OD-10), is UNVERIFIED (GA-7, G0-5).
- **Recovery timings** (PLY-01b): the PRD's 8 s and 10 s stalls, the 1, 2, 4 s waits, the 5 min long pause and the 3 s busy retry are timings the root can change; whether a real provider frees a slot within the first wait, and how long its tokens live, is UNVERIFIED (G0-5, GA-7, OD-08).
- **The busy retry's place** (PLY-01b, TL): the controller retries (03 §6.1); 07 row 46 also lists it under US-51b, which keeps the message.
- **The page hidden while a panel shows** (US-47; decided by BUG-PLY-12): the failure stays, with its words and its channel to zap from (§5.4). Before, `failed` went to `idle` (T20) and the player showed "Playback stopped".
- **A `play()` after the page went hidden** (US-47; decided by BUG-PLY-12): the controller gates it on the `Lifecycle` and refuses it, never defers it (§5.4). UNVERIFIED on the devices: that every one fires `visible` when it shows the page again; a key or a tap counts as shown anyway.
- **The page shown again** doesn't restart live TV (05 §4.11.6, US-47 AC1: until the person presses Play).
- **A long user pause keeps its connection** until Play (PLY-01e's open point): letting it go after 5 min would need a state for "paused, nothing held".
- **"More than 5 min"** (US-46): the PRD's AC2 and this design reload after a pause longer than `longPauseMs`; a pause of exactly 5 min plays the same stream. The round's task said "5 minutes or more"; the PRD wins (AGENTS.md precedence), and the difference is one millisecond.
- **Play/Pause and seeks during "Reconnecting…"** are still ignored (§7.1): a try ends paused only if the film was paused when it broke. Whether the owner wants them to count is open (US-46 follow-up, not built).
- **UNVERIFIED:** what engines report as the selected track (GA-10); whether the TVs, the CHiQ WebView and the phones fire `visibilitychange` or `pagehide` when they leave the app, and which pointer events the Fold 4's browser sends for a tap (US-47's `activity`), and whether a TV that doesn't still stops `timeupdate`, the watchdog's premise (GA-4, PLY-01e: the adapter logs which event hid the page); `startsMuted` (G0-16, absent everywhere by OD-08); the 400 ms settle (G0-10 did not run). The owner's test of `WSK-01` on staging is the first check (OD-08).

## 16. The next episode (US-36; PRD SER-10)
`createNextEpisodes({ catalogue, itemOf, resumeAt? })` (`next-episode.ts`) works out the episode after the one playing; it plays nothing and holds no stream. The controller stays as it is: the episode is a `PlayContext` like any, and `play()` is the only way to it.

| Call | When | The details | Lane |
|---|---|---|---|
| `peek(current)` | While an episode is on screen (AC1): the player's Next episode shows only when it is known, and US-35's card will name it | `CatalogueService.seriesDetail(seriesId)` as saved (fetched once when the device has none; the repository revalidates a copy past its 24 h behind) | `background` |
| `resolve(current)` | Right before it starts: Next episode, or US-35's autoplay at zero | The same with `maxAgeMs` 6 h (AC2, `NEXT_EPISODE_MAX_AGE_MS`): fetched first when older; the saved copy if that fetch fails | `user` |

- **The rule** is CORE-09a's `episodeAfter`: the next number, then the next season, specials last (US-34 AC3); nothing after the last episode (no "watch again" in the player). The episode playing is found in the details by its ID; when a refresh no longer lists it, the place an earlier read gave it is used.
- **The context** keeps the account, the library (from the current `ItemKey`), the series and the language hint; `itemOf` gives the item's words (the player's "Series Title · S02E05"), and `resumeAt` (the library's) where an episode started before goes on, never 0. The current `startAtSec` is not carried.
- **One stream** (AGENTS.md rule 4): the caller passes `ctx` to `play()`, which replaces the holder as `zap` (§14 item 5): the episode playing is detached before the next one's URL is resolved and asked for (G1). Neither call resolves a URL, so the next episode's is first asked for when it starts (AC1). The specs show it on the real repository: the network log holds the next stream only after the previous one's release, and `resolvePlayback` has no call for it before.
- **The player** (`features/player/next-episode.ts`, `player-model.ts`) peeks on each episode it moves to and on a revalidation that changed the series; Next episode moves the screen to the next episode at once, then resolves and plays it; once an episode ended, the panel offers it first. **US-35** adds the card and "Still watching?" on the model's `next` and `playNext`, with no change here.
- **UNVERIFIED** on a real provider: whether `get_series_info` right before a stream start is ever refused or slow (GA-11; one request at most, and only when the saved copy is older than 6 h).
- **A copy from another account** (PLY-28, ADR-0020 §3.9, E3): the next episode is worked out from the origin (`origin.seriesId`, its account, its `langHint`) and plays from the origin's account with no origin; its own failure goes through the other-sources policy as any. `catalogueAccount?` (the root binds the account in use) makes an origin of another account give no next episode rather than one read from the wrong catalogue.

## 17. The RouteSelector (US-43; PRD US-43 AC1–AC3, US-28 AC1–AC4; 03 §3.7; ADR-0005 §3, §4)
`createRouteSelector({ device, profile, dataVersion, engines, clock, log, db?, server? })` (`route-selector.ts`) implements the frozen `RouteSelector` and adds `load()`, `playability(item, detail?)`, `changes` and `forgetFailure` (`RouteSelectorHandle`; L7's, no contract change). The root makes one with the controller's engine factories and the `salon-library` Db, starts `load()` without waiting (a play before it ends goes by the table alone), passes it to the controller as `routes`, and to the screens as `AppServices.playability`.

### 17.1 Routes
The capability table's first matching rule (PLT-03's `selectRule`: mode, container, the codecs the detail filled, the engine range), then, in order:
1. **Prerequisites.** A `direct` route whose engine the app lacks, or whose factory says it can't run (`isAvailable`: hls.js without Media Source Extensions), is dropped; asked once per engine. A `relay` route only where the server offers it (`features.relay`, Later).
2. **The native fallback.** When step 1 dropped every in-app route the rule listed and the element says it may play the container (`canPlayType` `maybe` or `probably`), html5 takes the first dropped route's place, `unknown` (US-43 AC1: "the built-in `<video>` when it can play the stream type").
3. **Demotions**, to the back of the list in the table's order, `unknown`, never out of it (US-28 AC4): a route with a learned failure (§17.3); an `html5` route whose container the element says it can't play (`canPlayType` ''; never a `verified` route). The answer is asked once per MIME type; the type is capability data (`mimeOf`, `core/capabilities/container-types.ts`), the table the html5 engine's error mapping reads too.

`canPlayType` never promotes a route. Chromium answers `maybe` for HLS (measured on Chromium 159 for this item: desktop Chrome has native HLS now; Chrome on Android too), so promoting would move the owner's live TV off hls.js on the Fold 4 and desktop Chrome, and its audio and subtitle renditions with it. The table decides where html5 plays live (the LG, the iPhone, desktop Safari). The controller's in-app order changes only where a rule lists two in-app routes (none in v1), so on the owner's paths it plays what it played before: live through hls.js, MP4 and MKV through html5 (Chromium says `maybe` for Matroska); what changes is the order the screens read.

### 17.2 Playability (`AppServices.playability`; US-28, US-45a)
`playability(item, detail?)`: a live channel is HLS; a film or an episode its container (the item's, else the detail's summary's) and the detail's codecs; a series has nothing to play (`plays`, no route). The answer holds the refined `routes` (the first is the main action), `engine` (what Play or "Try here anyway" starts with), `external` (the other apps listed, once each; what the device offers is `PlaybackController.externalOptions`, US-45), `externalFirst`, `container`, `codec` (a codec rule's, for "Likely no sound: AC-3"), and:

| Case, first that applies | `verdict` | `reason` | `badge` |
|---|---|---|---|
| No in-app route left | `wont-play` | `no-engine` if a prerequisite dropped one, else `codec` or `container` | the rule's, else `plays-in-external` with another app, else `format-unsupported` |
| Another app first, put there by the table | `wont-play` | `codec` or `container` | the rule's, else `plays-in-external` |
| Another app first, after a demotion | `wont-play` | `failed-before` or `device` | `plays-in-external` |
| The first in-app route failed here before | `wont-play` | `failed-before` | `format-unsupported` |
| The rule's badge is `format-unsupported` | `wont-play` | `codec` or `container` | `format-unsupported` |
| The rule has another badge | `may-not-play` | `codec` or `container` | the rule's |
| The element says it can't play the container | `may-not-play` | `device` | `may-not-play` |
| Otherwise (an `unknown` route included: US-28 AC3) | `plays` | none | none |

`badge(item, detail)` is that answer's `badge`. `changes` is bumped when the memos load or change, so a badge already drawn can be drawn again.

`playability` reads only the detail's `summary` (its container) and `codecs` (`PlayabilityFacts`), so an episode row asks with the `Episode` itself (US-28). How the screens draw the answer (US-28, `features/movie-detail/playability.ts`): the badge in words with an icon, "MKV · May not play on this device", "Likely no sound: AC-3", "AVI · Doesn't play on this device", "MKV · Didn't play on this device" for `failed-before`; `plays-in-external` says "Plays in VLC" or "Plays in another app" only where `PlaybackController.externalOptions` offers that app, and otherwise what put the app first (`device`: may not play; the table: doesn't play); `wont-play` turns the film page's first action into "Try here anyway", which plays the in-app routes as Play does (AC4).

### 17.3 Learned failures (US-28 AC3; 03 §5.3 `capabilityMemo`)
- `rememberFailure(source, engine)` keeps a `CapabilityMemo` (`profileId`, `dataVersion`, `container`, `video`, `audio`, `engine`, `failedAt`; lower case, a missing codec `''`) in memory at once and in `salon-library/capabilityMemo` (its key path is `[profileId, container, video, audio, engine]`). Never for live, never for a source with no container. Never the URL: the record has no other field, and the logs name the container and the engine.
- A memo's codec `''` was learned without one and covers every codec of that container. `resolvePlayback` gives no codecs today, so every memo covers its container on that engine, and a card and its detail page (which may know the codecs) agree.
- `load()` reads the store once: this profile's memos of this `dataVersion` (an older one is ignored, so a data fix isn't hidden by an old failure), each record checked field by field. A memo learned or forgotten while the read ran keeps the newer answer.
- `forgetFailure(source, engine)`: the controller calls it at a start's first frame (§6.1 step 8), so a container that plays again (after "Try here anyway") loses its memo, in memory and in the library. One broken file doesn't mark its container for good.
- A library that refuses logs a warning with the AppError code and goes on; without the library the memos last for the page.

### 17.4 Open
- **UNVERIFIED:** what the TVs, the iPhone and Firefox answer to `canPlayType` (an LG saying '' for Matroska shows "may not play" on MKV films there until a memo or a play says otherwise); whether the Fold 4's Chrome answers `maybe` for Matroska as desktop Chromium does (its routes don't change either way: html5 is the only in-app route for MKV).
- No memo expires: a dataVersion bump, or a play of the same container, clears them. "Clear learned failures" would belong to US-53 (data and privacy).
- US-43 AC4 (DIAG-10 records the engine of each play): the controller logs `engine` on every load and first frame, and `observer.started` receives the route; the perf log itself is CORE-14's.

## 18. Other sources (PLY-28; ADR-0020 §3, §6; OD-14 item 4, OD-15 item 4)
`createOtherSources(deps)` (`other-sources.ts`): one per app, made by the root next to the controller, its `refuse` and `movesOn` bound to the controller's hooks and `intents` to the handle's. It holds no stream, no engine, no secret and no pool hold: every try is `PlaybackController.play`, through the lease (the failed or playing stream is detached before a copy's request), and `PlayHolds` (CORE-19a), around the controller's resolver, holds the copy's session. It reads no catalogue: the finder (CORE-19c, `SourceFinder.find`) does, by title in an account's index (CORE-21) or one category at a time.

- **The setting** `playback.otherSources` (`auto` | `ask` | `off`, default `ask`), a device `Setting` in `salon-library`; `load()` reads it (a `setMode` made meanwhile wins, a value that isn't a mode is ignored); `setMode` applies at once, then writes, and puts the old value back on a failed write.
- **A run** starts on a `failed` state whose code is in `FALLBACK_TRIGGERS`, with two or more saved accounts, in `ask` or `auto`, and records that failure (`FailedPlay`) for every state until it ends (`looking`, `trying`, `offers`, `none`). The origin is `failure.ctx.origin`, else `failure.ctx`; a copy's account goes in `exclude` (a copy that failed later).
- **`auto`**: a copy at a time (`first` finds, which end 2 s after the first exact copy, or once every account has answered; CORE-21b), of the copies there then another server than the one that failed, then the one named 4K unless one failed already, then the saved order; leaving out the accounts tried, busy, out, or not taking part by their last status: expired, banned, disabled, countdown expired; `unknown` takes part), exact candidates only, 2 per account, 3 in all. `ACCOUNT_BUSY` and the account-wide failures end that account's turn; any failure moves on at once. A copy that plays ends the run (`idle`) and names its account in `notice` for 4 s. A grouped Live TV row's sources (`sourcesOf`) are tried with no find.
- **`ask`**: one `all` find, and `offers` as it answers (`looking` until it ends; CORE-21b): one per account, its best copy left, at most 3. One that is shown keeps its place; the last place is kept for an exact copy while others are looked in, and the places left go to the best of the others at the end. Three offers end the look; it goes on when a chosen one fails. `looking` says `offering` when offers may come one by one, so that the panel keeps their room from the start. `choose(offer)` plays it as a try of the run; one that fails comes back without it. Nothing plays by itself.
- **The same account's next copy** (CORE-20; OD-26; `core/app/sources/cards/DESIGN.md` §7): for a film whose card is known (`cards`), after one of `NEXT_COPY_TRIGGERS`, it is tried first in `auto` (state `trying`, `version`) and offered first in `ask`, before the find has answered (`offers`, `looking`). It takes no lookup. One that follows by itself and fails takes the run's failure and origin, unless what it follows is the copy that showed the last picture, here or in an earlier session (`choice(card).begun`). `movesOn(ctx)` says that it would follow. Without a card nothing of this happens.
- **None that failed starts by itself again** (`CHORE-CARDS-18`): a film's or an episode's copy is left out of `auto` from its `failed` state on (not `DEVICE_OFFLINE`), in every account, until the player's screen says that the person has left it (`leave`). After `ACCOUNT_BUSY` only while its account is in `busy` (`CHORE-CARDS-19`), its own account's next copy too. `choose` and `retryOrigin` don't look at it. Not a channel: one stays in the player for hours.
- **Cancelled** by a zap press, Back, a newer play or a stop while it looks or tries (`intents`, then the states): the find is aborted and nothing is requested after. `offers` and `none` wait for the states (a zap's settle, a play).
- **The marks**: an `ACCOUNT_BUSY` answer, so a refusal the engine saw (§6.5; a copy that fails on html5 no longer marks its account), puts the account in `busy` for 5 min (any mode; the list says "In use elsewhere", and it is still offered). In `auto`, an account-wide failure (`ACCOUNT_WIDE_FAILURES`; never `PROVIDER_DOWN`) marks the account out for 10 min: `refuse` fails a later start from it at once, so a zap from it requests nothing. The mark is not renewed by those refusals, and ends after 10 min, on a newer check answering Active (`status.checkedAt` past the mark's), on Try again of that account, and on a choice of one of its candidates.
- **The manual list** `list(signal)`: the origin, the source playing, and every other saved account in saved order with its copies or its word (`looking`, `not-found`, `partly`, `too-large`, `no-answer`, `expired`, `disabled`, `login-missing`) and `busy`; an `all` find aborted by `signal`, or a grouped row's sources. An episode is looked for once its place is known (`episodePlace`; the root gives `episodePlaceIn`, §7.2). `choose(row)` plays it from where a film is; the origin's own row is `retryOrigin()`.
- **Try again** `retryOrigin()`: the origin from its own account, with no origin; if it fails again, a new run starts.
- **A film's place** (ADR-0020 §3.3 item 3) is that of the play that failed: where the policy last saw it, else its own `startAtSec`; a run reads it once, when it starts, for its copies, a chosen offer and Try again. The position seen goes with its play: on `idle`, and on any state of another context than the one it was seen in and the policy's try under way. So a Start over or a Resume elsewhere of a film played earlier starts from its own place, never the earlier play's; a recovery and a reopen keep their context, so the place carries while one play lasts.
- **Another server first** (CORE-21): a run keeps the copies that failed by their stream or their server (`NEXT_COPY_TRIGGERS`, `PROVIDER_UNREACHABLE`). `auto` gives their accounts to each find (`refused`), which looks in the others on those servers last; a grouped row's sources and Ask me's offers follow the same order, the offers within a level. `ACCOUNT_BUSY` and the other account-wide failures say nothing of the server.
- **An account that doesn't answer** (CORE-21): the run's finds say `skipSilent`, so the finder doesn't ask it again for 5 min (its row is `failed` at once), and a copy known from an index or a saved list counts once its account has answered in that time (CORE-21b); `list` doesn't say it. Each find of a run gives the run as its `failure`: an account that didn't answer one of them isn't asked by the next ones. The finder follows `playback.state` itself: nothing is asked beside a start, two servers at a time beside a picture instead of three; and `list` joins the look that a run has begun for the same item. How long 22 accounts take, some of them dead: `other-sources.wait.test.ts`.
- **What `none` doesn't hide** (CORE-21): `doubt` is `partly` when an account wasn't looked at whole, is too big, didn't answer or was left out (`skipped`; busy, out or not taking part), and always for a channel; and `unsure` when `auto` found only copies that aren't `exact`. After a try the line is "Also tried", as before.
- **Logs** carry modes, tries, counts and codes: never a nickname, host, title, AccountId or URL. The screens (US-65, US-66) read the stores and word them (`lineOf` for the panel's line).
- **UNVERIFIED** on a real provider: a copy's shared timeline (±2 s), and how often a whole provider is down while one channel's 503 is not.
