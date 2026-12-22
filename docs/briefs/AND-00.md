# AND-00: Measure the real TV

| | |
|---|---|
| Release / milestone | Before `AND-01` (ADR-0021), and before `UI-13b` freezes the TV's stage |
| Priority, size | M; M (one agent, one throwaway branch) |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent, before the owner's session: are the figures measured the right way? |
| Design PR first? | no |
| Brief written by, date | The Android architect, 2026-12-22; review: TL |
| Status | Waits for the owner's yes (ADR-0021 §12, question 2). The code can be written before it |

## 1. Goal
Find out on the CHiQ whether a web page over a native picture is fast enough, before the Android app and the new look are built on that idea. The same measurement on a plain native grid tells whether going native would help at all. Nothing written here ships.

## 2. Acceptance criteria
One command prints this table with value, limit, OK or not, and saves it as JSON.

| # | Measured | Limit (ADR-0021 §1.5) |
|---|---|---|
| 1 | **Focus:** key press to the first frame that shows the new focus. 100 moves in Salon's list of 2,000 channels, idle, then 100 over a 1080p video. The same on a plain Compose grid of 2,000 | P50 ≤ 100 ms, P90 ≤ 150 ms (PRD M5) |
| 2 | **Frames lost** in 10 min of 1080p50 (30,000 frames) while the list moves over it, minus the same run with the WebView hidden | ≤ 1 in 1,000 (proposed) |
| 3 | **The video's layer** in `dumpsys SurfaceFlinger`, while the list moves | `DEVICE`, not `CLIENT` |
| 4 | **Memory:** PSS and swap of the app plus the WebView's renderer, once a minute, highest value | ≤ 280 MB on a 1 GB TV (Google's limit); recorded on a larger one |
| 5 | **2 hours** of video with the list moving; 20 zaps; 3 trips Home | Same processes at the end, no `onRenderProcessGone` |
| 6 | **WebView version** | ≥ 83 |
| 7 | **Cold start:** 10 starts to Home's first focus, warm cache | M1: P50 ≤ 2.5 s, P90 ≤ 4 s (recorded) |
| 8 | **Yes or no:** the data worker runs from the APK · the worker reads `/native/ping` · a redirect to the app's own host is refused by the network security config while its files still load | Yes, three times |
| 9 | **Facts:** Android, memory, `isLowRamDevice`, screen modes, decoders (`MediaCodecList`), audio outputs | Recorded |

## 3. Contracts and types
None from `core/ports`; nothing in `packages/` or `apps/web` changes. Report lines, one JSON object each: `{ "t": 0, "mode": "page-video", "what": "move", "ms": 48 }`.

## 4. Doc sections that apply
ADR-0021 §1.5, §2, §3 (limits, address, `/native/`) · PRD §5.1 M1, M5 · 03 §7.3 (the CSP the app sends) · `packages/test-fixtures/mock-provider/README.md`.

## 5. Files and lane
Branch **`exp/and-00-measure-tv`**. It is reviewed as a branch, **never merged**.

