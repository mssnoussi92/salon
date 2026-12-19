# Ideas beyond the provider's data (OD-09)

| | |
|---|---|
| **Status** | **Accepted by the owner as backlog, 2026-12-12 ([OD-10](decisions-log.md)); the priority is decided later.** An idea gets a row in the plan (07) when the owner picks it for a release. |
| **Why** | [OD-09](decisions-log.md): Salon should do better than other IPTV apps and not stop at what the provider sends. Every design keeps the seams these ideas need (OD-09 item 6). |
| **How it was made** | Four research agents (information and discovery, organising and personal, live TV and sport, playback), each checking the provider fields in the fixtures, docs/09 and the outside services' terms. Their sources are listed at the end. |

## The rules every idea keeps
- **Content-free:** nothing ships in the repository or a build. Outside data is fetched at runtime, for the household, from addresses set at runtime.
- **What leaves the house:** titles, years and TMDB or IMDb ids at most. Never credentials, stream URLs or the watch history.
- **Keys stay on the home server**, in the companion's env file, never in the web bundle.
- **Heavy work runs on the home server** (the companion, v0.2). A TV makes one small JSON call per page and loads images from Salon's own address.
- **Never a full catalogue on a device** (non-negotiable 5). One stream at a time (the lease).
- **Fallback:** when the companion is down, a device falls back to the provider's own data.

## The seam to build now (v0.1)
**Keep the provider's extra facts.** Our Xtream parsing (`core/sources/xtream/lists.ts`, `details.ts`) drops these fields today: `tmdb`/`tmdb_id`, `o_name` (original title), `youtube_trailer`, `age`, `country`, and in the series lists `cast`, `director`, `genre` and `last_modified`. Keeping them takes a small contract PR (TL). Almost every idea below starts from them. Size S.

## Ideas by release

### Possible in v0.1: the device alone, no outside service
| Idea | What the household sees | Size |
|---|---|---|
| Series tracker | "S2 · 7 of 10", "3 left", "Caught up", and **Mark season watched** | S |
| Subtitle timing in two presses | Besides the ±0.5 s steps: mark one early line and one late line as you hear them. The whole file is corrected (offset and frame-rate drift) and the fix is remembered for that item | S |
| Subtitles made for the TV | Large boxed subtitles readable at 3 m, raised above the control bar, Arabic right to left. Optional: two subtitle languages at once, and "What did they say?" (back 10 s with subtitles on) | M |
| Sleep timer | Stop in 30/60/90 min or after this episode, with a 10-s fade. The one connection is released for the night | S |
| On now across favourites | A Home row with each favourite channel's current programme, a progress bar and what's next (provider guide, where it answers: 2 of 5 panels) | S |
| Merged channels with fallback | One row instead of the SD/HD/FHD/4K and backup copies of a channel. It plays the best copy for the device and tries the next if it doesn't start | M |
| Channel health, passive | "Didn't start the last 3 times" on a channel, from failures devices already see; no extra connection | S |

