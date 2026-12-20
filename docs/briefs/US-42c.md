# US-42c: Touch gestures in the player (double-tap to seek, swipe for volume, swipe to zap)

| | |
|---|---|
| Release / milestone | v0.1, round 12 (the Fold 4 part 1; OD-14 item 2) |
| Priority, size | M; M |
| Lane, author | L6 Features (`ui/features/player`); FE-2 |
| Reviewer | A different agent: FE-1 (the picture's pointer handling, the CSS budget) or PLT (the lease and the zap path); the TL for the open points |
| Design PR first? | no: it consumes frozen ports (PlaybackController, Clock) and the player's own seek and zap paths. No contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-19, from OD-14 item 2 and the round's task; review: PO |
| Status | In review (PR #15) |

## 1. Goal
The owner tests on the Fold 4 first (OD-14). On a phone the player had taps only: −10/+10 s, the volume and the next channel all needed the controls. OD-14 brings three gestures forward from Later (`NAV-08`), in touch mode only: double-tap a side of a film to seek, swipe up or down on the right half for the volume, swipe sideways on live TV to change channel. TV and desktop modes do not change.

## 2. Acceptance criteria (copied, not linked)
- **OD-14 item 2** (decisions-log, 2026-12-19; outranks 05 §5.8 and §4.11.4, which list these as Later): "double-tap the right third of the video: +10 s; the left third: −10 s (films and episodes); swipe up or down on the right half of the video: the volume, with an on-screen bar, where the browser lets a page set it (Android; not iOS Safari, whose volume is read-only); on live TV, swipe left or right: next or previous channel, through the zapping path. This replaces docs/05's swipe up/down for channels, which the volume now takes. Brightness is not offered (no web API). Swipe-down-to-close stays Later."
- **Task AC1 (seek):** in touch mode, on the video surface while no overlay or sheet is open, the double-tap seeks "through the same seek path as the ±10 s buttons (US-42's commit rules, BUG-SEEK-1's far-seek handling), with a short visual '+10 s' / '-10 s' feedback on that side; repeated double-taps add up like YouTube's (each further tap within the window adds 10 s); a single tap keeps toggling the controls as today, without a visible delay worse than about 300 ms; on live TV a double-tap does not seek."
- **Task AC2 (volume):** "an on-screen volume bar that fades out; only where the page can set the volume (feature-detect: set video.volume and read it back …); never unmute against the autoplay rules without a user gesture (a swipe is one); the chosen volume persists for the session."
- **Task AC3 (zap):** "a horizontal swipe on the video: left = next channel, right = previous channel, through US-20's zapping path (only the last of several quick swipes tunes; the lease rules unchanged), with the US-23a banner."
- **Task AC4:** "Swipes must not fight page scrolling, the seek bar or the system's edge-back gesture (ignore swipes starting within ~24 px of the left and right edges). Use Pointer Events with touch-action on the surface; ES2019 output; no new dependency." English and French for any new words.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController` (`seekTo` through the model's head and 500-ms commit, `zap`, `unmute`, `banner`), `Clock` (`after`, `monotonic`), `AppContext.video.element` (the one `<video>`). **No contract change.**
- **New, L6's own:** `gestures.ts` (framework-free recognizer: `createGestureRecognizer(clock, sink)`, `GestureSink`, `GestureOffers`, the thresholds), `touch.ts` (`createPlayerTouch(host)`: the recognizer wired to the model, the "+20 s" and volume-bar stores), `volume.ts` (`settableVolume(video)`, the session's `VolumeMemory`). `PlayerModel.touch: PlayerTouch | null` (null on TV and the desktop).

## 4. Doc sections that apply
decisions-log OD-14 item 2; 05 §4.11.1 (seek rules), §4.11.3 (zap, banner), §4.11.4 (phone player), §5.8 (touch gestures; its NAV-08 rows are superseded), §2.7 (scrims), §2.9 (motion: only opacity fades); US-42, US-20, US-23a and BUG-SEEK-1's briefs and code.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/player/**` (new `gestures.ts`, `touch.ts`, `volume.ts`, tests; `player-model.ts`, `player-screen.tsx`, `index.ts`, `types.ts`, the words, `player.module.css`, `test-support.tsx`), this brief.
- **Outside the lane:** none. The focus engine's input code is not touched: the gestures are the player's own pointer handling on its picture.

## 6. Dependencies
US-42, US-20, US-23a, BUG-SEEK-1, PLY-01a: merged. Gate 0: none (OD-08).

## 7. Test plan
- **Unit (`gestures.test.ts`, manual clock):** tap vs double-tap vs swipe; the 300-ms window and the immediate tap where no double-tap can follow (middle third, live, muted); repeated taps adding up and the run's end; the volume's direction, span and clamping; the zap's direction and minimum; the 24-px edges; a long press, a second finger, a cancelled pointer; nothing at a finger's lift where a tap answers at once (the click after it is the tap: Chrome picks the click's target after the lift, so a control shown at the lift would take it); the click after a lift the recognizer read itself taken once; a first tap a later press doesn't double run inside that press's click (or 400 ms after its lift with no click); a click's `pointerType` where it has one.
- **Component (`player-gestures.test.tsx`, the real shell and focus engine):** touch mode: a double-tap seeks ±10 s through the 500-ms commit and shows "+10 s" on its side, more taps add up, a side tap toggles the controls 300 ms later, the click after it is not a second tap; a tap's lift alone changes nothing and its click shows the controls (film, live, a muted start's sound); a mouse's click right after a finger's tap is a tap of its own; live: no seek, a swipe left zaps to the next channel with the banner, a burst tunes once; a swipe up on the right half raises `video.volume` with the bar, unmutes a muted start at the lift, does nothing where the volume is read-only, and the level comes back on the next player screen; TV and desktop ignore the same touch events.
- **Look:** a test build against the mock provider, Playwright touch emulation (`hasTouch`, `isMobile`) at 412 × 915 and 884 × 1104; TV 1920 × 1080 and desktop 1366 × 768 unchanged.
- **Device checks** (owner, Fold 4, Chrome, French): see the PR.

## 8. Budgets
CSS 29.9 / 30.0 KB gzip before this item (about 100 B left until CHORE-BUDGET-1): the feedback reuses the player's overlay, centre and chip classes; one new rule. First JS unchanged but for the feature's session object; the rest is in the lazy player chunk.

## 9. Privacy and safety notes
No URL, no log, no storage: the volume lives in memory for the page's session. Rule 4: a swipe zaps through the controller's zapper (settle delay, lease) like ▲ ▼. Rule 6: Pointer Events and `touch-action` need no secure context. Rule 8: ES2019, no flexbox gap, logical properties (the sides are physical on purpose: time runs left to right, 05 §7.7). Rule 11: the side's position is set through the CSSOM, never a style attribute in HTML.

## 10. Out of scope
Swipe down to close and brightness (OD-14: Later / none), pinch to zoom (`PLY-09`), gestures in TV or desktop mode, a horizontal swipe to seek on films, a muted icon (the sprite has none; FE-1's), the controls that stay on failure (OD-14 item 3, another item).

## 11. Open points
- UNVERIFIED on the Fold 4: the double-tap window (300 ms) and the run (700 ms) feel; Chrome's click after a tap with `touch-action: none`; the system back gesture's width; the volume read back on Chrome for Android.
- UX: a double-tap or a volume swipe hides the controls (YouTube's way), so the "+10 s" and the bar show on a clear picture; a zap swipe leaves them as the keys do.
- docs/05 §5.8 and §4.11.4 still list these gestures as Later (OD-14 outranks them): the PO updates them.
