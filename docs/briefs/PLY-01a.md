# PLY-01a: PlaybackController core

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 20) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent for the PR; the TL reviewed the design (PR #30) |
| Design PR first? | yes, done: PR #30 (design, merged after the TL's review). This brief is updated for the implementation PR. |
| Brief written by, date | PLT for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #36, merged 2026-12-08) |

## 1. Goal
Build the one `PlaybackController` that `PLY-01c` (html5), `WSK-01` and the player stories use, as the TL approved it in `packages/core/src/app/playback/DESIGN.md`: the US-47 state machine, the single-connection lease, the `release()` guarantees, the zap settle delay, previous channel, "Still watching?", muted start, tracks, external players. Every `it.todo` of the design PR becomes a real spec on fakes and a fake clock.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 20:** "**`PlaybackController` core, design PR first:** the US-47 state machine, the connection lease, the `release()` guarantees, the zap settle delay"
- **ADR-0005 §1:** "It owns the US-47 state machine: idle, starting, playing, recovering, releasing, failed." "A new play awaits `release()` of the current engine. `release()` resolves only when the source is detached and no further stream request can happen." "zap coalescing with a configurable **settle delay** (default 400 ms…)". Recovery and resume saving are `PLY-01b`.
- **PRD US-47:** AC1 "when the page is hidden … the stream stops and the player lets go of its source **within 2 s**. A film or episode position is saved first." AC2 "live playback with **no input for 4 h**, then 'Still watching?' appears. If nobody answers within 60 s, playback stops." AC3 "Leaving the player with Back always stops the stream and lets go of the source. Coming back to the player starts again with a fresh URL." AC4 "Once playback has stopped, the network log shows no further requests to stream URLs."
- **PRD US-20:** AC1 "Up plays the next channel and Down the previous one, within the list I started from … It wraps around at both ends." AC3 "the banner updates **within 100 ms** of each press, but only the **last** channel's stream is requested, 400 ms after the last press." AC4 "the previous stream is completely stopped and detached **before** the new request goes out."
- **PRD US-22:** AC1 "when I use 'previous channel' …, then A plays. Doing it again goes back to B." AC2 "It works even when A and B are in different categories."
- **PRD US-43 AC3:** "If the chosen engine fails with a format or cross-origin (CORS) error, the app tries the next option in the table once, then shows a `DIAG-03` message."
- **PRD US-45 AC3** (the outcome only): "Desktop: **Copy stream link** … the fallback shows the link in a field the user can select and copy."
- **OD-08:** no G0a device session ran: settle 400 ms, `startsMuted` absent on every profile, the live routes of 03 §3.7. Fakes and placeholder fixtures only, never a provider.
- **Checks for this PR:** every 01a transition of DESIGN.md §4.2 (T1, T2, T4–T8, T14–T20) is written in a spec, and T3 is a `stop()` that leaves `idle` as it is (T9–T13 are `PLY-01b`); after every spec `maxOpen ≤ 1`, no open stream and no request after `stop()`, no timer after `dispose()`, no `provider.example`, `USER` or `PASS` in a log line; coverage of `core/app` ≥ 85 % lines, 80 % branches; `pnpm verify` green; `pnpm knip` no worse than `main`; `pnpm build && pnpm build:check` green.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlaybackController`, `StreamLease`, `LeaseGrant`, `LeaseHolder`, `RouteSelector`, `PlaybackState`, `ReleaseReason`, `PlayContext`, `ChannelBanner`, `PlaybackTracks`, `StillWatching`, `ExternalOutcome` (ports/playback.ts); `PlayerEngine`, `PlayerEngineFactory`, `EngineFailure`, `VideoHost` (ports/player.ts); `ExternalPlayerPort`; `PlaybackSource`, `PlayTarget`; `Lifecycle`, `InputSource`, `Clock`, `Logger`; `DataClient.resolvePlayback`. **No contract change.**
- **Module surface** (PLT's own, re-exported by `@salon/core/app`): the design PR's types, plus `createPlaybackController(deps): PlaybackControllerHandle`, `createStreamLease({ log }): StreamLease` and `createBasicRouteSelector(device): RouteSelector` (the stand-in until `US-43`).
- **Internal** (not exported): the parts of `internal.ts`; a few names moved from the design PR, listed in DESIGN.md §2.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` (the approved design; §2 updated for the files as built, §12 for the specs).
- ADR-0005 §1, §3, §5, §7; 03 §3.4.5, §4.5, §4.9, §6.3, §3.7; PRD US-20, US-22, US-23, US-43 AC3, US-44, US-45, US-47.

## 5. Files and lane
- **Wrote:** `packages/core/src/app/playback/**` (`controller.ts`, `state.ts`, `lease.ts`, `engines.ts`, `classify.ts`, `zapper.ts`, `idle.ts`, `tracks.ts`, `position.ts`, `route-basic.ts`, `testing/spec.ts`, the specs), `docs/briefs/PLY-01a.md`.
- **Outside the lane:** `packages/core/src/app/index.ts` (L3), a comment only: the playback export now carries `createPlaybackController`.
- **Not touched:** `packages/core/src/{ports,domain,data}` (frozen), `docs/07` (orchestrator).

## 6. Dependencies
`CORE-01` (merged, frozen), PR #30 (merged). `CORE-04c` only through the `DataClient` type: the specs use the fake resolver. `PLY-01c` and `WSK-01` follow.

## 7. Test plan
- **Node, `core` project:** `lease.test.ts` (L1–L6), `controller.test.ts` (states, exits, G1–G6), `attempt.test.ts` (§6), `zapping.test.ts` (§8), `idle.test.ts` (§9), `media.test.ts` (§7, §10), `external.test.ts` (§11), `parts.test.ts`, `testing/spec.test.ts`; each spec ends with `testing/spec.ts`'s checks.
- **E2E:** none here; the zap and Back journeys come with `US-20` and `US-12`.
- **Device checks** (owner, on staging, after `WSK-01`): an MP4 starts; Back stops it and the network panel shows no further stream request; hiding the tab releases within 2 s.

## 8. Budgets
Banner ≤ 100 ms after a press (synchronous); the app's share of a zap ≤ 300 ms, the settle delay apart; release on hidden ≤ 2 s (nothing awaited before `engine.release()`); position ≤ 4 updates a second. In the lazy player path, not the first download.

## 9. Privacy and safety notes
The `PlaybackSource` lives only in one attempt's locals (DESIGN.md §13); logs carry kind, provider id, engine, route, reason and error code only, never the `ItemKey` or a title. Non-negotiables at risk: 4 (one stream: the lease and G1), 12 (no URL in logs or state), 6 and 8 (no secure-context API; Clock timers and Chromium 79's `AbortController` only).

## 10. Out of scope
Recovery and resume saving (`PLY-01b`), the Lifecycle adapter (`PLY-01e`), track preferences (`PLY-01f`), the RouteSelector (`US-43`), the engines (`PLY-01c`, `PLY-01d`), any UI.

## 11. Open points
- **UNVERIFIED:** what engines report as the selected track (GA-10); `hidden` on the TVs (GA-4, `PLY-01e`); `startsMuted` (G0-16); the 400 ms settle (G0-10); whether the source stays attached after `blocked` (`PLY-01c` decides, DESIGN.md §6.3). Nothing ran on a device.
- **Input order** (DESIGN.md §15): the root creates the controller before the focus engine; FE-1 and `WSK-01` record it.
- **Plan note for the DL:** 07 row 20 lists `CORE-04c` as a dependency; this item did not need it (only `WSK-01` does).
