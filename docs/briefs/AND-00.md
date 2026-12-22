# AND-00: Measure the real TV

| | |
|---|---|
| Release / milestone | Before `AND-01` (ADR-0021), and before `UI-13b` freezes the TV's stage |
| Priority, size | M; M (one agent, one throwaway branch) |
| Lane, author | L7 Playback and platform; PLT. **Exception:** this branch also writes in L1's folders (`tools/android-measure/`, one workflow), because none of it is merged |
| Reviewer | A different agent, before the owner's session: are the figures measured the right way? |
| Design PR first? | no |
| Brief written by, date | The Android architect, 2026-12-22, revised twice after review; review: TL |
| Status | Waits for the owner's yes (ADR-0021 §12, question 2). The code can be written before it |

## 1. Goal
Find out on the CHiQ whether a web page over a native picture is fast enough, before the Android app and the new look are built on that idea. **The same two screens, with the same pictures, in Compose** tell whether going native would help at all. Nothing written here ships.

## 2. Acceptance criteria
One command prints this table with value, limit, OK or not, and saves it as JSON.

| # | Measured | Limit (ADR-0021 §1.5) |
|---|---|---|
| 1 | **Focus:** from the key to the frame that shows it, pictures loading. 100 moves on Salon's list of 2,000 channels and on its wall of 5,000 films, page and Compose, each idle then over a 1080p video | P50 ≤ 100 ms, P90 ≤ 150 ms (PRD M5) |
| 1b | **Arrow held:** 100 repeats at 50 ms, 5 times on each of those; from the last repeat to the last frame that moves the focus | Median ≤ 100 ms (05 §5.3, rule 5), **and 100 rows moved in each run:** a run with fewer is reported as such, never as OK |
| 2 | **Frames lost** in 10 min of 1080p50 (30,000 frames) while the list moves over it, minus the same run with the WebView hidden | ≤ 1 in 1,000 (proposed) |
| 3 | **The video's layer** in `dumpsys SurfaceFlinger`, read 10 times while the list moves | `DEVICE` each time, not `CLIENT` |
| 4 | **Memory over the video,** 10 min of moves with pictures, **page then Compose:** PSS and swap of the app, plus the WebView's renderer when it is a separate process; once a minute, highest value | ≤ 280 MB on a 1 GB TV (Google's limit); recorded on a larger one |
| 5 | **2 hours** of video with the list moving; 20 zaps; 3 trips Home | No process killed while the app is in front. Killed in the background, normal on 1 GB: recorded, and it must come back to the same screen |
| 6 | **WebView version** | ≥ 83 |
| 7 | **Cold start:** 10 starts to Home's first focus, warm cache | M1: P50 ≤ 2.5 s, P90 ≤ 4 s (recorded) |
| 8 | **Yes or no:** the data worker runs from the APK · it reads 12 MB from `/native/`, with a header sent and three read · a redirect to the app's own host is refused by the network security config while its files still load | Yes, three times; what a "no" changes is in ADR-0021 §1.5 |
| 9 | **Facts:** Android, memory, `isLowRamDevice`, `isMultiProcessEnabled`, screen modes, decoders, audio outputs, **the keys the real remote sends** and their repeat rate | Recorded |

## 3. Contracts and types
None from `core/ports`; nothing in `packages/` or `apps/web` changes. Report lines, one JSON object each: `{ "t": 0, "mode": "page-video", "what": "move", "ms": 48 }`.