```
apps/android-measure/            Gradle; one module; id household.salon.measure; debug build only
  app/src/main/AndroidManifest.xml   LAUNCHER + LEANBACK_LAUNCHER, network config, WebView metrics and Safe Browsing off
  app/src/main/java/household/salon/measure/
    MeasureActivity.kt   mode: page | page-video | video | grid | grid-video | feel | plan (all, alone)
    PageHost.kt          transparent WebView, WebViewAssetLoader (http), CSP, SalonMeasure listener, /native/ping
    Picture.kt           Media3 on a SurfaceView under it; decoder counters; zap()
    MockServer.kt        127.0.0.1:8899: recorded answers with CORS, the film by byte ranges, two live .ts
    GridScreen.kt        LazyVerticalGrid, 5 columns, 2,000 cards: a colour and a name, a frame on focus
    Keys.kt, Report.kt   the app presses its own keys; files/report.jsonl
tools/android-measure/
  record.ts   answers of startMockProvider() → assets/mock      media.sh   ffmpeg → assets/media
  measure.js, measure.css   added to index.html in the assets   measure.ts   the one command
.github/workflows/android-measure.yml    on a push to this branch; ubuntu-24.04; artifact kept 7 days
```
**Versions** (they build together with `compileSdk 36`; the runner's image has them all): JDK 17, Gradle 9.9.3, build-tools 36.0.0, `minSdk 26`, `targetSdk 36`, Android Gradle Plugin 9.5.3 with its built-in Kotlin raised to 2.5.0 and the Compose compiler plugin 2.5.0, Media3 1.11.1 (`exoplayer`, `exoplayer-hls`), androidx.webkit 1.18.0, activity-compose 1.13.0, core 1.18.0, Compose BOM 2026.06.01 (newer ones ask for SDK 37). No third-party action besides those in `toolchain-lock.md`.

**Workflow:** `pnpm build` (the production build, as shipped) → `record.ts` → `media.sh` (`apt-get install ffmpeg`) → copy into `assets/` → `SEC-08` on them → `gradle assembleDebug` → upload.

## 6. How it works
- **The mock stream is inside the APK,** so the TV needs neither the laptop nor the Internet for two hours. `media.sh`: `testsrc2` with a moving bar and a tone, H.264 High, 1920×1080, 50 fps, 60 s at about 4 Mbit/s, MP4, played in a loop; two 20 s `.ts` for zaps. `record.ts`: the account's answer, the categories, and the 2,000-channel category of the standard catalogue; any other request gets an empty list.
- **The page** is today's build at `http://appassets.androidplatform.net/`. Its account is `http://127.0.0.1:8899`, `USER`, `PASS`, typed by `measure.ts` through the WebView's debugging port (`tools/smoke-old-chromium/cdp.ts`; fields `server`, `username`, `password`, `submit`), then the language step. `#/live/c/<id>` opens the list.
- **`measure.css`** makes the page, the shell and the list's ground transparent over the video, with a plain dark veil under the words.
- **The app sends its own keys** (`dispatchKeyEvent`, one every 400 ms). `adb shell input` starts a process for each key and would disturb a weak TV. 20 moves with `adb shell input keyevent` check that both ways agree.
- **Focus time.** Page: `event.timeStamp` → focus changed → `requestAnimationFrame` → a `MessageChannel` message. Grid: `KeyEvent.eventTime` → focus changed → `registerFrameCommitCallback` (Android 10; `Choreographer` before). Both leave out the panel's own delay.
- **Lost frames:** Media3's `videoDecoderCounters` (dropped, rendered), and `dumpsys SurfaceFlinger --latency` where the TV gives it. The two runs send the same keys. If the result is between half and twice the limit, both runs are done again.

**The one command,** on the laptop: `node tools/android-measure/measure.ts --tv <lan-address> --apk <file> --out <a folder outside the repository>`
1. `adb connect`, `adb uninstall household.salon.measure` (each CI build has its own debug key), `adb install`;
2. signs in, checks row 8, then waits in `feel` mode for the person;
3. starts `plan`, which runs alone for about 2 h 40: cold starts, focus (four runs), 10 + 10 min of video, zaps, Home, 2 hours. Beside it, a small script on the TV (`nohup`) starts and stops the app for rows 5 and 7 and takes `dumpsys meminfo` and `SurfaceFlinger`, never during the 10-minute runs;
4. `--collect` pulls the files, prints the table, uninstalls the app and disconnects.

## 7. Test plan
- The whole command, first **on an emulator** on the laptop (its figures mean nothing), then on the Fold if the owner wants. The owner's session starts only after a complete dry run.
- Unit tests for the percentiles and for the parsing of `dumpsys` (samples in the branch).

## 8. Budgets
Those of §2. APK about 40 MB.

## 9. Privacy and safety notes
- No account, no provider, no Internet: placeholders and synthetic pictures only.
- **The TV's address is typed by the owner on the laptop.** It is never written in a file, a report, a pull request or the chat; neither is the TV's serial number.
- The owner starts the command. No agent connects to the TV by itself (the plan's open question on `adb`).
- `docs/qa/and-00-results.md` gets the table, by the orchestrator: figures, Android and WebView versions, memory.

## 10. Out of scope
The bridge, sign-in on the TV by hand, AC-3 and HEVC by ear and eye, frame-rate matching, any change to the web app, any polish.

**Thrown away afterwards:** the branch, both folders, the workflow, the artifact, the app on the TV. **Kept:** the results, the list of versions that built, and, if `AND-02` wants it, the measuring part in its debug build, so that `UI-20` can measure the new look the same way.

## 11. Open points
- UNVERIFIED: how the CHiQ's menu names "USB debugging", and whether it accepts `adb connect` on port 5555 (Android's own wireless pairing exists on TVs from Android 13 only). If it refuses: a USB cable, if the TV has a port for it. Owner.
- UNVERIFIED: that `nohup` survives a cut connection on this TV; else the laptop stays connected. PLT, on the emulator first.
- The limit of row 2 is a proposal. TL.

## 12. Ce que je te demande (15 minutes, puis la télé travaille seule)
Aucun compte, aucune chaîne : seulement une image de test, avec un petit son.
1. **(4 min) Sur la télé :** Paramètres → À propos → appuie 7 fois sur « Build » (ou « Version »). Reviens, ouvre « Options pour les développeurs », active « Débogage USB » (ou « réseau »). Les noms peuvent changer un peu.
2. **(2 min) Sur l'ordinateur :** lance la commande préparée et tape l'adresse de la télé (Paramètres → Réseau). Ne l'envoie pas dans le chat.
3. **(1 min) Sur la télé :** elle demande si elle autorise l'ordinateur. Réponds « Toujours autoriser ».
4. **(2 min) Regarde :** une image bouge derrière une liste. Est-ce fluide ? Vois-tu un trou, un éclair, une image décalée ?
5. **(5 min) Avec ta télécommande :** deux listes, A puis B. Une trentaine de flèches dans chacune, vite et lentement. Laquelle répond le mieux ? Tu sauras après laquelle est laquelle.
6. **(1 min) Appuie sur OK** et laisse la télé allumée environ 3 heures, sans toucher la télécommande. Laisse aussi l'ordinateur allumé.

À la fin, lance la même commande avec `--collect`. Elle montre les résultats et enlève l'application. Tu peux alors désactiver « Débogage USB ».
