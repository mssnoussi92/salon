# AND-00: Measure the real TV

| | |
|---|---|
| Release / milestone | Before `AND-01` (ADR-0021), and before `UI-13b` freezes the TV's stage |
| Priority, size | M; M (one agent, one throwaway branch) |
| Lane, author | L7 Playback and platform; PLT. **Exception:** this branch also writes in L1's folders (`tools/android-measure/`, one workflow), because none of it is merged |
| Reviewer | A different agent, before the owner's session: are the figures measured the right way? |
| Design PR first? | no |
| Brief written by, date | The Android architect, 2026-12-22, revised twice after review, then for two parts; review: TL. **2026-12-23:** what the dry runs and the code's review changed |
| Status | **Done** (2026-12-24): [the results](../qa/and-00-results.md). Two things differ from this brief: part 2 ran Compose, not the page, and a part 3 measured the page without its effects and a bare page |

## 1. Goal
Find out on the CHiQ whether a web page over a native picture is fast enough, before the Android app and the new look are built on that idea. **The same two screens, with the same pictures, in Compose** tell whether going native would help at all. Nothing written here ships.

## 2. Acceptance criteria
One command prints this table with value, limit, OK or not, and saves it as text and JSON. **The TV can be used during the measure:** Home or Back stops the part that runs; the report says "stopped", keeps the steps that were complete, and the part can be started again without redoing the other.

| # | Measured | Limit (ADR-0021 §1.5) |
|---|---|---|
| 1 | **Focus:** from the key to the frame that shows it, pictures loading. 100 moves on Salon's list of 2,000 channels and on its wall of 5,000 films, page and Compose, each idle then over a 1080p video | P50 ≤ 100 ms, P90 ≤ 150 ms (PRD M5) |
| 1b | **Arrow held:** 100 repeats at 50 ms, 5 times on each of those; from the last repeat to the last frame that moves the focus | Median ≤ 100 ms (05 §5.3, rule 5), **and 100 rows moved in each run:** a run with fewer is reported as such, never as OK |
| 2 | **Frames lost** in 5 min of 1080p50 (15,000 frames) while the list, then the wall, moves over it, minus the same run with the WebView hidden and idle | ≤ 1 in 1,000 (proposed). Between half and twice the limit: "do it again" (`--part 1 --again`). **Never "OK" when more than 5 % of the run wasn't read (15 s of 5 minutes), or under 90 % of the film played;** a film that stops under the page only is a "no" for the page |
| 3 | **The video's layer** in `dumpsys SurfaceFlinger`, read about 10 times during that run | `DEVICE` each time, not `CLIENT` |
| 4 | **Memory over the video,** 5 min of moves with pictures, **page then Compose:** PSS and swap of the app, plus the WebView's renderer when it is a separate process; once a minute (every 5 minutes in part 2), highest value | ≤ 280 MB on a 1 GB TV (Google's limit); recorded on a larger one |
| 5 | 20 zaps and 3 trips Home (part 1); **2 hours** of video with the list moving (part 2): the share of the film played, the player's errors, frames dropped in the first and the last 5 minutes, Android's word on the heat | No process killed while the app is in front; **2 hours: 98 % of the film or more (proposed), no error.** Killed in the background, normal on 1 GB: recorded, and it must come back to the same screen |
| 6 | **WebView version** | ≥ 83, read before anything else: Android 11 gets it from the store, so an old one can be updated |
| 7 | **Cold start:** 10 starts to Home's first focus, warm cache | M1: P50 ≤ 2.5 s, P90 ≤ 4 s (recorded) |
| 8 | **Yes or no:** the data worker runs from the APK · it reads 12 MB from `/native/`, with a header sent and three read · a redirect to the app's own host is refused by the network security config while its files still load | Yes, three times; what a "no" changes is in ADR-0021 §1.5 |
| 9 | **Facts:** Android, memory, `isLowRamDevice`, `isMultiProcessEnabled`, screen modes, video decoders; **which sound the TV decodes itself** (AC-3, E-AC-3, DTS: `MediaCodecList`, and `AudioCapabilities` of its speaker); **the keys the real remote sends** and their repeat rate | Recorded |