## 4. Doc sections that apply
ADR-0021 §1.5, §2, §3 · PRD §5.1 M1, M5 · 05 §4.6 (the TV's channel list), §5.3 rule 5 · 03 §7.3 (the CSP the app sends) · `packages/test-fixtures/mock-provider/README.md`.

## 5. Files and lane
Branch **`exp/and-00-measure-tv`**. It is reviewed as a branch, **never merged**.

```
apps/android-measure/            Gradle; one module; id household.salon.measure
  app/src/main/AndroidManifest.xml   LAUNCHER + LEANBACK_LAUNCHER, network config, WebView metrics and Safe Browsing off
  app/src/main/baseline-prof.txt     one rule for our own classes
  app/src/main/java/household/salon/measure/
    MeasureActivity.kt   mode: page | page-video | video | native | native-video | feel | plan (all, alone); screen kept on
    PageHost.kt          transparent WebView, WebViewAssetLoader (http), CSP, SalonMeasure listener, /native/
    NativeScreens.kt     Compose: Salon's channel list with its large logo, and a wall of posters; a small picture loader
    Picture.kt           Media3 on a SurfaceView under both; decoder counters; zap()
    MockServer.kt        127.0.0.1:8899, in a process of its own (not counted): answers with CORS, pictures, film, two .ts
    Keys.kt, Report.kt   the app presses its own keys; report.jsonl in getExternalFilesDir()
tools/android-measure/
  record.ts   answers of startMockProvider() → assets/mock      media.sh   ffmpeg → assets/media
  measure.js, measure.css   added to index.html in the assets   measure.ts   the one command
.github/workflows/android-measure.yml    on a push to this branch; ubuntu-24.04; artifact kept 7 days
```
**Not a debug build:** Google says that debug mode "imposes a performance cost" (`develop/ui/compose/performance`, 2026-12-21), and a slow grid would tell us wrongly that native doesn't help. So: `release`, not debuggable, R8 on, signed with the runner's throwaway debug key. `setWebContentsDebuggingEnabled(true)` is in the code; the report lies where `adb pull` can read it.

**Versions** (they build together with `compileSdk 36`; the runner's image has the tools): JDK 17, Gradle 9.9.3, build-tools 36.0.0, `minSdk 26`, `targetSdk 36`, Android Gradle Plugin 9.5.3 with its built-in Kotlin raised to 2.5.0 and the Compose compiler plugin 2.5.0, Media3 1.11.1 (`exoplayer`, `exoplayer-hls`), androidx.webkit 1.18.0, activity-compose 1.13.0, core 1.18.0, profileinstaller 1.4.1, Compose BOM 2026.06.01 (newer ones ask for SDK 37). No third-party action besides those in `toolchain-lock.md`.

**Workflow:** `pnpm build` (the production build, as shipped) → `record.ts` → `media.sh` (`apt-get install ffmpeg`) → copy into `assets/` → `SEC-08` on them → `gradle assembleRelease` → upload.

## 6. How it works
- **The mock is inside the APK,** so the TV needs neither the laptop nor the Internet. `media.sh`: `testsrc2` with a moving bar and a quiet tone, H.264 High, 1920×1080, 50 fps, about 4 Mbit/s: a 40 s MP4 in a loop, two 10 s `.ts` for zaps. `record.ts`: the account's answer, the categories, the 2,000 channels and the 5,000 films of the full fixture catalogue's large categories; any other request gets an empty list.
- **Pictures as heavy as real ones.** The catalogue points to `images.example`, so nothing would ever be decoded: `record.ts` points it to the mock instead. 200 logos (PNG, 500 × 500) and 200 posters (JPEG, 342 × 513) are drawn by ffmpeg, and each item has its own address, so none comes from a cache by luck. Compose shows the same rows, sizes and pictures, the large logo that changes at every move included.
- **The page** is today's build at `http://appassets.androidplatform.net/`. **Every start opens `/?ui=tv`** and adds the launcher's token (`SalonLauncher/1`) to the user agent; without them a WebView whose user agent lacks "TV" gets the touch layout and a phone's limits. Its account is `http://127.0.0.1:8899`, `USER`, `PASS`, typed by `measure.ts` through the WebView's debugging port (`tools/smoke-old-chromium/cdp.ts`). `measure.css` makes the page's ground transparent over the video, with a plain dark veil under the words.
- **The app sends its own keys** (`dispatchKeyEvent`, one every 400 ms; held: `repeatCount` 1 to 100). `adb shell input` starts a process for each key and would disturb a weak TV; 20 moves with it check that both ways agree. The rows moved are recorded for every held run, in the page and in Compose: a stuck focus would look fast. **Back** calls `webView.goBack()`: with the launcher's token, the page takes Back from a history step.
- **One finish line.** Both start at the key's `eventTime` and end when the frame goes to the screen (`registerFrameCommitCallback`, Android 10; `Choreographer` before). Compose: focus changed, then that callback. Page: focus changed, one message to the app, `postVisualStateCallback` (the page's state is ready for the next draw), a redraw, then the same callback. The message's own cost is measured with 100 empty ones and printed beside, not subtracted. The panel's delay is left out of both.
- **Lost frames:** first `dumpsys SurfaceFlinger --latency` for the video's layer, every 2 s from start to start, in both runs (it keeps 128 frames, 2.5 s). The readings are merged by timestamp; a gap between two that don't overlap counts as "not read", never as lost. Media3's `videoDecoderCounters` beside it: they miss a frame that the compositor skipped. **If the TV doesn't give `--latency`, the result says so.** Between half and twice the limit, both runs are done again.
- **The screen stays on:** Android TV starts its screensaver after 10 minutes without a person (`training/tv/playback/ambient-mode`, 2026-12-15), and the app's own keys probably don't count: `FLAG_KEEP_SCREEN_ON`. No app can stop Energy Saver: the owner checks it (§12, step 1).

**The one command,** on the laptop: `node tools/android-measure/measure.ts --tv <lan-address> --apk <file> --out <a folder outside the repository>`
1. `adb connect`, `adb uninstall household.salon.measure` (each build has its own key), `adb install`; then the profile that Compose ships with: broadcast `INSTALL_PROFILE`, `force-stop`, `cmd package compile -f -m speed-profile`;
2. first start, signs in, checks row 8, then waits in `feel` mode for the person;
3. starts `plan`, which runs alone for about 3 h: cold starts, focus and held arrow (eight runs), 10 + 10 min of video, 10 min of memory in Compose, zaps, Home, 2 hours. A small script on the TV (`nohup`) starts and stops the app and takes `dumpsys`;
4. `--collect` pulls the files, prints the table, uninstalls the app and disconnects.

## 7. Test plan
- The whole command, first **on an emulator** on the laptop (its figures mean nothing), then on the Fold if the owner wants. The owner's session starts only after a complete dry run.
- Unit tests for the percentiles and for the parsing of `dumpsys` (samples in the branch).

## 8. Budgets
Those of §2. APK about 45 MB.

## 9. Privacy and safety notes
- No account, no provider, no Internet: placeholders and synthetic pictures only.
- **The TV's address is typed by the owner on the laptop.** It is never written in a file, a report, a pull request or the chat; neither is the TV's serial number.
- The owner starts the command. No agent connects to the TV by itself (the plan's open question on `adb`).
- `docs/qa/and-00-results.md` gets the table, by the orchestrator: figures, Android and WebView versions, memory.

## 10. Out of scope
The bridge, sign-in on the TV by hand, AC-3 and HEVC by ear and eye, frame-rate matching, the JavaScript engine that Compose would need for our core (the result says that it isn't counted), any change to the web app, any polish.

**Thrown away afterwards:** the branch, both folders, the workflow, the artifact, the app on the TV. **Kept:** the results, the list of versions that built, and, if `AND-02` wants it, the measuring part, so that `UI-20` can measure the new look the same way.

## 11. Open points
- UNVERIFIED: how the CHiQ's menu names "USB debugging" and Energy Saver, and whether it accepts `adb connect` on port 5555 (Android's own wireless pairing exists on TVs from Android 13 only). If it refuses: a USB cable, if the TV has a port for it. Owner.
- UNVERIFIED: that `nohup` survives a cut connection on this TV (else the laptop stays connected), and that its `adb pull` reads the app's external folder (else the app prints its report to Logcat). PLT, on the emulator first.
- The limit of row 2 is a proposal. TL.

## 12. Ce que je te demande (25 minutes, puis la télé travaille seule environ 3 heures)
Aucun compte, aucune chaîne : seulement des images de test. **Baisse le son de la télé :** un petit bip tourne pendant des heures.
1. **(5 min) Sur la télé :** Paramètres → À propos → appuie 7 fois sur « Build » (ou « Version »). Reviens, ouvre « Options pour les développeurs », active « Débogage USB » (ou « réseau »). Cherche aussi « Économiseur d'énergie » : note le réglage, puis choisis « Jamais ». Les noms peuvent changer un peu.
2. **(3 min) Sur l'ordinateur :** lance la commande préparée et tape l'adresse de la télé (Paramètres → Réseau). Ne l'envoie pas dans le chat.
3. **(1 min) Sur la télé :** elle demande si elle autorise l'ordinateur. Réponds « Toujours autoriser ».
4. **(6 min) Attends :** l'application (45 Mo) s'installe, s'ouvre, entre son compte de test et se vérifie. Ne touche à rien.
5. **(8 min) Regarde, puis prends ta télécommande :** une image bouge derrière une liste. Est-ce fluide ? Vois-tu un trou, un éclair ? Ensuite deux listes, A puis B : une trentaine de flèches dans chacune, vite, lentement, puis une flèche tenue. Laquelle répond le mieux ? Tu sauras après laquelle est laquelle. Pour finir, appuie une fois sur chaque touche que l'écran te montre.
6. **(1 min) Appuie sur OK** et laisse la télé allumée environ 3 heures, sans toucher la télécommande. Laisse aussi l'ordinateur allumé.

**À la fin (1 min) :** lance la même commande avec `--collect`. Elle montre les résultats et enlève l'application. Remets « Économiseur d'énergie » comme avant et, si tu veux, désactive « Débogage USB ».
