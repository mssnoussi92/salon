# The look "Le salon", in pictures

One picture per screen of the new look, in its colouring **Velours** ([OD-22](../decisions-log.md)). They were drawn for Salon in December 2026; the words are French, one of the app's two languages.

- **Everything in them is invented:** the channels, their logos, the films, the series, the posters, the programmes and the accounts. Salon ships with no content ([ADR-0001](../adr/0001-content-free-household-only-player.md)), and nothing in this folder goes into a build.
- **[docs/05](../05-ux-design.md) wins.** Where a picture and that document differ, build what the document says. The differences we know are listed below.
- The TV's pictures are 1920 × 1080 TV px shown at 1280 × 720, so measure in docs/05 and not here.

## The TV
| Screen | Picture | docs/05 |
|---|---|---|
| Home, "Continue" | [tv-home](tv-home.webp) | §4.5 |
| Home, "Tonight": the remote on a programme · on a channel | [tv-home-evening](tv-home-evening.webp) · [tv-home-evening-channel](tv-home-evening-channel.webp) | §4.5 |
| Live TV · the sheet of a channel (Right) | [tv-live](tv-live.webp) · [tv-row-options](tv-row-options.webp) | §4.6 |
| Movies (Series is the same) · the accounts' sheet, with the category's choices | [tv-films](tv-films.webp) · [tv-accounts](tv-accounts.webp) | §4.7, §4.4 |
| A film · a film of which the provider says nothing | [tv-film](tv-film.webp) · [tv-film-bare](tv-film-bare.webp) | §4.8 |
| A series | [tv-series](tv-series.webp) | §4.9 |
| Player: live · its channel list | [tv-player-live](tv-player-live.webp) · [tv-player-list](tv-player-list.webp) | §4.11.3 |
| Player: a film · an episode · audio and subtitles | [tv-player-film](tv-player-film.webp) · [tv-player-episode](tv-player-episode.webp) · [tv-player-audio](tv-player-audio.webp) | §4.11.1 |
| Playback fails: another source is starting · a channel, nothing left · a film, nothing left | [tv-failure-switching](tv-failure-switching.webp) · [tv-failure-live](tv-failure-live.webp) · [tv-failure-film](tv-failure-film.webp) | §4.14 |
| Welcome · without the home server · Receive from my phone | [tv-welcome](tv-welcome.webp) · [tv-welcome-no-server](tv-welcome-no-server.webp) · [tv-receive](tv-receive.webp) | §4.1, §4.3.1 |
| Settings | [tv-settings](tv-settings.webp) | §4.12 |

## The phone and the Fold
| Screen | Picture | docs/05 |
|---|---|---|
| Phone: Home · Live TV · Movies | [phone-home](phone-home.webp) · [phone-live](phone-live.webp) · [phone-films](phone-films.webp) | §4.5, §4.6, §4.7 |
| Phone: a film · the player, live | [phone-film](phone-film.webp) · [phone-player](phone-player.webp) | §4.8, §4.11.4 |
| Fold, open: Home | [fold-home](fold-home.webp) | §4.5 |

**The ornament** that stands where a poster is missing (docs/05 §2.11): [all 64](ornament.webp), the four colour ways from top to bottom, the 16 arrangements from the start: `uuu`, `uDu`, `udu`, `uUu`, then the same second rows between two `D`, two `d` and two `U`.

What nobody has drawn yet, and before which item it should be: docs/05 §4.0.

## Where the pictures differ from docs/05
| Picture | It shows | Build |
|---|---|---|
| All | Their own French words | The words of docs/05, word for word |
| `tv-live`, `tv-player-list` | "Programme inconnu" on a channel without a programme | Nothing on that line; on the wall, the channel's name and its category (§4.6) |
| `tv-films`, `tv-accounts` | A missing poster with its title on a dark plate in the middle | The linen plate at its foot, as in `phone-films` (§2.11) |
| `tv-films`, `tv-film`, `tv-series`, the phone's | No language chips; the series has no plot and no line of facts | The chips (§4.18), the facts, the plot's line (§4.8, §4.9) |
| `tv-accounts` | Accounts and choices only | Add account and Manage accounts come after the accounts (§4.4) |
| `tv-player-audio` | "pas lisible ici" beside a sound track | Later: nothing tells the app that yet (§4.11.1) |
| `phone-player` | No name of the account that plays | It stands after the channel's name when there are two accounts or more (§4.11.4) |
| `tv-failure-film` | "vos trois comptes" | The sentences of §4.11.7 |
| `tv-welcome`, `tv-welcome-no-server` | Two keys | About comes after them (§4.1) |
| `tv-settings` | Five sections, Playback first | The sections and rows of §4.12, in that order |

## `icons/`: the drawings to build from
| File | What | Used by |
|---|---|---|
| `sprite.svg` | The 74 icons of docs/05 §2.10, one `<symbol>` each. The app takes only those it uses | `UI-13a` |
| `ic_launcher_monochrome.svg` | The mark alone, in one colour, 108 × 108 | `UI-13a` (the mark in the top line and on Welcome) and the Android app |
| `ic_launcher_background.svg`, `ic_launcher_foreground.svg` | The two layers of the app icon, 108 × 108 | The Android app; `UI-13a` for the web's icons |
| `tv_banner.svg` | The banner of the TV home, 320 × 180; its word is Rubik drawn as outlines | The Android app |

The sprite's shapes inherit from the `<svg>` that uses them: `fill: currentColor; fill-rule: evenodd; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round`, and the lit part from `--lit`, `--lit2` and `--glow` (docs/05 §2.10).
