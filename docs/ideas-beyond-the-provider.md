# Ideas beyond the provider's data (OD-09)

| | |
|---|---|
| **Status** | **Accepted by the owner, 2026-12-12 ([OD-10](decisions-log.md)). Since 2026-12-22 every idea has a place in the plan ([OD-20](decisions-log.md)): [07 §6](07-delivery-plan.md) gives the order.** The releases named in the tables below are the older grouping; 07 §6 replaces them. |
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

## New ideas of 2026-12-22 ([OD-20](decisions-log.md))
The owner asked for more ideas. Two agents looked for them: one at what other IPTV players, media centres and streaming services do and what their users ask for, one at real evenings at home and what this architecture allows. Only what wasn't already listed is here. The last column is the phase in [07 §6](07-delivery-plan.md). Nothing here was tried on a device: sizes and device behaviour are UNVERIFIED.

| Idea | What the household sees | Needs | Phase |
|---|---|---|---|
| Will it last until the end? | Before Play: "This account stops at 22:10, the film ends at 22:55. Play it from your other account?" Silent when the provider gives no end date or no length | Device | §6.3 |
| Our channels | The household's own list, 1 to 20, in the same order whichever account delivers them. After a renaming or a new provider: "2 channels moved, 1 to check", with undo. A doubtful match asks | Device; the companion to share it | §6.4 |
| A new account's report card | "Has 13 of your 14 channels, all 5 of your series, 31 of your 40 films." It says "listed", never "works" | Device for channels and series, the index for films | §6.4 |
| Each series and channel keeps its settings | The original sound with French subtitles chosen once for the whole series; a channel that is too loud stays turned down. Chrome shows no audio choice inside a film file | Device | §6.3 |
| Audio offers the other copies | In the player: "Français · العربية, another copy". The other copy starts at the same minute. Gives a language choice in Chrome without the relay; two copies may be cut differently | The source finder first, then the link map | §6.2 |
| What's inside, before Play | "Audio FR, EN · Subtitles AR · 1080p", read from the start of the file on request. **The companion would open a stream address for the first time: an ADR comes first** | Companion | §6.2 |
| Family channels | A "Cartoons" channel made of five series you chose, which just plays. Asks "Still watching?" and stops after the episodes you allow | Device | §6.6 |
| Two episodes, then goodnight | The parent picks 1, 2 or 3. Small dots show what is left, then a calm screen | Device | §6.3 |
| I fell asleep | "Last key press: S02E03 at 31:00. Go back there?" Episodes that ran with nobody there aren't ticked as surely watched | Device | §6.3 |
| This copy is bad | One press: wrong language, wrong film, bad picture or sound. That copy goes last, another is offered | Device | §6.3 |
| Touch lock | A child's taps on the phone do nothing until a long press. Android's own gestures can't be blocked | Device | §6.3 |
| Ends at, and picking by time | "Ends at 22:47" on the film page and in the player; "I have 1 h 30"; "We have until ten" | Device; the index and film lengths for the filters | §6.1, §6.2 |
| Where were we? | After some weeks, the plots of the last episodes seen, never beyond. On Home: "9 new episodes in 3 series" | Device; the companion for new episodes | §6.2 |
| Coming up | "S03E05 on Thursday" for the series you follow. The air date isn't the day the provider adds it | Companion, TVmaze | §6.2 |
| Tell me when it arrives | For a film no account has; Home says when one gets it | The index, TMDB | §6.2 |
| No spoilers | Episodes not seen yet hide their picture and plot; a plain cover, no blur | Device | §6.3 |
| Oops; a soft landing | 10 seconds to return to a film left by accident; after 23:00, a dimmed Home | Device | §6.3 |
| Last film standing; choose together | Five posters, each person removes one; or everyone swipes on their own phone | Device; the companion for phones | §6.3, §6.6 |
| Half-folded mode | The Fold half closed: the video above, the controls below (CSS only, Chrome 132 and later) | Device | §6.3 |
| Watch it from the start | A film already started on live: "Also in Movies: watch from the start" | The guide, the index | §6.4 |
| Match night | Before kick-off: "3 sources, the account is valid until the end". No pop-ups during the match, one key for a bad picture | Device; the companion to steer the other screens | §6.4 |
| Back in 3 minutes | Zap during the adverts, Salon returns to the channel | Device | §6.4 |
| Go back a few minutes on live | From what the browser keeps in memory: about 4 minutes at 5 Mbit/s by calculation; "40 s behind" and **Back to live** | Device | §6.4 |
| The server's hand on the TV | "Watch in the living room" turns the TV on and opens Salon; the sleep timer turns it off. Through each brand's own remote protocol, unofficial on the LG | Companion | §6.5 |
| May I have the connection? | The phone asks; the TV shows "Now / After this episode / No" | Companion | §6.5 |
| Fix the TV from my phone | Its error, "Put channel 1 on", "Use the other account", "Reload". The TV shows that someone is helping | Companion | §6.5 |
| Tonight's running order | An episode of A, an episode of B, the news at 22:00, filled from any phone | Companion for the phones | §6.5 |
| Your subtitles on your phone | The TV in French, Arabic on your phone, in step. The phone's screen may switch off: keeping it on needs HTTPS | Companion, subtitle files | §6.5 |
| A new TV like the old one | The same 6-digit code also brings languages, hidden categories and favourites | Export and import (`US-41`) | §6.5 |
| Dinner in five minutes | A countdown on the TV, then it pauses and keeps the place | Companion | §6.5 |
| At this hour | At 20:00 the channel usually watched at 20:00 is already selected on Home. Only the selected card changes, never the order | Device | §6.4, with row 1 |
| This is our series; Mum recommends | "You watch this together. Watch alone and keep the shared place?"; a short note with a recommendation | Profiles | §6.6 |
| Family skips | A scene marked once is skipped from then on, on that copy only. Never a guarantee | Device, then shared | §6.6 |
| Ramadan evenings | Off unless the household wants it: the prayer times of a mosque's own calendar, a countdown to iftar, tonight's new episodes, a quiet notice at maghrib; the adhkar of the morning and evening on the phone ([OD-21](decisions-log.md)) | The companion | §6.1.1 |
| Films kept on the phone | "On this phone": films and the next episodes of a series, watched without the network, deleted afterwards ([OD-21](decisions-log.md)) | An ADR first; a small Android app is recommended | §6.2 |
| Sound only | About 29 MB an hour instead of 2.2 GB, for a match on the train | Relay | §6.7 |
| Subtitles read aloud | In French or Arabic, for someone who can't read them; voices run at home | Companion | §6.7 |

