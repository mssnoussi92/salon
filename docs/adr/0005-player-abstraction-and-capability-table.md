# ADR-0005: Player abstraction, platform engines and the capability table

- **Status:** Accepted (2026-12-07). Table values are revisited after Gate 0 (G0a, then G0b).
- **Related:** PRD US-20, US-24, US-28, US-42–US-47, `PLY-05`, `PLY-06`, E1, E3; research §3.5; architecture §3.4.5, §3.7, §4.5, §6.3; ADR-0019; decisions log OD-01

## Context
- Playback differs on every device:
  - the native `<video>` pipeline: Safari plays HLS natively. **What the LG browser's `<video>` plays (MKV, AC-3, HEVC) is UNVERIFIED until G0-1.** The LG TV's own media player handles those formats, but the discovery research and PRD G0-1 both say this is not proven for the **browser**.
  - hls.js on desktop, which needs CORS on the stream chain (UNVERIFIED, G0-4)
  - Media3 in a later Android APK
  - an external player (VLC on the iPhone)
  - the relay for MKV on the iPhone (Later)
- The provider allows **one connection**. Streams answer with a **302 to a per-request token**, so every retry must request the original URL again.
- The PRD defines one state machine (US-47), recovery rules (US-24, US-46) and release rules (US-47), and requires capabilities to be **data** (E3).
- The household watches French, Arabic and English, plus subtitled content in other languages (OD-01). **The provider sends no audio or subtitle track information** (`get_vod_info` has no `audio`, `video` or `subtitles` fields), so tracks are known only after an engine has loaded the stream.

