# AND-00: Measure the real TV

| | |
|---|---|
| Release / milestone | Before `AND-01` (ADR-0021), and before `UI-13b` freezes the TV's stage |
| Priority, size | M; M (one agent, one throwaway branch) |
| Lane, author | L7 Playback and platform; PLT. **Exception:** this branch also writes in L1's folders (`tools/android-measure/`, one workflow), because none of it is merged |
| Reviewer | A different agent, before the owner's session: are the figures measured the right way? |
| Design PR first? | no |
| Brief written by, date | The Android architect, 2026-12-22, revised twice after review, then for two parts; review: TL |
| Status | The owner said yes on 2026-12-22 (ADR-0021 §12). Code on the branch; a second agent reviews it before the owner's session |

## 1. Goal
Find out on the CHiQ whether a web page over a native picture is fast enough, before the Android app and the new look are built on that idea. **The same two screens, with the same pictures, in Compose** tell whether going native would help at all. Nothing written here ships.

## 2. Acceptance criteria
One command prints this table with value, limit, OK or not, and saves it as JSON. **The TV can be used during the measure:** Home or Back stops the part that runs; the report says "stopped", keeps the steps that were complete, and the part can be started again without redoing the other.

| # | Measured | Limit (ADR-0021 §1.5) |
|---|---|---|
| 1 | **Focus:** from the key to the frame that shows it, pictures loading. 100 moves on Salon's list of 2,000 channels and on its wall of 5,000 films, page and Compose, each idle then over a 1080p video | P50 ≤ 100 ms, P90 ≤ 150 ms (PRD M5) |
| 1b | **Arrow held:** 100 repeats at 50 ms, 5 times on each of those; from the last repeat to the last frame that moves the focus | Median ≤ 100 ms (05 §5.3, rule 5), **and 100 rows moved in each run:** a run with fewer is reported as such, never as OK |
| 2 | **Frames lost** in 5 min of 1080p50 (15,000 frames) while the list, then the wall, moves over it, minus the same run with the WebView hidden | ≤ 1 in 1,000 (proposed). Between half and twice the limit: "do it again" (`--part 1 --again`) |
| 3 | **The video's layer** in `dumpsys SurfaceFlinger`, read about 10 times during that run | `DEVICE` each time, not `CLIENT` |
| 4 | **Memory over the video,** 5 min of moves with pictures, **page then Compose:** PSS and swap of the app, plus the WebView's renderer when it is a separate process; once a minute, highest value | ≤ 280 MB on a 1 GB TV (Google's limit); recorded on a larger one |
| 5 | 20 zaps and 3 trips Home (part 1); **2 hours** of video with the list moving (part 2) | No process killed while the app is in front. Killed in the background, normal on 1 GB: recorded, and it must come back to the same screen |
| 6 | **WebView version** | ≥ 83, read before anything else: Android 11 gets it from the store, so an old one can be updated |
| 7 | **Cold start:** 10 starts to Home's first focus, warm cache | M1: P50 ≤ 2.5 s, P90 ≤ 4 s (recorded) |
| 8 | **Yes or no:** the data worker runs from the APK · it reads 12 MB from `/native/`, with a header sent and three read · a redirect to the app's own host is refused by the network security config while its files still load | Yes, three times; what a "no" changes is in ADR-0021 §1.5 |
| 9 | **Facts:** Android, memory, `isLowRamDevice`, `isMultiProcessEnabled`, screen modes, video decoders; **which sound the TV decodes itself** (AC-3, E-AC-3, DTS: `MediaCodecList`, and `AudioCapabilities` of its speaker); **the keys the real remote sends** and their repeat rate | Recorded |

## 3. Contracts and types
None from `core/ports`; nothing in `packages/` or `apps/web` changes. Report lines, one JSON object each: `{ "t": 0, "mode": "page-video", "what": "move", "ms": 48 }`.

