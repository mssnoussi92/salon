# UI-19c: "When Salon opens": Home, or the last channel

| | |
|---|---|
| Milestone, size, lane | The new look (07 §6.1), third wave; S; L6 (`features/{settings,home}`) and the root (`apps/web`) |
| Reviewer | A different agent, for L6 and L5 (the root) |
| Status | Merged (PR #241); the review's points in a pull request of their own |
| Depends on | `CORE-11e` (the last channel), `UI-19b` (Settings), both on `main` |

**Goal.** A household that watches one channel most evenings turns the TV on and it plays: J14 (OD-22), `PERS-05`.

## Criteria
1. Settings → Playback has **When Salon opens** first, on every device: Home (the default) or The last channel. On the TV OK takes the other value (J12); elsewhere the row opens its two options. Hidden when the browser keeps nothing.
2. At a **fresh start** with the last channel chosen, Salon opens the player on it, over Home: Back is Home in one step, the next Back is Home's.
3. A reload, an address that names a screen (a link, `#/send`), a page come back to, and the first use open as before.
4. The channel is the one Home shows (`lastChannel` of the library, or of the accounts together): gone, ended, hidden or adult while those are hidden, it is Home. One that fails to play is the player's failure, once: the next starts are Home until a channel has played (`start.tried`, a device `Setting` the lazy part keeps). With one account alone that has ended, the "Account expired" page.
5. A browser that refuses sound: the player's muted start and its prompt (US-20b). Nothing new.
6. One stream, by the player's ordinary way (the lease). No request before the player's own; Home's wait for Back.
7. The stored value is checked when read; anything else is Home.

## How
- `start.screen` (`'home' | 'last-channel'`), a device `Setting` in `salon-library` (`createStoredSetting`), beside autoplay. No port, no contract. Not in the export: the channel it names isn't either.
- `features/home/start-channel.ts`, a lazy chunk that only a device with the choice loads: is the start fresh, which channel, how it plays. The root mounts the shell, then opens the player in the same turn, so Home's screen is never made or painted.
- `features/home/watch.ts`: how Home starts a channel, taken out of `home-model.ts`, so both start it the same way.
- **Fresh** is the browser's own word: the page's navigation entry is `navigate`, and its address is empty or Home's. A browser that says nothing gets Home. Nothing is written to know it.
- M1 (`home-ready`, the cold start) isn't measured at such a start.

## Limits, and what nobody has tested
- A TV browser that opens again on its last address (`#/play/…`) names a screen: Home. The household's bookmark must be Salon's plain address, or Home's.
- UNVERIFIED on every device: the CHiQ, the LG, the iPhone's Home Screen app, the Fold. In a browser where Back is the history's (the phone), a Back before any touch leaves Salon instead of going to Home (seen in the walk): the history trap goes in at the first input (US-12). After one touch, Back is Home. The player's own ‹ always is.
- The Android app isn't there yet: a page that it loads again after losing its renderer looks fresh, and `#/home` counts as fresh too: AND-02 needs another signal for a page it reloads.

**Tests.** `start-channel.test.ts`, `settings.test.tsx` (keys, touch, French), `stored-setting.test.ts`, `app.test.ts` (the root), and the built app walked at `?ui=tv` and as a phone on the mock provider.