## 3. Contracts and types
None from `core/ports`; nothing in `packages/` or `apps/web` changes. Report lines, one JSON object each: `{ "t": 0, "token": "1-focus-page-list-true-<start>", "step": "focus", "what": "move", "ms": 48 }`. The token names the part, the step and one start of it: a stopped or repeated step never mixes with another.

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
    Report.kt            the report and the step's state, spoken in Logcat (tags SalonMeasure, SalonState)
tools/android-measure/
  prepare.ts   web build, page/measure.*, the mock's answers → assets     media.sh   ffmpeg → assets/media
  on-tv.sh     the parts, run on the TV by adb's shell user               table.ts   the table, with its tests
  measure.ts   the one command (adb.ts hides the address), with its tests against a fake TV (fake-adb.sh)
  dry-run.ts   the same on an emulator, with a robot                      LISEZ-MOI.txt   the owner's text (§12)
.github/workflows/android-measure.yml    on a push to this branch; ubuntu-24.04; artifacts kept 7 days
```
**Not a debug build:** Google says that debug mode "imposes a performance cost" (`develop/ui/compose/performance`, 2026-12-21), and a slow grid would tell us wrongly that native doesn't help. So: `release`, not debuggable, R8 on, signed with the runner's throwaway debug key. The WebView's debugging port stays shut: the page's own helper (`measure.js`) signs in.

**Versions** (they build together with `compileSdk 36`; the runner's image has the tools): JDK 17, Gradle 9.9.3, build-tools 36.0.0, `minSdk 26`, `targetSdk 36`, Android Gradle Plugin 9.5.3 with its built-in Kotlin raised to 2.5.0 and the Compose compiler plugin 2.5.0, Media3 1.11.1 (`exoplayer`), androidx.webkit 1.18.0, activity-compose 1.13.0, core 1.18.0, profileinstaller 1.4.1, Compose BOM 2026.06.01 (newer ones ask for SDK 37). No third-party action besides those in `toolchain-lock.md`.

**Workflow:** `pnpm build` (the production build, as shipped) → `prepare.ts` (with `SEC-08` on the answers) → `media.sh` → `gradle assembleRelease` → size and SHA-256 → upload; then `dry-run.ts` on the runner's Android TV 11 emulator. `[full]` in the commit message runs the real durations.

## 6. How it works
- **The mock is inside the APK,** so the TV needs neither the laptop nor the Internet. `media.sh`: `testsrc2` with a moving bar, H.264 High, 1920×1080, 50 fps, about 4 Mbit/s: a 30 s MP4 in a loop, two 10 s `.ts` for zaps. **Nothing is heard:** the volume is 0, the sound is decoded all the same. `prepare.ts`: the account's answer, the categories, the 2,000 channels and the 5,000 films of the full fixture catalogue's large categories; any other request gets an empty list.
- **Pictures as heavy as real ones.** The catalogue points to `images.example`, so nothing would ever be decoded: `prepare.ts` points it to the mock instead. 200 logos (PNG, 500 × 500) and 200 posters (JPEG, 342 × 513) are drawn by ffmpeg, and each item has its own address, so none comes from a cache by luck. Compose shows the same rows, sizes and pictures, the large logo that changes at every move included, **and wears the same paint** (`UI-13a`: colours, halo, frames, plates) in Android's own font.
- **The page** is `main`'s build, the new look's paint included, at `http://appassets.androidplatform.net/`. **Every start opens `/?ui=tv`** and adds the launcher's token (`SalonLauncher/1`) to the user agent; without them a WebView whose user agent lacks "TV" gets the touch layout and a phone's limits. Its account is `http://127.0.0.1:8899`, `USER`, `PASS`, typed by `measure.js`. `measure.css` makes the page's ground transparent over the video, with a plain dark veil under the words. Android's own highlight of a focused view is switched off (`defaultFocusHighlightEnabled`): after a real key it lays 30 % of white over the whole page; `AND-02` needs the same.
- **The app sends its own keys** (`dispatchKeyEvent`, one every 400 ms; held: `repeatCount` 1 to 100). `adb shell input` starts a process for each key and would disturb a weak TV; 20 moves with it check that both ways agree. The rows moved are recorded for every held run, in the page and in Compose: a stuck focus would look fast. **Back** calls `webView.goBack()`: with the launcher's token, the page takes Back from a history step.
- **One finish line.** Both start at the key's `eventTime` and end when the frame goes to the screen (`registerFrameCommitCallback`, Android 10; `Choreographer` before). Compose: focus changed, then that callback. Page: focus changed, one message to the app, `postVisualStateCallback` (the page's state is ready for the next draw), a redraw, then the same callback. The message's own cost is measured with 100 empty ones and printed beside, not subtracted. The panel's delay is left out of both.
- **Lost frames:** first `dumpsys SurfaceFlinger --latency` for the video's layer, every 2 s from start to start, in both runs (it keeps 128 frames, 2.5 s). The readings are merged by timestamp; a gap between two that don't overlap counts as "not read", never as lost, and is told. On a 60 Hz panel, if every reading is apart from the next, about half of the lost frames that stand alone are missed; a few gaps change little. Media3's `videoDecoderCounters` beside it: they miss a frame that the compositor skipped. **If the TV doesn't give `--latency`, the result says so.** A picture that stops drops nothing: the share of the film that the decoder saw is always printed.
- **Memory:** `dumpsys meminfo --local`. Without `--local` Android asks the process itself, and that alone made WebView 109's renderer crash, every time.
- **The app speaks through Logcat.** On the Android TV 11 emulator, `adb`'s shell may not read the app's external folder. Some makers silence the log: the two tags get a level of their own, cleared at the end. A log reader may end, or stay and hear nothing (seen): the script starts it again, also looks at the log's end every 10 s, and reads each step's lines once more when it ends.
- **The screen stays on:** Android TV starts its screensaver after 10 minutes without a person (`training/tv/playback/ambient-mode`, 2026-12-15), and the app's own keys probably don't count: `FLAG_KEEP_SCREEN_ON`. No app can stop Energy Saver: the owner checks it (§12, step 1).

