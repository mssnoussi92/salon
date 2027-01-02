# The look "Le salon", in pictures

One picture per screen of the new look, in its colouring **Velours** ([OD-22](../decisions-log.md)). They were drawn for Salon in December 2026, five on 2027-01-01 (films by language and by year, `UI-22`), and five on 2027-01-02 (the actors, `UI-23`); the words are French, one of the app's two languages.

- **Everything in them is invented:** the channels, their logos, the films, the series, the posters, the programmes, the accounts, and the people in the credits (`phone-end-episode`, `phone-still-watching`) and in the actors' pictures, where flat shapes stand for the photos: no face is a real or a generated one. Salon ships with no content ([ADR-0001](../adr/0001-content-free-household-only-player.md)), and nothing in this folder goes into a build.
- **[docs/05](../05-ux-design.md) wins.** Where a picture and that document differ, build what the document says. The differences we know are listed below.
- The TV's pictures are 1920 × 1080 TV px shown at 1280 × 720, and the others are resized too, so measure in docs/05 and not here.

## The TV
| Screen | Picture | docs/05 |
|---|---|---|
| Home, "Continue" · before an account ends | [tv-home](tv-home.webp) · [tv-home-expiring](tv-home-expiring.webp) | §4.5 |
| Home, nothing watched yet | [tv-home-empty](tv-home-empty.webp) | §4.5 |
| Home, "Tonight": the remote on a programme · on a channel | [tv-home-evening](tv-home-evening.webp) · [tv-home-evening-channel](tv-home-evening-channel.webp) | §4.5 |
| Live TV · the sheet of a channel (Right), with its evening | [tv-live](tv-live.webp) · [tv-channel-sheet](tv-channel-sheet.webp) | §4.6, §2.17 |
| The same sheet, an earlier drawing | [tv-row-options](tv-row-options.webp) | §4.6 |
| Movies (Series is the same) · the accounts' sheet, with the category's choices | [tv-films](tv-films.webp) · [tv-accounts](tv-accounts.webp) | §4.7, §4.4 |
| Movies by language and by year: the years, two filters on · the languages, with the countries of Arabic · the filters | [tv-films-years](tv-films-years.webp) · [tv-films-languages](tv-films-languages.webp) · [tv-films-filters](tv-films-filters.webp) | §4.7.1 |
| A film · a film of which the provider says nothing | [tv-film](tv-film.webp) · [tv-film-bare](tv-film-bare.webp) | §4.8 |
| A series | [tv-series](tv-series.webp) | §4.9 |
| The actors of a film · of a series · an actor | [tv-film-actors](tv-film-actors.webp) · [tv-series-actors](tv-series-actors.webp) · [tv-actor](tv-actor.webp) | §4.9.1 |
| Player: live · its channel list | [tv-player-live](tv-player-live.webp) · [tv-player-list](tv-player-list.webp) | §4.11.3 |
| Player: a film · an episode · audio and subtitles | [tv-player-film](tv-player-film.webp) · [tv-player-episode](tv-player-episode.webp) · [tv-player-audio](tv-player-audio.webp) | §4.11.1 |
| The end of an episode · of a film · "Still watching?" | [tv-end-episode](tv-end-episode.webp) · [tv-end-film](tv-end-film.webp) · [tv-still-watching](tv-still-watching.webp) | §4.11.2 |
| Playback fails: another source is starting · a channel, nothing left · a film · an episode | [tv-failure-switching](tv-failure-switching.webp) · [tv-failure-live](tv-failure-live.webp) · [tv-failure-film](tv-failure-film.webp) · [tv-failure-episode](tv-failure-episode.webp) | §4.14 |
| Welcome · without the home server · Receive from my phone | [tv-welcome](tv-welcome.webp) · [tv-welcome-no-server](tv-welcome-no-server.webp) · [tv-receive](tv-receive.webp) | §4.1, §4.3.1 |
| The accounts received · one replaces an account, one didn't answer | [tv-accounts-received](tv-accounts-received.webp) · [tv-accounts-received-replace](tv-accounts-received-replace.webp) | §4.3.1 |
| What does your family watch? | [tv-languages](tv-languages.webp) | §4.17 |
| Settings | [tv-settings](tv-settings.webp) | §4.12 |