## 4. Doc sections that apply
ADR-0021 §1.5, §2, §3 · PRD §5.1 M1, M5 · 05 §4.6 (the TV's channel list), §5.3 rule 5 · 03 §7.3 (the CSP the app sends) · `packages/test-fixtures/mock-provider/README.md`.

## 5. Files and lane
Branch **`exp/and-00-measure-tv`**. It is reviewed as a branch, **never merged**.

```
apps/android-measure/            Gradle; one module; id household.salon.measure
  app/src/main/baseline-prof.txt     one rule for our own classes
  app/src/main/java/household/salon/measure/
    MeasureActivity.kt   one start, one step; its own keys; Home or Back = stopped; screen kept on
    PageStage.kt         transparent WebView, WebViewAssetLoader (http), CSP, SalonMeasure listener, /native/
    NativeStage.kt       Compose: Salon's channel list with its large logo, and a wall of posters; a small picture loader
    Picture.kt           Media3 on a SurfaceView under both, silent; decoder counters
    MockServer.kt        127.0.0.1:8899, in a process of its own (not counted): answers with CORS, pictures, films
    Feel.kt, Facts.kt    the person's ten minutes; row 9
    Report.kt            report.jsonl and the step's state in getExternalFilesDir(), and in Logcat
tools/android-measure/
  prepare.ts   web build, page/measure.*, the mock's answers → assets     media.sh   ffmpeg → assets/media
  on-tv.sh     the parts, run on the TV by adb's shell user               table.ts   the table, with its tests
  measure.ts   the one command (adb.ts hides the address)                 dry-run.ts   the same on an emulator, with a robot
.github/workflows/android-measure.yml    on a push to this branch; ubuntu-24.04; artifacts kept 7 days
```
**Not a debug build:** Google says that debug mode "imposes a performance cost" (`develop/ui/compose/performance`, 2026-12-21), and a slow grid would tell us wrongly that native doesn't help. So: `release`, not debuggable, R8 on, signed with the runner's throwaway debug key. The WebView's debugging port stays shut: the page's own helper (`measure.js`) signs in.

**Versions** (they build together with `compileSdk 36`; the runner's image has the tools): JDK 17, Gradle 9.9.3, build-tools 36.0.0, `minSdk 26`, `targetSdk 36`, Android Gradle Plugin 9.5.3 with its built-in Kotlin raised to 2.5.0 and the Compose compiler plugin 2.5.0, Media3 1.11.1 (`exoplayer`), androidx.webkit 1.18.0, activity-compose 1.13.0, core 1.18.0, profileinstaller 1.4.1, Compose BOM 2026.06.01 (newer ones ask for SDK 37). No third-party action besides those in `toolchain-lock.md`.

**Workflow:** `pnpm build` (the production build, as shipped) → `prepare.ts` (with `SEC-08` on the answers) → `media.sh` → `gradle assembleRelease` → size and SHA-256 → upload; then `dry-run.ts` on the runner's Android TV 11 emulator. `[full]` in the commit message runs the real durations.

## 6. How it works
- **The mock is inside the APK,** so the TV needs neither the laptop nor the Internet. `media.sh`: `testsrc2` with a moving bar, H.264 High, 1920×1080, 50 fps, about 4 Mbit/s: a 30 s MP4 in a loop, two 10 s `.ts` for zaps. **Nothing is heard:** the volume is 0, the sound is decoded all the same. `prepare.ts`: the account's answer, the categories, the 2,000 channels and the 5,000 films of the full fixture catalogue's large categories; any other request gets an empty list.
- **Pictures as heavy as real ones.** The catalogue points to `images.example`, so nothing would ever be decoded: `prepare.ts` points it to the mock instead. 200 logos (PNG, 500 × 500) and 200 posters (JPEG, 342 × 513) are drawn by ffmpeg, and each item has its own address, so none comes from a cache by luck. Compose shows the same rows, sizes and pictures, the large logo that changes at every move included.
- **The page** is today's build at `http://appassets.androidplatform.net/`. **Every start opens `/?ui=tv`** and adds the launcher's token (`SalonLauncher/1`) to the user agent; without them a WebView whose user agent lacks "TV" gets the touch layout and a phone's limits. Its account is `http://127.0.0.1:8899`, `USER`, `PASS`, typed by `measure.js`. `measure.css` makes the page's ground transparent over the video, with a plain dark veil under the words.
- **The app sends its own keys** (`dispatchKeyEvent`, one every 400 ms; held: `repeatCount` 1 to 100). `adb shell input` starts a process for each key and would disturb a weak TV; 20 moves with it check that both ways agree. The rows moved are recorded for every held run, in the page and in Compose: a stuck focus would look fast. **Back** calls `webView.goBack()`: with the launcher's token, the page takes Back from a history step.
- **One finish line.** Both start at the key's `eventTime` and end when the frame goes to the screen (`registerFrameCommitCallback`, Android 10; `Choreographer` before). Compose: focus changed, then that callback. Page: focus changed, one message to the app, `postVisualStateCallback` (the page's state is ready for the next draw), a redraw, then the same callback. The message's own cost is measured with 100 empty ones and printed beside, not subtracted. The panel's delay is left out of both.
- **Lost frames:** first `dumpsys SurfaceFlinger --latency` for the video's layer, every 2 s from start to start, in both runs (it keeps 128 frames, 2.5 s). The readings are merged by timestamp; a gap between two that don't overlap counts as "not read", never as lost. Media3's `videoDecoderCounters` beside it: they miss a frame that the compositor skipped. **If the TV doesn't give `--latency`, the result says so.**
- **The screen stays on:** Android TV starts its screensaver after 10 minutes without a person (`training/tv/playback/ambient-mode`, 2026-12-15), and the app's own keys probably don't count: `FLAG_KEEP_SCREEN_ON`. No app can stop Energy Saver: the owner checks it (§12, step 1).

**The one command,** on the laptop: `node tools/android-measure/measure.ts --apk <file> --out <a folder outside the repository>`
1. asks for the TV's address (`--pair` first asks for Android's pairing address and code), `adb connect`; reads the WebView's version and stops if it is under 83; says it when Energy Saver would switch the TV off;
2. `adb uninstall household.salon.measure` (each build has its own key), `adb install`; then the profile that Compose ships with: broadcast `INSTALL_PROFILE`, `force-stop`, `cmd package compile -f -m speed-profile`;
3. on the TV: facts, sign-in, row 8, then the person's ten minutes, which end with OK;
4. **starts part 1** (`on-tv.sh` under `nohup setsid`: the laptop can go): 10 cold starts, eight focus runs with held arrows, 20 + 20 moves by `adb shell input`, three 5-minute videos (page, hidden page, Compose), 20 zaps, 3 trips Home. **About 40 minutes, 50 if the TV is slow.**

