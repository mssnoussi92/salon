# AND-04: The player of the Android app

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-02`, before `AND-05a` |
| Priority, size | M; L, in **three pull requests**: `AND-04a` the app's side, `AND-04b` the page's, `AND-04c` the phone's bars (S) |
| Lane, author | L7 Playback and platform; PLT. Two films made by L2's `tools/make-test-media`, one input in L1's `android.yml` |
| Reviewer | A different agent |
| Design PR first? | no: ADR-0021 §4 and the contract of `AND-01` are the design |
| Brief written by, date | PLT for the orchestrator, 2027-01-01 |
| Status | Done (#267, the app's side; #274, the page's; #275 and its review's two points, the phone's bars), but for the devices |

## 1. Goal
Films and channels play in the Android app with Android's own player, Media3, drawn under the page. The app keeps a second lock on the provider's one stream, which holds when the page is wrong, hidden or gone. The page then sees one more engine, `media3`, beside the web's.

## 2. Acceptance criteria
ADR-0021 §4, and "The player" in `core/ports/native.ts`. Each is a test that passes or fails:

| # | Check | PR | Proved by |
|---|---|---|---|
| 1 | A load opens only when the connection before it is closed: ten zaps, never two streams at once, counted by the provider's side. A login's line isn't counted once it is answered: the provider closes it | a | unit, emulator |
| 2 | `player.released` once for each load, when no connection is left, whoever ended it; nothing else of an older load | a | unit, emulator |
| 2b | A player that hangs in its decoder doesn't keep the next film out: after 3 s its sockets are closed by us, and its thread and its surface are never used again | a | unit (the connections), emulator (another surface) |
| 3 | A command reaches the load it names, also one that still waits; another's is dropped | a | unit |
| 4 | Hidden: closed by the app 2 s later; a load that comes meanwhile, or that was waiting, is `aborted`, then released | a | unit, emulator |
| 5 | The page loaded again, a new `hello`, a lost renderer, `app.exit`: closed at once, nobody is told | a | unit, emulator |
| 6 | MP4, MKV, MPEG-TS and HLS play, a film from a given place, a channel without an end | a | emulator |
| 7 | Sounds and subtitles are listed and chosen; a sound with no decoder is `playable: false` and another one plays; a picture with none is `decode` with `soundAlone` | a | unit, emulator |
| 8 | 401, 403, 404 and 503 come with their status, asked once; a page in place of a film is `network`; a hang is left at once; a line that breaks is taken up where it was | a | unit, emulator |
| 9 | Redirects: `http(s)`, ten at most, never from a public address to a home one, also between the parts of one load. The address that the person typed may be at home at each new try | a | unit |
| 10 | The film is seen through the page, at `player.layout`'s place; subtitles at its lift and size | a | emulator (a picture of the screen) |
| 11 | The screen stays on while it plays, not when it is paused, ended or closed | a | emulator |
| 11b | One holder of the sound: a player that hangs doesn't take it from the next; lent, it comes back to the stream that is open then; taken for good, it waits for the person; given back when nothing plays | a | unit (`SoundTest`), emulator (`OneSoundTest`) |
| 12 | Logcat has no login, token, address or file name after films, channels, errors and a crash; an address prints `<redacted>` and is forgotten at the release | a | unit, emulator |
| 13 | `media3` passes what the web's engines pass, with the fake app: load, abort, errors, seek, tracks, release | b | unit |
| 14 | The capability rows follow `hello.ok`'s facts | b | unit |
| 15 | Salon itself plays in the app: a login, a film, a channel, and Back closes each | b | unit (`start.test.ts`), emulator (`SalonTest`) |
| 16 | A phone's bars are away while a film has the whole window, don't blink at a zap, and the page's insets don't change with them | c | unit, emulator |

## 3. Contracts and types
**Frozen** (`AND-01`, ADR-0005): the `player.*` messages, `PlayerEngine`, `PlayerEngineFactory`, `EngineError`. What `AND-04` settled inside them:
- **One Media3 player for each load,** closed with it. Nothing of an older one can speak, and after a decoder's error there is always a new one.
- **The app's own connections** (`Wire.kt`), not Media3's: each is closed after use, never kept for later, and `released` means that all are gone. Media3 knows a load as `salon-media://load/<seq>`; the real address is asked for again at each new try, for a fresh token. At this level too, no load connects while another has a place, even if Android makes the window again.
- **Tries.** Before anything has come: none, the page decides (its 15 s, its one quiet retry). Later a broken line is taken up at once, then after 1 s and 2 s, and the count starts again when a try has brought something. So a provider that cuts one of two screens is asked again for as long as each stall is short, about as the web does. Never after a 4xx, but for a 404 or 410 on a piece of a playlist.
- **Errors.** Status → `http`; no answer in 20 s → `timeout`; 3xxx → `network` when Media3 reads that container, else `format`; 4xxx and 5xxx → `decode`; the rest → `network`. `code` is Media3's number.
- **A picture that doesn't come** is an error too: the app says `timeout` (1003) and closes the load when, for 5 s, Media3's own thread hasn't answered, or, for 5 s too, 2.5 s of the film are there and no first picture (`Silence.kt`). A provider that takes its time is neither, and nothing is counted while the person has paused, nor for a load that opens paused: the page's 15 s are enough there. Nor is a film that starts far after its last full picture, as a resume may: every picture since then is decoded and none shown, so while that count rises it isn't a silence (encoders' usual setting puts full pictures up to 250 apart). The page checks the account, waits its 3 s and asks once more. Without it the app was silent, and only the page's own 15 s for a start (`START_TIMEOUT_MS`) ended it. Seen on the Android 16 emulator (2027-01-02), twice in about 2,400 starts: a channel is closed while its decoder starts, and the emulator's own service for decoders falls (a null block in `C2GoldfishAvcDec::process`). The next player's thread then waits in `MediaCodec.native_setup` for good; the player after it plays. A real device has another service: UNVERIFIED there. Once the first picture is there, a thread that hangs is not looked for.
- **Tracks** are named by their place in the film (`audio:1`), the same at each opening. `isDefault` is the one that plays now, as with the web's engines. Subtitles start off.
- **Time:** twice a second, and after a seek or a pause. A channel's counts from its opening, with no length. `buffered` starts at the present place: nothing is kept behind it, or a 4K film would fill the TV's 32 MB with what was seen.
- **Buffers:** 32 MB on a TV or a small device, 64 MB elsewhere, 50 s at most.
- **Sound:** the app asks Android for it in one place, for all its players (`Sound.kt`), not Media3 for each of them. Media3 asks on each player's own thread: one that hung as it was closed asked after the next one had the sound, took it, and the next one stayed paused until the person played it. Forced on the Android 16 emulator, that was 4 rounds of 6 (2027-01-02, run 53250317415).
  - **Held** while an open stream wants to play, and 2 s longer: no other app gets it during a zap. Once nothing is open it goes back at once when the app is hidden, or the page isn't on the player's screen (`#/play/…`). After a pause or a film's end too it goes back after 2 s, so that another app's music can come back; Play asks again.
  - **Another app takes it for good:** paused (`player.paused`) until the person plays this stream or opens another. Android 12 and later say it about 2 s late: they fade us out first (read in Android 16's `FocusRequester.frameworkHandleFocusLoss`). So each stream that opens, and each Play, asks again, with a listener of its own, and a late word about an older ask is dropped. The emulators can't show it, for Android doesn't fade an app for its own ask: unit tests only. **Android says no:** the stream opens paused, and the button says Play.
  - **Lent** (a call, a voice message): paused until it comes back. The stream that is open then plays: a zap meanwhile opens silent, with its picture, and doesn't speak over it. A pause meanwhile stays, and so does a stream whose line broke meanwhile (below). Play meanwhile asks Android, which says yes over a voice message, and "later" during a call. The page closes a stream that Android has paused for 30 s without a key (its watchdog, as on the web), so after a longer call the person presses Play again.
  - **Headphones pulled out** pause, now by `Sound` too: Media3 says nothing of them for a player that is already paused, so out during a call the film would come back on the loudspeaker.
  - **Opened paused** (`paused` in `player.load`, AM-85): the page says so for a paused film, or a channel that Android paused, whose line broke. Its picture shows at the same place, a channel's as it is at that moment. Nothing sounds and nothing is asked of Android before Play, so another app's music goes on. The page can't tell a call from headphones pulled out: opened otherwise, it would play on the loudspeaker. The cost: after a call during which the line broke, one press on Play. A channel goes on from that picture, as after any pause of Android's. The 30 s above count from when it last played, through each new try, so a line that breaks again and again doesn't keep the provider's stream. Before, a stream that was opened again counted as paused by the person, and was kept for good.
  - **A short sound over ours** (a notification, a navigator's voice): Android lowers ours and raises it again by itself from Android 8 on, our floor, and tells us nothing. A zap or Play while it speaks takes the sound from it, as each of Media3's players did. From Android 12 on it also fades ours out when another app takes the sound for good, and mutes media when a call comes in. From Android 15 on, an app that isn't on the screen gets the sound only with a foreground service: for `AND-09`. All four from [Android's page on audio focus](https://developer.android.com/media/optimize/audio-focus), not tried here.
- **Keys of a channel:** H.264 pictures that aren't full ones (`non-IDR`) may start it, as in other players: many channels have no others. Closed captions of the American kind are listed only when a playlist names them.
- **Subtitles:** Media3's `SubtitleView`. 100 % is its usual size (5.33 % of the picture's height). `lift` is from the rectangle's bottom; until the page says it, 8 % of the height. A file's own letter sizes are ignored.
- **The phone's bars** (`Bars.kt`), as [AND-05a](AND-05a.md) §3 asks, with nothing new in the contract: hidden while a stream is open and `rect` is `null`, back 500 ms after the last connection is closed, or at once when the film gets a part of the page. **On the player's screen they stay away after that too:** another stream may be on its way (a cut's 1, 2 and 4 s, a busy account's 3 s, fast zapping). The app knows the screen by the page's own address, `#/play/…`, which its WebView reports anyway. So they are away on a full-screen error as well, until the person leaves it. **A swipe:** Android 12 and later have `BEHAVIOR_DEFAULT`. Its documentation alone says that with gesture navigation "the system gestures can be triggered regardless the visibility of system bars", so the first swipe from the side is Back; the Android 16 emulator lost it with the other one. The same swipe shows the bars too, so the app puts them away with Back. Tried swipe by swipe on that emulator, from the moment the bars go to a second after (2027-01-02, run 53238631597): 90 of 90 were Back, and 81 of 84 with the machine kept busy, where Android got the other three too late and dropped them. Under the phone's open panel Back's swipe is off: that is Android's. In that mode Android leaves the bars there once a swipe has shown them, and the app puts them away again after 4 s. Before Android 12 it is Android's own moment (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`), where the first swipe may only show the bars. `insets` says what they cover when they are there, always. The first time an app hides them, Android explains the swipe in a window of its own ("Viewing full screen"). Until the person presses its key, that window takes Back too: seen on the Android 16 emulator, whose tests therefore say that it was read.

And for the page's side:
- **A seek is always made in place,** a far one too: `media3` has no `canSeekInPlace`. The web opens the film again there, because the old token may be refused (`BUG-SEEK-1`); the app asks the provider's own address again anyway, one connection after the other, and keeps its decoders. If the provider refuses, the controller opens the film again at that place, as it did; if it is slow, the controller waits 10 s and not the web's 3 (`MEDIA3_TIMINGS`). `buffered` is there for the seek bar.
- **What can't play isn't listed:** a sound or subtitles with `playable: false` are left out, so neither the person nor the preferred language can choose silence. When no sound is left, the picture plays without one, and the lists say `soundLost` (`SoundLost`, `core/app/playback`), with one line in the log. A film's badge says it before, when the provider names its codecs; a channel has none. **`AND-05b` puts it in words on the screen.**
- **A release waits 5 s at most** for `player.released`. After that the person gets words; the app's lock still opens nothing before the old connection is closed.
- **The app that stops a film by itself** is an `aborted` error for the page, which starts again at its place if it is still there.
- **Capability rows:** `withDeviceFacts(profile, facts)` puts the device's own decoders and sound outputs in the rows. On a TV, HEVC, VP9, AV1 and MPEG-2 need hardware; a phone needs it for MPEG-2 only. `.wmv`, `.asf` and RealMedia have no reader in Media3: another app, or another copy of the film, comes first.

## 4. Doc sections that apply
ADR-0021 §3, §4, §6, §11 · ADR-0005 · 03 §3.4.5 to §3.4.7 · AND-01 §11 (traps) · 05 §4.11 ("Subtitles the app draws").

## 5. Files and lane
- **a:** `apps/android` (`PlayerLock`, `MediaStream`, `Sound`, `Wire`, `Way`, `Words`, `Stage`, and the calls to them), `docs/toolchain-lock.md` (Media3 1.11.1), two films in `packages/test-fixtures/mock-provider/media`, `gradle/verification-metadata.xml` (the libraries' checksums) and `android.yml` (an input that writes them again).
- **b:** `packages/platform-android/src/player`, `core/capabilities/android-app.ts`, one line in `platform-web/package.json` (the engines' listeners, shared). Two calls in `apps/web/src/android/platform.ts` (the factory, `withDeviceFacts`); `SalonTest` and `Panel` in `apps/android`.
- **Must not touch:** `core/ports/native.ts`, `core/schemas/native.ts`, the screens.

## 6. Dependencies
`AND-01`, `AND-02`, `AND-03`'s composition (#266): done.

## 7. Test plan
§2's last column. On the emulators `PlayerTest` has the streams and their ends, `FilmTest` what is seen of a film, `OneSoundTest` the sound. Their provider is `Panel`, on their own loopback: it sends a login elsewhere with a token, as providers do, counts who is connected as each one comes, and hangs, cuts or says no. Its films are the mock provider's, all synthetic.
**Device checks:** after `AND-05a`, with "Salon staging": zapping, a film in 4K, a film in AC-3, subtitles, an hour of a channel.

## 8. Budgets
The web's first download and chunks don't grow (`AND-04b` is in the app's page only). Memory on the TV: 350 MB in all (ADR-0021 §1.5), measured with `AND-05a`.

## 9. Privacy and safety notes
Rules 2, 4, 12, 13. An address is in one place (`Address`), and no exception that Media3 keeps has one. Media3's own log is off.

## 10. Out of scope
The clear page and the picture's rectangle in the screens (`AND-05a`), the words of a sound that can't play and the track menus' look (`AND-05b`), picture-in-picture, the media session, downloads, secrets, R8 (nothing asks for it yet).

## 11. Open points
- **UNVERIFIED on a device:** everything here. First of all: the time a new player for each zap costs on the TV (one player, `AND-00`: P50 442 ms, without the network), AC-3 through its speakers, 4K in 32 MB, and a page over the picture.
- **UNVERIFIED:** choosing subtitles or another sound in the middle of a live `.ts` may make Media3 open the channel again (one connection after the other, a second of dark).
- **UNVERIFIED on a Samsung phone, for the owner to try on the Fold,** with a film on the whole screen: one swipe from the side is Back (with gestures), and the bars show for a blink at most; a swipe from the top shows the bars, and they go after 4 s; they don't come while channels are zapped fast; the first time, Android's "Viewing full screen" window, and Back after "Got it".
- **A start with "sound only"** has no surface, so no first picture: once it is built (`onLeave: sound-only`), `Silence` must leave it alone. It can't happen today: the app stops 2 s after it is hidden.
- **The sound, UNVERIFIED on a device:** a real call, a voice message, headphones pulled out, a navigator's voice. On the emulators another holder of the sound stands for the first two, and Robolectric for the third.
- **Pause pressed while a seek opens the film again:** pressed before the load, it opens paused. Pressed after, it plays until its first picture, when the page pauses it, as on the web.
- **One crash of the app's process, cause unknown:** in the same busy trial, after about 2 minutes of its fourth 100 zaps. It was the process that holds Salon and its tests, not the WebView's nor the decoder's, and that run kept no stack. It had died by itself (`Process crashed.`): an app that doesn't answer is ended with other words (`keyDispatchingTimedOut`). About 1,270 later starts on busy emulators, with the crash log kept, had none. When it happens in CI, the run fails and prints the stack.
- Channels are asked in HLS, as on the web (`liveFormat`), though the app plays `.ts` too. Which one zaps faster on the TV is to be measured; it is one value to give the controller.
- A film in MPEG-TS has a length only after Media3 has read its end: one more request at the start.