## Decision
1. **One `PlaybackController` per app** (main thread):
   - It owns the US-47 state machine: idle, starting, playing, recovering, releasing, failed.
   - It owns a **connection lease**. A new play awaits `release()` of the current engine. `release()` resolves only when the source is detached and no further stream request can happen.
   - It owns zap coalescing with a configurable **settle delay** (default 400 ms; measured separately from the app's own share, PRD refinement A1, accepted).
   - It owns recovery: re-resolve the original URL, then reload at the saved position, waiting 1, 2 and then 4 s.
   - It owns resume saving (every 10 s, and on pause, Back, error and hidden) and the idle timeouts.
   - It owns **track selection** (decision 7).
   - **In the Android app the lease has a second lock,** in the app itself (ADR-0021 §4): one player, the old stream closed before the next one opens, whatever the page says or if the page is gone.
2. **The `PlayerEngine` port** (signatures in architecture §3.4.5):
   - Implementations: `html5` (v0.1), `hlsjs` (v0.1, lazy), `mpegts` (optional, Later), `media3` (the Android app, `AND-04`).
   - Each factory declares `presentation: 'embedded' | 'underlay' | 'native-fullscreen'`, which the controller never looks at. **`underlay`** is the Android app's: the picture is under a transparent page, there is no `<video>`, and `VideoHost` stands for a rectangle (ADR-0021 §4).
   - Engines are **lazy chunks**, never in the first download.
3. **Playback routes.** A route is `{ via: direct | relay | external, engine?, external? }`. The relay is **not an engine**: it turns the source into a same-origin HLS URL, which an engine then plays.
4. **A capability table as data** in `core/capabilities`:
   - profiles per platform family and engine version, each an ordered list of rules (mode, container, codecs), giving ordered routes plus an optional badge; each profile also carries device limits (`maxCategoryBytes`, ADR-0004 §7) and its data runtime (ADR-0008)
   - every LG browser rule starts with `confidence: 'expected'` or `'unknown'`, never `'verified'`, until G0-1 has run
   - Gate 0 changes this file only
   - at run time the `RouteSelector` refines it with `canPlayType` probes and **learned failures** (`capabilityMemo`), and drops routes whose prerequisites are missing (no relay without `features.relay`)
5. **A failure classifier** (architecture §6.3) runs **after** release. It maps a start failure to `ACCOUNT_BUSY`, `ACCOUNT_EXPIRED`, `FORMAT_UNSUPPORTED` and so on. Its last branches are tunable data per provider (U5). It never sends an extra probe request to a stream URL, because a probe could take the single connection.
6. **Stream URLs are never persisted, logged or put in routes.** The perf log records only the item's kind and ID.
7. **Track preferences** (`PLY-05`, `PLY-06` in v0.1; full rules in ADR-0019 §6):
   - Defaults: audio **FR → AR → EN**; when the chosen audio is in another language, subtitles on in the order **AR → FR → EN**. Both orders are a device setting the user can change.
   - The controller applies them **after load**, when the engine reports its tracks (`tracks` event), per engine. It never reloads the stream to change a track on `html5`. A per-item choice the user made earlier (US-44 AC1) wins.
   - When a track has no language tag (the common case), the item's **category language tags** (ADR-0019) are the hint: a category tagged FR, AR, EN or Dub AR means "audio already preferred, subtitles off"; a category tagged Sub or only another language means "turn subtitles on if a text track exists".
   - Burned-in subtitles need nothing. Whether the provider's subtitled content is burned in or a separate track is UNVERIFIED; the device test (OD-01) checks a `[مترجم]` film, an "English Sub" episode and an `.mkv` film on each device.

## Consequences
- **Positive:**
  - One place enforces the single-connection rule.
  - New engines, and the relay, are added without touching features.
  - A wrong capability is a data fix.
  - The same UI controls work on every device.
  - Language preferences work without any provider metadata.
- **Negative:**
  - A `native-fullscreen` engine (a player in its own Activity) can't show the web overlays (channel list, autoplay-next card). So it is only the way out, for a device where a page over the picture costs frames (ADR-0021 §1.5); the app's player is an `underlay`.
  - The settle delay adds to zap time (PRD refinement A1).
  - Track selection happens a moment after the first frame on some engines; the first second may play the default track.
  - UNVERIFIED: whether switching to an alternate audio rendition in hls.js opens a request the provider counts as a second connection (checked in G0b with the connection-counting mock first, then on the real provider).
- **Follow-up:**
  - Engine contract tests, run against a mock stream server that counts connections, are required for every engine. They include a stream with two audio tracks and a WebVTT subtitle track.
  - Gate 0 fills in the table (G0-1 to G0-5, GA-10 for tracks).

## Alternatives considered
- **An off-the-shelf "universal player" library (Video.js, Shaka):** rejected. They're large compared with the 150 KB budget, they don't help with LG native `<video>`, MKV or Media3, and the single-connection logic would still be ours. Shaka/DASH isn't needed.
- **`if (isIOS)` branches inside features:** rejected. It breaks E3 and makes Gate 0 results expensive to apply.
- **Caching the resolved 302 URL to speed up retries:** rejected. Tokens change on every request, and prefetching could take the slot.
- **Probing a stream before play to read its tracks:** rejected. A probe would take the single connection.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. LG browser format support marked UNVERIFIED until G0-1, and LG rules may not be `verified` before then. New decision 7: track preferences (FR → AR → EN audio; AR → FR → EN subtitles), applied after load per engine, with category language tags as the hint. Capability profiles also carry device limits and the data runtime. Release names (v0.1, Later). | CTO C-13, m-7, m-11, M-4; OD-01; OD-03; ADR-0019 |
| 2026-12-25 | Media3 comes now, in the Android app: `presentation` gains `underlay`, `VideoHost` may stand for a rectangle, and the lease has a second lock in the app. `PlayerEngine` doesn't change. Closes AR17. | `AND-01`; OD-22; ADR-0021; AM-47 |
| 2027-01-02 | `PlayerEngine.load` may open paused: the picture without the sound, until `play()`. An engine that can't, as the web's today, starts playing, and the controller pauses it at the first picture as before. | `AND-04`; ADR-0021 §5; AM-85 |