**The one command,** on the laptop: `node measure.ts`, with the app's file beside it (else `--apk <file>`). The results go to a folder of the owner's own, never inside a git repository (`--out` changes it).
1. asks for the TV's address (`--pair` first asks for Android's pairing address and code), `adb connect`; a TV that doesn't know the laptop asks its question, and asks again at the next run; reads the WebView's version and stops if it is under 83; says it when Energy Saver would switch the TV off;
2. results already on the TV: fetches them, then asks before it starts all over (no answer is a no);
3. `adb uninstall household.salon.measure` (each build has its own key), `adb install`; then the profile that Compose ships with: broadcast `INSTALL_PROFILE`, `force-stop`, `cmd package compile -f -m speed-profile`;
4. on the TV: facts, sign-in, row 8, then the person's ten minutes, which end with OK. **The TV then starts part 1 by itself;** `--part 1` starts it without the try-out, for a remote whose key opens another app;
5. **part 1** (`on-tv.sh` under `nohup setsid`: the laptop can go), the question that decides first: 10 cold starts; the page's four focus runs with held arrows and its 20 moves by `adb shell input`; 5 minutes of video under the page, 5 with the page hidden; the same focus runs and 5 minutes for Compose; 20 zaps, 3 trips Home. **About 40 minutes** (35 on the emulator, without the try-out), **50 if the TV is slow.**

**What stops a part:** Home, Back, another app, a dark screen. A step that fails is tried once more at the end; if it fails again the part is "partial". A TV that lost its power says "cut". `--part 1` redoes the missing steps only; `--part 2`, **the 2-hour run,** is one step and restarts at zero. `--collect` fetches and prints. `--remove` does it too, uninstalls the app, **checks that it is gone** and says to switch debugging off.

**Two tables.** The owner's own has the exact versions and the codecs' names; the public one has major versions and no codec name, and it is the one on the screen. Both name their limits: one H.264 1080p50 film (no HEVC, 4K or interlaced channel), zaps without the network, Dolby and DTS as the TV declares them, heard by nobody.

## 7. Test plan
- The whole command **on an emulator** (Android TV 11), on the runner then on the laptop; its figures mean nothing. The robot also cuts `adb`, silences the log, ends and freezes the log's readers, presses Back and Home, opens another app, turns the screen off, restarts the TV in part 2, asks for `--again`, and runs the first command over finished results. A second run on the runner has the real durations. The owner's session starts only after a complete dry run.
- Unit tests for the table and the parsing of `dumpsys`; tests of the command itself with a fake TV: first connection, refused, question gone, already allowed, wrong address, asleep; keep or start all over; a stopped try-out; the end.

## 8. Budgets
Those of §2. APK about 43 MB.