**Better ways for ideas already listed:** match names read first from the event channels' own names; "just started" beside "On now"; another copy also when a channel keeps stopping, not only when it doesn't start; a children's profile made of titles the parent chose, not of categories; the cast of the film that is playing, on the phone used as a remote; a warning before heavy use of mobile data.

**Looked at and dropped:** voice search in the browser (the microphone needs HTTPS), deinterlacing, HDR and frame-rate matching (a web page has no control over them), a built-in VPN, a sound delay on film files, the TV's sound on the phone, skipping live adverts by itself.

**Pages the agents opened:** https://forums.plex.tv/t/implemented-control-subtitles-on-a-per-series-basis/181400, https://forums.plex.tv/t/pseudotv/99226, https://www.makeuseof.com/underrated-plex-app-quasi-makes-scrolling-entertaining, https://apps.apple.com/us/app/uhf-love-your-iptv/id6443751726, https://t.me/s/ottnav, https://help.netflix.com/en/node/104515, http://docs.seerr.dev/using-seerr/notifications/webhook/, https://www.tvmaze.com/api, https://github.com/m3sserstudi0s/swiparr, https://github.com/hobbyquaker/lgtv2, https://github.com/tronikos/androidtvremote2.

## Questions for the owner
1. ~~**Which ideas first?**~~ Answered by [OD-20](decisions-log.md): all of them, films and series first; the orchestrator orders the rest.
2. **Free accounts with outside services:** the film database TMDB (photos, cast, ratings, translations; free for personal non-commercial use, with its logo in About) and OpenSubtitles (subtitles; free tier about 20 downloads a day). You create the accounts; the keys stay on the home server. (O-33, O-34)
3. **Football:** which competitions and teams? The free match data covers the big European leagues; the Moroccan, Tunisian, Egyptian and Saudi leagues need a paid plan. (07 O-36)
4. ~~**Prayer times** on the clock: wanted?~~ Closed: an option, off by default ([OD-21](decisions-log.md), 07 §6.1.1).
5. **The relay:** is having every audio language in films worth a new container on the server (v0.3 or Later)? It has its phase now: 07 §6.7.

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