## The phone, the Fold and the laptop
| Screen | Picture | docs/05 |
|---|---|---|
| Phone: Home · Live TV · Movies | [phone-home](phone-home.webp) · [phone-live](phone-live.webp) · [phone-films](phone-films.webp) | §4.5, §4.6, §4.7 |
| Phone: Movies by language and by year · its filters | [phone-films-years](phone-films-years.webp) · [phone-films-filters](phone-films-filters.webp) | §4.7.1 |
| Phone: Home, nothing watched yet · an account ends in 3 days · in 5 hours | [phone-home-empty](phone-home-empty.webp) · [phone-home-expiry-days](phone-home-expiry-days.webp) · [phone-home-expiry-hours](phone-home-expiry-hours.webp) | §4.5, §4.4 |
| Phone: the sheet of a channel, with its evening | [phone-channel-sheet](phone-channel-sheet.webp) | §4.6, §2.17 |
| Phone: a film · a series | [phone-film](phone-film.webp) · [phone-series](phone-series.webp) | §4.8, §4.9 |
| Phone: the actors of a film · an actor | [phone-film-actors](phone-film-actors.webp) · [phone-actor](phone-actor.webp) | §4.9.1 |
| Phone: the player, live | [phone-player](phone-player.webp) | §4.11.4 |
| Phone held sideways: live · a film · audio and subtitles · a subtitle file and its timing | [phone-player-side-live](phone-player-side-live.webp) · [phone-player-side-film](phone-player-side-film.webp) · [phone-player-side-tracks](phone-player-side-tracks.webp) · [phone-player-side-timing](phone-player-side-timing.webp) | §4.11.4, §4.11.1 |
| Phone: the end of an episode · "Still watching?" | [phone-end-episode](phone-end-episode.webp) · [phone-still-watching](phone-still-watching.webp) | §4.11.2 |
| Phone: a channel fails · a film | [phone-failure-live](phone-failure-live.webp) · [phone-failure-film](phone-failure-film.webp) | §4.14 |
| Fold, open: Home · a series | [fold-home](fold-home.webp) · [fold-series](fold-series.webp) | §4.5, §4.9 |
| Fold, open: a channel fails · a film | [fold-failure-live](fold-failure-live.webp) · [fold-failure-film](fold-failure-film.webp) | §4.14, §4.11.4 |
| Laptop: Home · Movies | [laptop-home](laptop-home.webp) · [laptop-films](laptop-films.webp) | §4.5, §4.7 |

**The ornament** that stands where a poster is missing (docs/05 §2.11): [all 64](ornament.webp), the four colour ways from top to bottom, the 16 arrangements from the start: `uuu`, `uDu`, `udu`, `uUu`, then the same second rows between two `D`, two `d` and two `U`.

What isn't drawn, and why words are enough for it: docs/05 §4.0.

## Where the pictures differ from docs/05
| Picture | It shows | Build |
|---|---|---|
| All | Their own French words | The words of docs/05, word for word |
| `tv-home`, `tv-home-evening`, `tv-home-evening-channel` | Home's light nearer the start; "Direct" in the top line; an hour on the channel's card | As `tv-home-expiring` (§2.12, §2.16) |
| `tv-row-options` | The programme under the channel's name, the evening as a row to open | The sheet of `tv-channel-sheet` (§4.6) |
| `phone-channel-sheet` | The programme under the channel's name | The name alone (§4.6) |
| `phone-home-empty` | Another arrangement of the ornament | Way 2, `uDu`, as in `tv-home-empty` (§4.5) |
| `tv-live`, `tv-player-list` | "Programme inconnu" on a channel without a programme | Nothing on that line; on the wall, the channel's name and its category (§4.6) |
| `tv-films`, `tv-accounts` | A missing poster with its title on a dark plate in the middle | The linen plate at its foot, as in `phone-films` (§2.11) |
| `tv-films` and the other films' pictures, `tv-film`, `tv-series`, the phone's | No language chips; the series has no plot and no line of facts | The chips (§4.18), the facts, the plot's line (§4.8, §4.9) |
| `tv-accounts` | Accounts and choices only | Add account and Manage accounts come after the accounts (§4.4) |
| `tv-player-audio` | "pas lisible ici" beside a sound track | Later: nothing tells the app that yet (§4.11.1) |
| `laptop-films` | The light behind the clock, which is hard to read there | It hangs nearer the middle, at 1000, 40 (§2.12) |
| `phone-player` | No name of the account that plays | It stands after the channel's name when there are two accounts or more (§4.11.4) |
| `tv-failure-film` | "vos trois comptes" | The sentences of §4.11.7 |
| `tv-welcome`, `tv-welcome-no-server` | Two keys | About comes after them (§4.1) |
| `tv-settings` | Five sections, Playback first | The sections and rows of §4.12, in that order |

## `icons/`: the drawings to build from
| File | What | Used by |
|---|---|---|
| `sprite.svg` | The 75 icons of docs/05 §2.10, one `<symbol>` each. The app takes only those it uses | `UI-13a` |
| `ic_launcher_monochrome.svg` | The mark alone, in one colour, 108 × 108 | `UI-13a` (the mark in the top line and on Welcome) and the Android app |
| `ic_launcher_background.svg`, `ic_launcher_foreground.svg` | The two layers of the app icon, 108 × 108 | The Android app; `UI-13a` for the web's icons |
| `tv_banner.svg` | The banner of the TV home, 320 × 180; its word is Rubik drawn as outlines | The Android app |

The sprite's shapes inherit from the `<svg>` that uses them: `fill: currentColor; fill-rule: evenodd; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round`, and the lit part from `--lit`, `--lit2` and `--glow` (docs/05 §2.10).