## 9. Privacy and safety notes
- No account, no provider, no Internet: placeholders and synthetic pictures only.
- **The TV's address is typed by the owner on the laptop,** at a question, not on the command line. It is never written in a file, a report, a pull request or the chat; the report holds no maker, model or serial number.
- The owner starts the command. No agent connects to the TV by itself (the plan's open question on `adb`).
- `docs/qa/and-00-results.md` gets the table, by the orchestrator: figures, Android's and the WebView's **major** versions, memory. The app's full table, with the exact versions, stays outside the repository, which is public.

## 10. Out of scope
The bridge, sign-in on the TV by hand, AC-3 and HEVC by ear and eye, frame-rate matching, the JavaScript engine that Compose would need for our core (the result says that it isn't counted), the network's part of a zap, any change to the web app, any polish.

**Thrown away afterwards:** the branch, both folders, the workflow, the artifact, the app on the TV. **Kept:** the results, the list of versions that built, and, if `AND-02` wants it, the measuring part, so that `UI-20` can measure the new look the same way.

## 11. Open points
- UNVERIFIED: how the CHiQ's menu names things, and which of the two ways it has. **(a)** "USB debugging" alone opens the network too (port 5555), usual on Android TV. **(b)** A separate "Network debugging" or "Wireless debugging": then the TV shows an address with a port, and perhaps a pairing code (`--pair`; Google's own TVs have it from Android 13). Neither: a USB cable, if the TV has a port for it. Owner.
- UNVERIFIED on this TV, seen on the emulator: that the part goes on when the connection is cut (else the laptop stays connected), that its log can be read (else the app's external folder), that `--latency` answers, and that a WebView of its age draws the new paint as a recent one does.
- The limit of row 2 and the 98 % of row 5 are proposals. TL.

## 12. Ce que je te demande (25 minutes, puis la télé travaille seule)
**La télé reste à toi : tu peux la reprendre à tout moment, avec Accueil ou Retour.** Ce qui est fini est gardé, et tu continues plus tard. Pas de compte, pas de chaîne, pas de son : seulement des images de test. Les noms des menus sont écrits de mémoire. Le texte complet, avec les lignes à copier, est dans `LISEZ-MOI.txt`, à côté de la commande.

1. **(5 min) Prépare la télé :** Paramètres → Préférences relatives à l'appareil → À propos → appuie 7 fois sur « Build ». Reviens, ouvre « Options pour les développeurs », active « Débogage USB », et « Débogage réseau » ou « sans fil » s'il y en a un. « Économiseur d'énergie » : note le réglage, puis choisis « Jamais ».
2. **(3 min) Lance la commande sur l'ordinateur.** Elle demande l'adresse de la télé. Si la télé montre une adresse qui finit par « : » et un nombre, tape tout ; si elle montre aussi un code, ajoute `--pair`. Note l'adresse sur un papier : chaque commande la redemande. Ne l'envoie pas dans la conversation.
3. **(1 min) Dis oui sur la télé :** « Toujours autoriser sur cet ordinateur », puis OK. La question a disparu ? Relance, elle revient.
4. **(6 min) Attends :** l'application s'installe et se prépare. Ne touche à rien.
5. **(8 min) Prends la télécommande et suis la télé :** est-ce fluide, vois-tu un trou, un éclair ? Puis deux listes, A et B : laquelle répond le mieux ? À la fin, appuie une fois sur chaque touche que l'écran te montre. Une touche ouvre autre chose ? Ce n'est pas grave : continue avec `--part 1`.
6. **La partie 1 part toute seule :** environ 40 minutes, 50 si la télé est lente. Tu peux fermer l'ordinateur. Pour savoir si c'est fini : `--collect`.
7. **La partie 2 dure 2 heures,** quand tu veux, le soir par exemple : `--part 2`. Arrêtée, elle repart de zéro. Après, la télé ne s'éteint pas toute seule : éteins-la avec la télécommande.
8. **(2 min) À la fin :** `--remove` garde les résultats et enlève l'application. **Coupe « Débogage USB »,** et « réseau » ou « sans fil » si tu l'avais activé : sinon la télé reste ouverte au réseau. Remets « Économiseur d'énergie » comme avant. Envoie le fichier `public/resultat.txt`, pas une photo du terminal : l'adresse y est écrite.