### v0.2: with the companion on the home server
| Idea | What the household sees | Needs | Size |
|---|---|---|---|
| Online subtitles, already there | A foreign film starts with subtitles on, in the household order (AR, FR, EN). **More subtitles…** lists other matches | OpenSubtitles account and key (O-33), SubDL as a second source | M |
| The title link map | Extra facts show only when the match is sure; **Not this film?** fixes a wrong one | The provider's TMDB id, then offline matching against IMDb's daily files, then TMDB search; a TMDB key (O-34) | L |
| Ratings from several sources | "IMDb 8.1 (1.2 M votes) · TMDB 7.9 · provider 8", and age ratings | The link map; IMDb ratings file (no key); OMDb optional | M |
| Smart categories with household presets | Rails such as "French films 7+, last 3 years", "Dubbed into Arabic", "Subtitled Turkish series", "Not seen yet", "Plays on this TV"; and **Tonight**: 6 unwatched picks, the same on every screen that day | US-64 | S–M |
| Actor and director pages (the owner's example) | Cast photos on film and series pages. Select an actor: photo, short bio in French, then **everything the provider has with them**, with chips and watched ticks. Search finds people under Arabic or Latin spellings | Series cast comes free in the provider's lists; films and photos need TMDB (O-34). Lite version (names only) first | M (lite), L |
| "New" everywhere | Home rows "New films this week" and "New episodes", a New badge, and Up next showing "New: S03E05" on a series you finished | A ledger of what each index build added | M |
| Clean category rails | One "Action" rail merging the FR, EN and AR categories; prefixes like `FR |` dropped (the chips say it); empty categories hidden; an "Other" rail for items in no listed category | The index; per-category overrides as in US-63 | M |
| Genre and kids tags | Genre rows and filters for films (Action, Comedy, Kids/Enfants, Documentary, Ramadan…) read from category names | Rules as data on the Arabic-aware normaliser | S–M |
| Watchlist | **To watch** on any film or series, and a Home row | A new library list | S |
| Send to TV | On the phone: **Play on the living-room TV**. The phone stops, the TV resumes at the same minute with the same tracks | The handoff channel (CMP-02) | M |
| Skip intro and recap | **Skip intro** for a few seconds; the Next episode card at the credits | TheIntroDB (community data, ids only), or the household marks the intro once per series | M |
| Trailer | A Trailer button, French first. Laptop and phone open YouTube; the TV shows a QR code for the phone | The provider's `youtube_trailer`, else TMDB | S–M |

### v0.3
| Idea | What the household sees | Size |
|---|---|---|
| One card per film, every version | One card; its page lists "FR · VOSTFR · AR sub · 4K", preselects one by the language order and the device, and Resume carries over between versions | M–L |
| Titles and plots in our languages | The French title and plot when the provider gives only English or Arabic; searching "Le Parrain" finds "The Godfather" | M |
| More like this, collections | Similar titles **the provider has**, and "The Godfather collection: 3 films, 2 here", in order with ticks | M |
| Better artwork and episode details | Text-free backdrops, title logos, French posters; real episode titles, stills and plots | M |
| TV guide from outside sources | Now/next and 7 days on channels the provider leaves blank, with a "Match guide" page to fix pairings | L |
| Match finder and programme search | Pick your competitions and teams: "21:00 · Team A – Team B · on channel X · Watch". Typing "clasico" or "الكلاسيكو" lists the next 7 days | L |
| Reminders | **Remind me** on a programme or match; an open app asks "Starts on X: watch?"; the phone gets it through a calendar feed | M |
| Catch-up | **Start over** on live channels that have an archive, and past programmes, if the provider offers them | M |
| Phone as a remote | A phone page: touch pad, play/pause, ±10 s, menus, search typed on the phone keyboard | M–L |
| Translated subtitles | "Translate the English subtitles?" A minute later a track marked "Traduction automatique" appears | M |
| Night mode | Loud scenes quieter, voices clearer, optionally after 22:00 (only where the stream allows it on the device) | S |
| Zoom and aspect | Original / Fill / Crop 21:9 | S |

### Several accounts together ([OD-11](decisions-log.md); Later, explore first)
Switching between saved accounts is v0.1 (US-06, US-07, US-08, US-10). These ideas go further: one dashboard over every saved account.

| Idea | What the household sees | Open problems |
|---|---|---|
| One dashboard | One Home, one set of Movies, Series and Live TV rails over every saved account, with categories of the same kind grouped ("Action" from two providers in one rail) | Category grouping rules across providers; each provider's content-language choices |
| One card per title, whichever account has it | A film on two providers shows once; Play uses the account that is free and plays on this device | The link map (TMDB id or title + year) across accounts |
| Fallback to another account | When one account refuses (busy, expired, a dead channel), the same film or channel plays from the other account, with a short notice | Try first (OD-10); never two streams on one screen unless the feature allows it |
| Everything in one place | Favourites, Continue watching, Up next and search from every account at once; an expired account's items fade out while copies elsewhere stay | Search over several indexes: ADR-0011 keeps one resident index per companion instance (an ADR change) |
| Account health at a glance | Which account expires when, which one is busy now, which one has the most of what the household watches | v0.2 heartbeats; the expiry data each account check already returns |

**What it needs:** the companion (v0.2) builds one index per account with that account's credentials, given by a device at build time (as `CMP-03a`) or kept in the vault (`SRV-11`, Q5) for nightly builds; the memory budget grows with each account.

### Later
| Idea | What the household sees |
|---|---|
| **The relay** (the biggest upgrade) | Every audio language and every subtitle track inside a film, on Chrome, both TVs and the iPhone; MKV and HEVC on the iPhone; pause and rewind live TV. It needs a new container with the GPU on the home server, in an owner-approved window |
| "You may like" (REC-01) | Suggestions from the household's own history, computed at home |
| Profiles and kids mode | "Who's watching?" with each person's rows; a Kids profile that sees only kids categories (a real lock needs the PIN) |
| Awards, live scores, "My year" | Awards strip and an "Award winners" category; match status with the score hidden until asked; viewing statistics |

### When the provider accepts more than one connection ([OD-10](decisions-log.md))
Two screens at once already work wherever the provider accepts them: each device holds its own stream. These ideas use a second stream. They **try first**, whatever the account reports (some providers accept more than they say), fall back to one stream on a refusal with plain words ("your provider allows only one screen at a time"), and learn per account. Ideas that open a stream on their own (previews, health checks) give way to the household's other screens (v0.2 heartbeats).

| Idea | What the household sees | Size |
|---|---|---|
| Faster zapping | The next channel starts before the old one stops, so there is no black gap; after a refusal it zaps the normal way | M |
| Multiview | 2 to 4 live channels on one screen (several matches at once); a tile the provider refuses says so | L |
| Live previews and picture-in-picture | A small moving preview of the focused channel in the list; keep a channel in a corner while browsing | M |
| Channel health while watching | The companion checks favourite channels on a spare connection, never the last one | M |
| Screens hint | What the account reports and what was seen to work ("2 screens played together"), and what each screen is playing (v0.2 heartbeats) | S |

**Only on 1-connection accounts:** two TVs can't play at once. The relay could share one connection between screens, and the provider's terms decide whether that is allowed.

## Questions for the owner
1. **Which ideas first?** Pick the five you want most.
2. **Free accounts with outside services:** the film database TMDB (photos, cast, ratings, translations; free for personal non-commercial use, with its logo in About) and OpenSubtitles (subtitles; free tier about 20 downloads a day). You create the accounts; the keys stay on the home server. (O-33, O-34)
3. **Football:** which competitions and teams? The free match data covers the big European leagues; the Moroccan, Tunisian, Egyptian and Saudi leagues need a paid plan.
4. **Prayer times** on the clock: wanted? (computed at home, no outside service)
5. **The relay:** is having every audio language in films worth a new container on the server (v0.3 or Later)?

## Sources the agents checked
- TMDB terms and limits: https://www.themoviedb.org/api-terms-of-use, https://developer.themoviedb.org/docs/faq, https://developer.themoviedb.org/docs/rate-limiting
- IMDb datasets (personal, non-commercial; daily): https://data.imdb.com/non-commercial-datasets/
- OMDb (free key, 1,000 a day, CC BY-NC): https://www.omdbapi.com/apikey.aspx; Wikidata (CC0): https://www.wikidata.org/wiki/Wikidata:Licensing; TVmaze: https://www.tvmaze.com/api
- OpenSubtitles API quotas: https://opensubtitles.tawk.help/article/about-the-api; SubDL: https://old.subdl.com/api-doc; alass: https://github.com/kaegi/alass
- DeepL API Free (500,000 characters a month): https://support.deepl.com/hc/en-us/articles/360021200939-DeepL-API-Free
- Web Audio: AudioWorklet needs a secure context, AudioContext doesn't: https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/audioWorklet
- TheIntroDB: https://theintrodb.org/; Intro Skipper: https://www.github.com/jumoog/intro-skipper
- iptv-org EPG (Unlicense): https://github.com/iptv-org/epg/blob/master/SITES.md; epgshare01: https://epgshare01.online/epgshare01/
- football-data.org: https://www.football-data.org/pricing; TheSportsDB: https://www.thesportsdb.com/documentation

**UNVERIFIED:** how often the household provider fills `tmdb`, `cast`, `director`, `genre`, `added`, `rating`, `epg_channel_id` and `tv_archive` (docs/09 measured no fill rates; the fixtures are hand-written); TMDB's Arabic coverage; whether a playlist-only request holds the connection slot; the relay's CPU cost on the home server; every device behaviour above until the owner tries it.