`--part 2` starts **the 2-hour run,** when the owner chooses. `--part 1` or `--part 2` starts a stopped part again: part 1 redoes the missing steps only, part 2 is one step and restarts at zero. `--collect` pulls the files and prints the table, `--remove` does it too, then uninstalls the app and disconnects.

## 7. Test plan
- The whole command **on an emulator** (Android TV 11), on the runner then on the laptop; its figures mean nothing. The robot also cuts `adb` during part 1, stops part 1 with Back and part 2 with Home, and starts both again. The owner's session starts only after a complete dry run.
- Unit tests for the percentiles and for the parsing of `dumpsys` (samples in the branch).

## 8. Budgets
Those of §2. APK about 40 MB.

## 9. Privacy and safety notes
- No account, no provider, no Internet: placeholders and synthetic pictures only.
- **The TV's address is typed by the owner on the laptop,** at a question, not on the command line. It is never written in a file, a report, a pull request or the chat; the report holds no maker, model or serial number.
- The owner starts the command. No agent connects to the TV by itself (the plan's open question on `adb`).
- `docs/qa/and-00-results.md` gets the table, by the orchestrator: figures, Android's and the WebView's **major** versions, memory. The app's full table, with the exact versions, stays outside the repository, which is public.

## 10. Out of scope
The bridge, sign-in on the TV by hand, AC-3 and HEVC by ear and eye, frame-rate matching, the JavaScript engine that Compose would need for our core (the result says that it isn't counted), any change to the web app, any polish.

**Thrown away afterwards:** the branch, both folders, the workflow, the artifact, the app on the TV. **Kept:** the results, the list of versions that built, and, if `AND-02` wants it, the measuring part, so that `UI-20` can measure the new look the same way.

## 11. Open points
- UNVERIFIED: how the CHiQ's menu names things, and which of the two ways it has. **(a)** "USB debugging" alone opens the network too (port 5555), usual on Android TV. **(b)** A separate "Network debugging" or "Wireless debugging": then the TV shows an address with a port, and perhaps a pairing code (`--pair`; Google's own TVs have it from Android 13). Neither: a USB cable, if the TV has a port for it. Owner.
- UNVERIFIED on this TV, seen on the emulator: that the part goes on when the connection is cut (else the laptop stays connected), that `adb` may read the app's external folder (else the lines come from Logcat), and that `--latency` answers.
- The limit of row 2 is a proposal. TL.

## 12. Ce que je te demande (25 minutes, puis la télé travaille seule)
Aucun compte, aucune chaîne : seulement des images de test. **Aucun son.** Tu peux reprendre la télé quand tu veux : **Accueil ou Retour arrête la mesure,** ce qui est fini est gardé, et tu relances plus tard.

1. **(5 min) Sur la télé :** Paramètres → À propos → appuie 7 fois sur « Build » (ou « Version »). Reviens, ouvre « Options pour les développeurs », active « Débogage USB ». S'il y a aussi « Débogage réseau » ou « Débogage sans fil », active-le. Cherche « Économiseur d'énergie » : note le réglage, puis choisis « Jamais ». Les noms peuvent changer un peu.
2. **(3 min) Sur l'ordinateur :** lance la commande préparée ; elle te demande l'adresse de la télé (Paramètres → Réseau). Si la télé montre une adresse avec un port, tape-la en entier ; si elle montre aussi un code, relance avec `--pair`. N'envoie pas l'adresse dans le chat.
3. **(1 min) Sur la télé :** elle demande si elle autorise l'ordinateur. Réponds « Toujours autoriser ».
4. **(6 min) Attends :** l'application (40 Mo) s'installe, s'ouvre, entre son compte de test et se vérifie. Ne touche à rien.
5. **(8 min) Regarde, puis prends ta télécommande :** une image bouge derrière une liste. Est-ce fluide ? Vois-tu un trou, un éclair ? Ensuite deux listes, A puis B : une trentaine de flèches dans chacune, vite, lentement, puis une flèche tenue. Laquelle répond le mieux ? Tu sauras après laquelle est laquelle. Pour finir, appuie une fois sur chaque touche que l'écran te montre.
6. **(1 min) Appuie sur OK.** La **partie 1** part toute seule : **environ 40 minutes** (50 si la télé est lente). Tu peux fermer l'ordinateur.
7. **La partie 2 dure 2 heures,** quand tu veux, par exemple la nuit : la même commande avec `--part 2`. Arrêtée, elle repart de zéro.

**À la fin (1 min) :** la même commande avec `--remove`. Elle montre les résultats et enlève l'application. Remets « Économiseur d'énergie » comme avant et, si tu veux, désactive « Débogage USB ».
