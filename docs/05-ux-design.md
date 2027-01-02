# 05 — UX and UI design

| | |
|---|---|
| **Stage** | Design (planning only, no code) |
| **Role** | Senior UI/UX designer (10-foot TV interfaces and responsive mobile) |
| **Date** | 2026-12-07 |
| **Status** | Draft v2, amended 2026-12-07 after the owner decisions OD-01 to OD-05 and the CTO review ([`decisions-log.md`](decisions-log.md), [`08-cto-review.md`](08-cto-review.md)). Amended 2026-12-20 (`DOC-0020`) for OD-14 and OD-15 and [ADR-0020](adr/0020-several-accounts-together.md): several accounts together, the player's touch gestures, the failure panel above the bottom row. Amended 2026-12-21 (`DOC-0012b`) for OD-16 and OD-17: the handoff with several accounts, previous and next film. Amended 2026-12-22 (`DOC-R15`, `DOC-R14`) with what rounds 14 and 15 built (§4.3, §4.6, §4.7, §4.11.3, §4.11.4, §4.16, §4.17). **Amended 2026-12-22 (`UI-12`) for the new look (OD-22):** §1 to §3 rewritten, a block "The look" in every screen of §4, §7.8 and §11 new. The owner's answers of the same evening are in it: the colouring (Velours, §2.2), the font (Rubik, §2.4), the 18 changes J1 to J18 (§5.4), the device order. Pictures: [`design/`](design/README.md) |
| **Inputs** | [`00-context.md`](00-context.md) (source of truth), [`decisions-log.md`](decisions-log.md) (wins over every other document), [`02-prd.md`](02-prd.md), [ADR-0019](adr/0019-content-languages.md) (content languages), [`01-discovery/market-and-api-research.md`](01-discovery/market-and-api-research.md), [`01-discovery/feature-brainstorm.md`](01-discovery/feature-brainstorm.md). Routes, the Back pipeline and the focus engine are aligned with [`03-architecture.md`](03-architecture.md) and ADR-0006 |
| **Feeds** | Architect (focus engine, routes, platform adapters), tech lead, developers, QA (design checklist in §9) |

**How to read this document**
- Requirement IDs (`US-xx`, `ONB-02`, `LIVE-04`…) come from the PRD. **Release tags follow PRD §3: Step A, v0.1, v0.2 and Later** ("Later (was R2)" is the old order; 07 §6 replaces it). The screen inventory (§4.0) gives each screen's release. Anything designed ahead of its release is marked, so nobody builds it early.
- **UNVERIFIED:** marks a design assumption that needs a real device. The PRD's Gate 0 check is named when one exists (for example G0-1). **G0a** is the device probe in Step A; **G0b** checks the first app build on the devices (PRD §9.1).
- **TV px** means CSS pixels on the 1920×1080 TV design canvas (§3.2). Phone, Fold and desktop values are plain CSS px, which equal points on the iPhone.
- Placeholders only: `http://provider.example:8080`, `USER`, `PASS`. Names such as "Trial Monday", "Channel A", "FR | News" and "The Long Film Title" are invented examples.
- The product is called **Salon** (OD-04). The wordmark in the frames is the plain word "Salon".
- **What changed on 2027-01-02 (`AND-03e`):** in the Android app a phone and a tablet receive accounts too, **Receive from another device** (§4.1, §4.2, §4.3, §4.4): the same S04 in a touch layout, with the words of this device (§4.3.1). S05 keeps its name, **Send to TV**, and says "the other device" of the one that receives (§4.3.2).
- **What changed on 2027-01-02 (`AND-05b`; [ADR-0021](adr/0021-android-app.md) §4):** in the Android app, the subtitles' look and the size of their letters (§4.11.1), and the words of a film or a channel whose sound this device can't play (§4.18).
- **What changed on 2027-01-02 (`UI-23`; US-75, OD-33):** the actors on a film's and a series' page, and an actor's page with what the household's accounts have: §4.9.1, and its rows in §4, §4.8, §4.9 and §5.4.
- **What changed on 2027-01-01 (`UI-22`; US-74, OD-34):** films and series by the language they were made in and by year, with one sheet of filters, designed for the TV first: §4.7.1, and its rows in §2.10, §4.15.2, §5.4 and §5.9.
- **What changed on 2027-01-01 (`AND-03`; [ADR-0021](adr/0021-android-app.md) §3.4):** in the Android app, **Home server**, where its address is typed (§4.12.5), and the ways to it: Receive from my phone (§4.1, §4.3), Search (§4.10). There too, Back on Home leaves without a question, as J5 said (§5.2 row 10), and no sentence names a browser (§7.6).
- **What changed on 2027-01-01 (`US-34b`, the owner's remark on the real app):** the seasons and the episodes while one plays, by a key in sight, **Episodes** (§4.11.1, §4.11.4, path 6b of §5.9); **See the series** on a begun episode's card (§4.5); OK held on a card of Continue, on the TV (§6.3).
- **What changed on 2026-12-23 (`CORE-20`; OD-24, OD-25, OD-26):** one card per film and per series under All accounts, designed ahead for `US-71`: §4.5, §4.7, §4.8, §4.9, §4.11.7 (the same account's other version comes first when one doesn't start), §4.11.8, §5.5; and in the search: §4.10.
- **What changed on 2026-12-22 (`UI-12`; OD-22), the new look:** the TV with its remote is the design target, then the Fold, then the phone, then the laptop. New tokens, type, shapes, focus and motion (§2); the wall, the table and its slot, the arch window (§2.12 to §2.17, §3.6); what the design asks of the Android app (§3.7); a block **"The look"** at the head of each screen (§4), with [one picture per screen](design/README.md); the 18 changes the owner said yes to (§5.4); Arabic blocks and digits (§7.7, §7.8). What was dropped on purpose is listed in §11. The app gets it item by item, `UI-13a` to `UI-20` (07 §6.1): **until an item is merged, its screen follows v2.**
- **What changed on 2026-12-23 (`UI-12`), the second pictures:** what was still to draw is drawn, and what drawing it settled is in place: the poster whole in the window (§2.14), the end of a film on the wall (§4.11.2), the phone held sideways and the Fold's player (§4.11.4), a channel's evening (§4.6, §2.17), Home without history and before an account ends (§4.5), the accounts received (§4.3.1), margins, targets and tab labels on touch (§2.5, §3.3), how wide words may be on the wall (§3.6), where the light hangs and how large the window is on every kind of touch screen (§2.12, §2.14), one name for the list of sources (§4.11.7).
- **What changed on 2026-12-23 (`US-41b`, `CHORE-BACKUP-16`):** Export and Import library as built (§4.12): where they show, the words, how the outcome is told; a file that holds the accounts has a name of its own.
- **What changed on 2026-12-22 (`US-69c`):** Movies and Series under All accounts as built (§4.7): a source's failure and the accounts still being read are worded, and an answer that comes later moves nothing.
- **What changed on 2026-12-22 (`DOC-R15`):** what `#/send` says without the companion (§4.3, §4.3.2); the **From:** switch of Movies and Series shows from two sources on, not two accounts, and a chosen source stays chosen (§4.7, §5.5, §8.2); the status line of Content languages names all the accounts of the server (§4.17).
- **What changed on 2026-12-21 (`DOC-0012b`; OD-16, OD-17, [ADR-0012](adr/0012-phone-to-tv-account-handoff.md)):** the phone-to-TV handoff comes forward to round 14 and carries several accounts: **Receive from my phone** (S04) with the TV's list of received accounts, and **Send to TV** (S05) with checkboxes and All (§4.3, and its places in §4.1, §4.2, §4.4, §4.5). In the player, **Previous film** and **Next film** with the channel keys and the sideways swipe, and the end card of a film (§4.11.2, §4.11.8, §5.8, §6.2). Placeholder account names in the frames: Trial Monday, Backup, Spare, Fourth, Old trial.
- **What changed on 2026-12-20 (`DOC-0020`; OD-14, OD-15, ADR-0020):** the account chooser with **All accounts** (§4.4); Home, Live TV, Movies and Series under All accounts (§4.5–§4.7); other sources in the player: the failure panel's offers, the sheet of sources, the source line and the notice (§4.11.7); **When a stream fails** and **Live TV from every account** in Settings (§4.12); Content languages' account chooser (§4.17); the player's touch gestures are v0.1 (§4.11.4, §5.8); a failure shows as a panel above the player's bottom row (§4.14.2). Placeholder account names in the frames: Trial Monday, Backup, Spare, Old trial.
- **What changed in v2 (2026-12-07):** the content-language step S20 and its Settings screen (§4.17); language chips and track notices (§4.18); the audio and subtitle preferences (§4.12.2); the interface-language setting (§4.12.3); the French interface in v0.1 (§7.6); index-based focus (§5.3, CTO C-8); Back row 7 tied to US-12 (§5.2, C-15); release marks everywhere: Search (S14) and Receive from phone (S04, S05) are v0.2.

---

## 0. Summary

One responsive web app, one component set and one dark theme serve four kinds of screen. **The TV with a remote is the target** (OD-22): each screen is drawn for it first, with arrows, OK and Back, and must be simple there; the Fold and the phone come next and may offer more, one level down. The look is modern and quiet: one main thing per screen, few words, few shapes. The **UI mode** (`NAV-13`: TV, touch or desktop), not the window width, decides the input model and the layout family. The width only picks the column count within a family.

### 0.1 Key design decisions

| # | Decision | Why |
|---|---|---|
| UX-1 | **The UI mode drives the layout family; the width only sets the columns.** TV mode always gets the 10-foot layout and the focus system, even in a small window. | A TV browser can report odd widths (720p, browser toolbars). A phone in landscape is wider than a small TV window. Width alone guesses wrong (PRD §5.3). |
| UX-2 | **TV is designed once at 1920×1080 and scaled by the root font size** (`1rem = viewport width ÷ 120`, so 16 px at 1920). Every TV token is in rem. | One set of TV specs works at 720p, 1080p and 4K with no second layout and no `transform: scale` (which blurs text and breaks pointer hit-testing). |
| UX-3 | **Four signs say where the focus is, one rule for all.** A picture gets a thick linen frame with a dark gap, grows to 1.08 and has the lamp's light under it; a control of words fills with linen, with a dark gap and a ring in the lamp's colour; and the wall says the name of what is focused. (amended, OD-22) | The frame meets PRD §5.7 everywhere. The fill makes small controls readable from 3 m. The dark gap keeps 3:1 contrast against both a white poster and the dark table. Naming the thing in large letters is the sign one reads without looking for the frame. |
| UX-4 | **Anchored scrolling.** Content moves and the focus stays in a fixed lane: Home rails keep the focus in the first visible slot, grids keep the focused row at the top, lists keep two rows of context above the focus. | The eye always knows where to look. Scroll positions are simple arithmetic, which helps the 100 ms focus budget and virtualisation (`PERF-03`). |
| UX-5 | **The TV header is one line:** the mark, the sections **Home · Live TV · Movies · Series · Settings**, the accounts control, the clock. **Search joins as the first section in v0.2**, a magnifier before Home (the laptop's since `US-37`, the TV's since `UI-10`). Moving the focus across the sections switches after a 350 ms pause. (amended, OD-22: v2 had two lines) | It leaves the wall and the table their room, keeps the sections in words that read from 3 m, and keeps the PRD press budgets: switching account in 4 presses (US-07) and, from v0.2, reaching Search from Home in 2 (US-37), with plain D-pad moves and no hidden shortcuts. |
| UX-6 | **Back from any top-level section goes to Home; from Home it leaves:** in the Android app without a question, in a browser after "Leave Salon?" (amended, OD-22, J5). Switching between tabs replaces the top of the app's navigation stack instead of adding to it. | Back always means "up one level", never "replay my tab hopping" (US-12). This is what Android's own apps do, on the phone and on the TV. |
| UX-7 | **Category rails select on focus** (after a 350 ms pause). Right or OK moves into the list or grid. | Browsing categories with the D-pad becomes one key per category. The pause stops fast scrolling from firing a request per category (`PERF-09`). |
| UX-8 | **The VOD player puts the focus on the seek bar.** Left/Right seek, OK pauses, Down reaches the keys, straight from the bare picture too (OD-22, J7). Seeks are committed **500 ms after the last press**. | It resolves the clash between "Left/Right skip 10 s" (US-42) and "Left/Right move between buttons". The pause turns 6 quick presses into 1 range request on the tokenised URL. |
| UX-9 | **The live player reserves each arrow for one job:** Up/Down zap, OK opens the channel list, Left goes to the previous channel, Right opens the options sheet. The live table shown after a zap never takes the focus, and shows where each arrow leads (§4.11.3). | Zapping twice quickly must never fall into a menu. Every live action stays reachable with the arrows, OK and Back alone (PRD §5.4). |
| UX-10 | **v0.1: the TV login is the typed form with the system keyboard.** Text fields open the keyboard only on OK, and Enter/Done moves to the next field. **With the companion, "Receive from my phone" becomes the first and focused way to log in** on TV, with the form as the fallback (round 14, OD-16). | Typing a password with a remote is the worst pain in the market research (§1.3), but the handoff needs the companion. Opening the keyboard on focus would trap the D-pad in the first field. |
| UX-11 | **No live video preview while browsing channels.** The wall says what the focused channel shows and until when, with its logo in the window. No video. | The account may allow one stream only (`max_connections = 1`). A preview would hold the only connection and fight the real player (`LIVE-16` is Later). |
| UX-12 | **On the iPhone, landscape playback fills the viewport with our own player**, not the system full-screen player. The system full-screen stays available as a button. | Our overlay (zapping, channel list, next episode, errors) stays visible. A Home Screen app has no browser bars, so filling the viewport looks full screen. UNVERIFIED (G0-3). |
| UX-13 | **Search arrives in v0.2 and uses the system keyboard on TV.** The layout keeps the field and the first result row in the top half of the screen. An in-app on-screen keyboard is designed here for Later (`SRCH-05`). **v0.1 has no Search tab, tile or route.** As built: the phone, the Fold and the laptop (`US-37`), then the TV (`UI-10`), §4.10. No TV keyboard has been tried on the real TV yet: UNVERIFIED (`UV-4`). | PRD scope (OD-03: `SRCH-01`, `SRCH-02` and `SRCH-10` in v0.2; `SRCH-05` and `ONB-04` Later). The in-app keyboard comes forward only if G0a shows the TV keyboards are unusable for search. |
| UX-14 | **Skeletons are static on TV** (no shimmer). A spinner appears only after 500 ms. Cached content shows at once and refreshes silently. | A moving gradient repaints large areas on weak TVs. Showing old data at once feels faster than any animation (PRD §5.5). |
| UX-15 | **Designed now, built later:** Search (S14) for v0.2 (the handoff, S04 and S05, came forward to round 14, OD-16); the "Recently added" row (`HOME-03`), channel number entry and the LG number pad (`LIVE-03`), colour-key hints (`NAV-04`) and the touch gestures OD-14 left Later (swipe down to close, pinch to zoom; `NAV-08`), all Later. v0.1 layouts leave room for them. (amended 2026-12-20, OD-14 item 2: the player's double-tap seek, volume swipe and live sideways swipe are v0.1, §5.8) | Follows the PRD's scope (OD-03, PRD §3.4) while keeping the later work cheap. |
| UX-16 | **One language step, then out of the way.** After the first login on a provider host, "What does your family watch?" (S20) shows four switches (all on) and a review list with counts such as **Live 113/181**. **Save and continue** is focused, so the defaults take one press, and Back does the same. The same screen is Settings → Content languages. | About 350 provider categories in many languages would bury the household's 210 (OD-01). Pre-ticked defaults make the step a confirmation, not a chore; the review list lets the owner fix the classifier's mistakes in place (US-63). |
| UX-17 | **Language is shown in words, never in colour.** Language chips (FR, AR, EN, Sub, Dub AR) are short text chips on cards and detail pages, at most two on a card; switches and ticks state their value with a word or a shape. | `A11Y-05` and colour-blind safety; the chips must stay readable on a focused card. A TV card is 206 TV px wide, so two chips plus a badge is the limit (§4.18). |
| UX-18 | **French from v0.1: every label is designed for +30 % length.** Buttons and tabs grow with their label and never truncate; a row that doesn't fit wraps or stacks. Dates and numbers come from `Intl` in the interface language. | OD-02: English and French interfaces in v0.1. French runs 15–30 % longer than English, and short labels grow even more (§7.6). |
| UX-19 | **Focus moves by index in rows, grids and lists.** Geometry is used only inside small free-form zones (forms, dialogs, button rows), from rectangles measured once per layout. | Predictable moves and the 100 ms focus budget on a slow TV: nothing reads the layout during a key press (CTO C-8, ADR-0006, §5.3). |
| UX-20 | **What you look at hangs on the wall; what you do lies on the table** (OD-22). On the TV the wall says what the remote is on, the table holds what one chooses from, and a side sheet holds one more choice, closed with Back. On touch the table is fixed at the foot, with a slot for the screen's main action over the tabs (§2.13). | One grammar for every screen: the eye reads at the top, the thumb and the remote work at the bottom. Learned once, it holds from Home to the player. |
| UX-21 | **One main thing per screen, one window** (§2.14): the arch shows it, its title is the largest text. Ornament only where a picture is missing. | Modern and simple (OD-22). It also costs a weak TV one large picture at most. |
| UX-22 | **The hour a thing ends,** "ends at 22:06", wherever one chooses or watches and the length is known (§2.15). | It answers the question one has in the evening, without arithmetic. |
| UX-23 | **The evening as a grid** of the favourite channels on the TV and the Fold (§2.17), from the now and next Salon already reads. | What is on, how long still, and what follows, for five channels at a glance, with no new request. |
| UX-24 | **The phone has more, one level down:** the ⋯ sheets hold what the TV leaves out. A long press is a shortcut to them, never the only way. Same names, same icons, same look on both. | The TV stays simple; arranging things is easier with a finger (OD-22). |

### 0.2 Alignment with the brief and the PRD
The design brief asked for a few things that the PRD schedules later. They are designed here but marked:
- **Home "Recently added" row:** Later (`HOME-03`, built from the server index). The v0.1 Home has Continue watching, Up next, Favourite channels, Favourite films, Favourite series and the section tiles (US-16).
- **Channel number entry:** Later (`LIVE-03`). LG never delivers the digit keys to apps (research TL;DR 1), so the design adds an on-screen number pad (§4.11.5).
- **Search:** v0.2 (OD-03). v0.1 shows no Search tab or tile. `US-37` brought it to touch and the laptop, `UI-10` to the TV.
- **Receive from my phone and Send to TV:** built in round 14 (OD-16), shown only where the companion answers (§4.3). Without it the TV login is the typed form with the system keyboard (§4.2).
- **On-screen keyboard:** Later, for search (`SRCH-05`) and for login (`ONB-04`). v0.1 uses the system keyboard; the phone handoff (`ONB-05`, round 14) saves typing at all.
- **Phone gestures:** (amended 2026-12-20, OD-14 item 2) v0.1 has tap and normal scrolling, and in the player double-tap to seek, a swipe for the volume and, on live TV, a sideways swipe to change channel (`NAV-08` lite, §5.8). Swipe-to-close and pinch stay Later.

Three small additions go slightly beyond the PRD's text. Each costs well under a day and supports a PRD target:
1. The **star button at the end of each channel row**, so a channel becomes a favourite in 2 presses (US-25). (amended, OD-22: on touch one tap, as before; on the TV the star is a mark and the channel's side sheet does it, still in 2 presses, §4.6)
2. (dropped, OD-22) v2's **one-line key hint** in the live banner for a device's first 10 zaps: the live table now shows, by their place, where the arrows lead (§4.11.3, §11).
3. A **position pill** ("1,240 of 5,000") while scrolling fast through long grids and lists, in v0.1 on TV (`UI-04`, §5.3 rule 5); `NAV-06` lite adds the faster repeat in v0.2.

---

## 1. Design principles

Each principle comes with the rules that make it testable.

### P1. One design, three inputs
The same screens, components and words serve the remote, the finger and the mouse.
- Every action works with **arrows + OK + Back alone** on TV, with **touch alone** on the phone, and with **the Magic Remote pointer alone** on LG (PRD §5.4).
- Nothing depends on hover, a long press or a gesture only. Long press is always a shortcut to something that also has a visible button.
- **The TV comes first:** a screen is drawn and tried with four arrows, OK and Back, then given to the finger and the mouse. Any other key is a shortcut. The TV asks for no typing where the phone can do it.
- Each screen has **one layout family per mode**, never a separate screen design per device. Differences are data: where the table's edge is, what the slot holds, column count, text scale.

### P2. Speed feels like quality
- **The app reacts within 100 ms** to every key: the focus moves, the banner appears, the button shows its pressed state. Network work never blocks focus movement (PRD §5.1).
- **Show what you know at once:** cached lists, saved library details and list fields (poster, title) appear immediately. Details fill in when they arrive (US-27).
- **No spinner before 500 ms.** Skeletons hold the layout so nothing jumps when data lands.
- **Cheap pixels on TV:** only `transform` and `opacity` animate. No blur, no animated shadows, at most 1,500 page elements (PRD §5.1, US-15 AC3).

### P3. Focus is always visible
- **Four signs** (§2.8): framed or filled with light, larger, lit from under, and named on the wall. It can be found from 3 m without looking for it.
- **Exactly one** element has the focus in TV mode, at all times, including during loading and errors (US-11 AC1).
- The focused element is **never hidden**: not off screen, not under an overlay, not under the system keyboard. It scrolls into view before the frame is drawn (US-11 AC6).
- **The focus goes back where you left it** when you return with Back or switch back to a tab (§5.5).
- A background refresh **never moves the focus**. If the list changes, the focus follows the same item by its ID.

### P4. Back is always predictable
- Back goes **up exactly one level**: overlay → screen → previous screen → Home → out (§5.2).
- **Out, from Home only:** the Android app leaves without a question, as Android's own apps do; a browser asks "Leave Salon?" with **Stay** focused (OD-22, J5). From anywhere else a single press never leaves the app.
- Every non-root screen on the phone shows a visible **‹ Back** button, because a Home Screen app has no browser back button.

### P5. Modern, simple, content-first (amended, OD-22)
- **One main thing per screen,** and it is the largest. If a line of words, an icon or a shape can go, it goes.
- **A dark room with one lamp.** The wall and the table have a colour of their own (v2 was neutral); the light says where one is. The pictures stay the brightest thing on screen.
- **The lamp's colour means something is on:** the open section, the place reached, the hour it is, a favourite. It is never decoration.
- Ship nothing: no images except the app's own icons, mark and font. A missing picture becomes an ornament made of three shapes with the title on it (§2.11), never a stock picture (PRD §7, L1).

### P6. Never a dead end
- Every failure names the cause in plain words and offers a next step: Retry, Replace, Switch account, Open in VLC or Back (US-51). The words are in §4.14.
- Features a device or source can't do are **hidden**, not shown greyed out with nothing behind them. Empty menus are never shown (US-44 AC3).

### P7. Honest about the device
- Playability badges say before Play what will happen on this device ("Plays in VLC") (US-28).
- Badges never block: "Try here anyway" is always there.

### P8. Private by default
- Passwords are masked everywhere. **Show** is explicit and masks again after 30 s (US-10).
- Hosts and usernames are partly hidden on every screen: `http://pro•••:8080`, `US•••`.

---

## 2. Design system tokens
Rewritten on 2026-12-22 for the look the owner chose ([OD-22](decisions-log.md)). The section numbers are those of v2; §2.12 to §2.17 are new.

> The colouring is **Velours** and the font **Rubik** (OD-22). Every rule is written with token names. The running app has these values since `UI-13a`; those of v2 are in the git history of this file.

### 2.1 How tokens work
- Tokens are CSS custom properties with semantic names, for example `--color-bg-canvas`, `--space-4`, `--type-body-size`. They live in one file, `packages/ui/src/styles/tokens.css`. No component writes a colour, a size of type or a duration of its own.
- **The names of v2 stay, as roles.** `color-bg-surface-2` was "a raised grey"; it is now "the table". A screen that nobody has redrawn yet is therefore repainted by the token file alone, and never shows two looks side by side. New roles get new names (§2.2).
- The UI mode sets `data-ui="tv" | "touch" | "desktop"` on the root element. Each mode overrides only the tokens that differ (type sizes, spacing, radii, motion).
- **TV mode** sets the root font size to `100vw / 120`. That gives 16 px on a 1920 px wide viewport, 10.67 px at 1280 and 32 px at 3840. Every TV token is in rem: **TV px ÷ 16 = rem**. A 24 TV px body text is `1.5rem`.
- **Touch and desktop modes** keep the browser's root size (normally 16 px), so the system text-size and zoom settings still work (§7.2).
- The CSS uses only logical properties, as required for right-to-left (PRD §5.8, US-61 AC5), and only their **longhand** forms (`margin-inline-start`, `padding-inline-end`, `text-align: start`): the shorthands (`margin-inline`, `inset-*`) need Chromium 84–88, newer than the webOS 6 floor ([`03-architecture.md`](03-architecture.md) §1.3). Gradients, `border-radius` with two values and `radial-gradient(ellipse …)` are fine on Chromium 79 (checked with a prototype, `UI-12`). Flexbox `gap` isn't.

### 2.2 Colour (dark theme, the only theme)
`PERS-06` themes are Won't. The picture is the only bright thing in the room: the wall is dark, one lamp lights it, the table is a shade of its own.

**The roles and their values.** The colouring is **Velours**, the owner's choice among three (OD-22): a plum wall, a warm lamp, and a table of a cooler violet, which is what makes the lamp glow. The values go into `tokens.css` as they stand here.

| Token | What it paints | Its relation to the others | Value |
|---|---|---|---|
| `color-bg-canvas` | The wall where a flat colour is needed: behind the first paint, the gap of the focus, the launch screen, `theme-color` | The darkest value of the wall | `#07030D` |
| `color-wall-top` · `-mid` · `-low` (new) | The wall, from its top to its foot. | Darker toward the foot, so the table stands out | `#230A30` `#140720` `#090411` |
| `wall-light` (new; four variants, plus the player's) | The lamp's light on the wall (§2.12): one ready-made list of gradients | Starts at the lamp's warm heart, ends in the wall's own colour | below |
| `color-bg-surface-1` | A piece hanging on the wall: a row, a field, a card without its picture | One step lighter than the wall | `#2A0F3A` |
| `color-bg-surface-2` · `color-table-low` (new) | The table, the sheets, the menus and the dialogs: top and foot of their gradient | A hue the wall doesn't have, so the eye reads a second object | `#21164F` `#0E0928` |
| `color-bg-surface-3` · `color-key-low` (new) | A key on the table: a button, a chip, the programme in the evening grid: top and foot | Lighter than the table | `#3A2A7A` `#271B58` |
| `color-table-edge` (new) | The lit top edge of the table and of a sheet, 2 px | The lamp's light, at 90 % in the middle and 0 at both ends | `#FF8FA6` |
| `color-key-edge` (new) | The 1 px light on a key's top edge | At 40 % | `#A996FF` |
| `color-line-subtle` | Dividers. Rare: space separates first | Decoration, no contrast asked. It vanishes on a key: not used there | `#4C3169` |
| `color-line-strong` | Field borders, switch tracks (control boundaries) | 3:1 at least on the wall, on surface-1 and on surface-2. Not on a key | `#92709A` |
| `color-text-primary` | Titles, body, labels ("linen") | The same value as `color-focus` | `#FFF3EC` |
| `color-text-secondary` | Facts, hints, on the wall | — | `#E9C3D6` |
| `color-text-tertiary` | Counts, raw provider names, on the wall | — | `#B08CB6` |
| `color-text-on-table` (new) | Facts and hints on the table and on a key: inside the table, `text-secondary` and `text-tertiary` are set to it | — | `#C9BDF2` |
| `color-text-disabled` | Disabled labels (exempt from contrast rules, always paired with a reason) | Readable, clearly off: 3.1 at least on the wall and the table | `#7D6884` |
| `color-text-inverse` ("ink") | Text on linen, on the lamp and on the main button | — | `#2B0522` |
| `color-text-inverse-soft` (new) | Second-rank words on the same fills | — | `#5C1840` |
| `color-accent` ("the lamp") | What is lit: the dot of the open section, the thread, the hour it is, an icon's lit part, a favourite's star | One of the two warmest colours of the screen | `#FFC57D` |
| `color-accent-2` (new) | The thread's start, the second light of an icon | — | `#FF6A85` |
| `color-accent-1-button` · `-2-` · `-3-` (new) | The three stops of the main button on touch and desktop | Ink on every stop | `#FFDB97` `#FFA06E` `#FF6F88` |
| `color-glow` (new) | The halo under the focused picture, on the table under the open section and behind the hour in the grid: `radial-gradient` from 70 % to 0. The wall's hue, never the lamp's: gold on the table's hue turns brown | — | `#FF4F86` |
| `color-focus` | The focus frame and the filled focus (§2.8) | = `text-primary` | = `text-primary` |
| `color-thread-track` (new) | The part of the thread not yet watched | 3:1 against the thread, on the table and on a shaded picture | `text-primary` at 20 % |
| `color-plate-1` · `-2` · `-3` (new) | The plate behind a channel's logo | A middle tone: a white logo and a black logo both read on it | `#C3B2F2` `#8D78CC` `#6A54AE` |
| `color-orn-1` to `-4` (new) | The four colour ways of the missing-picture ornament (§2.11): ground, arches, bowls, dot | Replace `color-tile-1` to `-8` | below |
| `color-veil` (new) | Behind words on a picture; behind a sheet (62 % of the wall's low colour) | Its strengths over a picture: `color-veil-clear` 0 %, `-mid` 72 %, `-strong` 85 % | `#12051C` |
| `color-danger` | Failed, expired (§2.3) | Told apart from the lamp by its hue **and** by its icon and word, as the next three | `#FF8E86` |
| `color-success` · `-warning` · `-info` | Status (§2.3) | The same. The warning is a sharp yellow, so that it is never taken for the lamp's gold | `#76DCA8` `#FFDE4D` `#86C8FF` |

**The wall's light, `wall-light`.** One ellipse per screen, its four stops from the lamp's heart to the wall, one set per section (§2.12). The recipe is the same for all: heart 96 % at 0, hot 95 % at 15 % and 82 % at 26 %, mid 76 % at 41 % and 42 % at 56 %, far 46 % at 70 % and 18 % at 86 %, nothing at the edge.

| `data-light` | Heart, hot, mid, far |
|---|---|
| `home` | `#FF9A66` `#FF4F78` `#B31D7C` `#46125F` |
| `live` | `#FFB066` `#FF5B62` `#B81F62` `#4A1258` |
| `films` | `#FF7FA0` `#E9368F` `#8E1F93` `#38146A` |
| `series` | `#E58CFF` `#A745F0` `#5B28B8` `#26176B` |
| `off` (the player) | none |

**How strongly the lamp burns, `data-lamp`:** `full` (1, the default); `low` (two thirds: another source is being tried, a page can't show, or, on touch, a film has ended); `faint` (a third: no source is left, or playback was stopped). The light is painted alone on **one layer of its own** over the wall's gradient, and a level is that layer's opacity, so the light can be left out as a whole on a TV that can't afford it (§3.7). **Below `full`, the heart stop takes the hot stop's colour,** on every device: orange thinned over violet turns olive.

**The ornament's four ways** (ground · arch, three rings from outside in · bowl, three rings · dot):

| Way | Ground · arch · bowl · dot |
|---|---|
| 1 | `#1D1450` · `#30217A` `#FF8A73` `#241963` · `#3D2C92` `#FFD6A0` `#1D1450` · `#FFC57D` |
| 2 | `#4A1050` · `#741C6E` `#FF6E86` `#4A1050` · `#8A2A7C` `#FFD9C4` `#5C1660` · `#FFC57D` |
| 3 | `#8E1C4E` · `#B32B5E` `#FFB27A` `#8E1C4E` · `#C43B66` `#3A2683` `#8E1C4E` · `#FFE3BE` |
| 4 | `#2B0F3A` · `#4B1C61` `#C9A2FF` `#2B0F3A` · `#5A2674` `#FF8A73` `#2B0F3A` · `#FFC57D` |

**What the values must pass, and what they give** (WCAG ratios computed from the flat values above, at the gradient's lightest stop; to measure again on the built screens). A pair that misses its line on a built screen goes back to the designer; it is never settled by a developer's eye.

| Pair | At least | Velours gives |
|---|---|---|
| `text-primary` on the wall · the table · a key | 4.5 | 16.7 · 14.9 · 10.8 |
| `text-primary` on the light's **mid** stop, the worst of the four sections | 4.5 | 7.6 |
| `text-primary` on the light's **hot** stop. **No word ever sits there** (§2.12) | — | 3.0 |
| `text-secondary` on the wall · on the light's mid stop, worst section | 4.5 | 11.4 · 5.2 |
| `text-tertiary` on the wall. **Never on a raised piece or on the light** | 4.5 | 6.3 |
| `text-on-table` on the table · under the focus' halo · on a key | 4.5 | 9.3 · 7.1 · 6.7 |
| Words on a programme piece tinted up to the hour (semibold, 28 TV px: 3 is enough) | 3 | 5.5 |
| Ink on linen · on the lamp · on the button's three stops | 4.5 | 16.8 · 11.8 · 13.8, 9.2, 6.9 |
| Soft ink on linen · on the button's last stop | 4.5 | 11.6 · 4.7 |
| `accent` as a mark, on the table · on a key | 3 | 10.5 · 7.6 |
| `accent-2` as a mark, on the table · on a key | 3 | 5.9 · 4.3 |
| The thread's start against its track, on the table | 3 | 3.3 |
| `danger` as words, on the table · on a key | 4.5 | 7.3 · 5.3 |
| Linen frame against the dark gap · the gap against a white poster | 3 | 18.8 · 20.4 |
| A white · a black logo on the plate's middle | 2.5 | 3.7 · 5.7 |
| `text-primary` over a **white** picture under 62 % of veil | 4.5 | 5.2 |
| `line-strong` on the wall · a piece · the table. **Never on a key** (2.8) | 3 | 4.3 · 4.1 · 3.9 |
| `success` · `warning` · `info` as words, on the table | 4.5 | 9.7 · 12.2 · 9.1 |
| The same three on a key | 4.5 | 7.0 · 8.8 · 6.5 |
| Ink on a chip filled with a status colour, the worst of the four | 4.5 | 8.2 |
| `text-disabled` on the wall · the table (no line to hold) | — | 3.6 · 3.2 |

**No pair misses its line.** On the finished drawings, read from their pixels (the designers' measure, eight screens), the lowest pair of words is 4.5, a section's name in 27 TV px, where 3 is enough; the accounts icon, a mark, stands nearest the light and has 4.3, with Home's light where §2.12 puts it.

Text over video or a picture sits on the table, on a plate or on the veil. Never straight on the picture.

### 2.3 Status recipes (never colour alone)
Every status pairs a **shape (icon)** and a **word** with its colour (`A11Y-05`, US-60 AC3).

| Status | Recipe | Example |
|---|---|---|
| Active | success check icon + "Active" on surface-3 | `✓ Active` |
| Expires in more than 6 h (within 7 days) | plain words, clock icon + countdown. Shown where the account is shown (chooser, accounts, status), no longer in the top line (§4.4) | `◷ 3 d 4 h` |
| Expires in under 6 h | **filled warning chip**, warning icon + countdown, inverse text. In the TV's top line at rest: its warning icon alone, on the corner of the accounts icon, whether a name stands beside that icon or not; the countdown comes while the remote is on it (§4.4) | `(!) 5 h 12 min` |
| Expires in under 1 h | **filled danger chip**, alert icon + countdown | `(x) 41 min` |
| Expired / Banned / Disabled | filled danger chip with the word | `(x) Expired` |
| Unknown status | neutral chip, question icon + raw status text | `? Suspended` |
| Watched | check icon in the lamp's colour at the card's bottom end, label "Watched" for screen readers | `✓` |
| In progress | the thread (§2.15), and where a line of words is there, the hour it ends | `▓▓▓●░░░` |
| Playability | solid dark badge with an icon and text | `MKV · Plays in VLC` |
| Playing now (in lists) | small play icon in the lamp's colour + "Playing" for screen readers | `▶` |
| Open: section, category, season | **one dot of the lamp's colour** beside or under the word, and the word in semibold. On touch: a chip becomes a key and semibold, a tab lights its icon and is semibold | `● Films` |
| Chosen: the option in use in a sheet or a menu, a setting's value, the view in the accounts' sheet | **a tick** and the word in semibold, on every device. The dot never means this | `✓ French` |
| Language (OD-01) | text chip on surface-3: the language code as a word, never a flag or a colour (§4.18) | `FR` `Sub` `Dub AR` |
| Ticked / not ticked (S20 review list) | tick-box shape + "shown" / "hidden" for screen readers | `☑` `☐` |

**A mark inside a focused control turns to ink with the words.** On TV the focus fills a control with linen; the dot, the thread, the star, a status icon and an icon's lit parts drawn in light colours would vanish on it (measured on v2: the accent had 2.7:1 there, `CHORE-PLAYER-15`). `focus-ring.css` therefore redefines **every mark token** inside `.focusFill.is-focused`: `accent`, `accent-2`, `success`, `warning`, `danger`, `info`, `thread-track`, `line-strong`, `text-on-table` and the icon variables take ink or soft ink. A component never handles this itself. `UI-13a` does it; `UI-20` proves it on every screen.

### 2.4 Typography
**Fonts.** One bundled family for Latin and Arabic, variable from 400 to 700, under the SIL Open Font Licence, then the system's fonts for what it lacks: `"Salon", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", sans-serif`. The CSS name is `Salon`, so another family would touch one stylesheet and the font files only.

**Rubik** (OD-22): modern, Latin and Arabic drawn as one design, figures of equal width, capitals already centred in their line. The designers compared four families on Home, Live TV and the TV (El Messiri, Readex Pro, Alexandria, Rubik) before proposing it.

| `woff2`, weights 400–700, measured on 2026-12-22 | As Google Fonts cuts it | **Salon's subset** | Limit (PRD §5.1) |
|---|---|---|---|
| Latin file (preloaded) | 31.5 KB | **27.6 KB** | 28 KB |
| Arabic file (only when Arabic shows) | 30.1 KB | **19.0 KB** | 20 KB |
| The two together | 61.7 KB | **46.6 KB** | 48 KB |
| Latin extended (Turkish, Polish…; only when such a letter shows) | 15.7 KB | not shipped: the system font draws these letters | — |

**Salon's subset** keeps the letters of English, French and Western Europe with their punctuation, and the letters, marks and ligatures of the Arabic language (with پ, چ, ڤ, گ), without the Arabic of other languages, the presentation forms and the rarer signs; a letter that is missing falls back to the system font. Leaving the kerning out of the Latin file would save another 7.9 KB, if a budget ever needs it. Narrowing the weights to 400–600 saves less than 1 KB. A `woff2` isn't compressed again by gzip.

**How the files are made.** `tools/fonts/build-font.py` (`UI-13a`), run by hand and not by the build, reads the source TTF and writes the `woff2` files that are committed in `packages/ui/src/styles/fonts/` with the licence text (`OFL.txt`). It cuts the subset above, **adds the narrow no-break space** that French punctuation needs (§7.6), a fifth of an em wide. Rubik already has what the other families lacked: ten figures of one width (`tnum`) and capitals in the middle of the line box. The result: `font-variant-numeric: tabular-nums` keeps working, and no label, key or icon needs a nudge of its own. **It is set on clocks, countdowns, numbers and hours in columns only, never on a sentence:** in Rubik it widens the brackets too ("( 2023 )"). The tool is `fonttools`, pinned, run through `uvx`; it is not a dependency of the app.

These steps, and the loading below, were proved in Chromium 79 with a prototype on El Messiri and Readex Pro: figures of equal width at three weights, capitals centred to the pixel, each file loaded by its `unicode-range` and only when needed. UNVERIFIED for the Rubik subset, and on a real TV.

**How the files are loaded.** `@font-face` with `font-display: swap` and a `unicode-range` per file. `index.html` preloads the Latin file (`<link rel="preload" as="font" type="font/woff2" crossorigin>`: without `crossorigin` the browser fetches it a second time, even from its own origin), which Vite rewrites to its hashed path; the files are served from the same origin under `/r/<buildId>/`, which the CSP (`font-src 'self'`) and the immutable cache already cover. Line heights are fixed by tokens, so the swap from the system font moves no line vertically; it can change where a title wraps, once, on a very first visit. Text is never invisible.

**Old TVs.** Chromium 79 reads variable `woff2`. In Rubik, Arabic looks a little smaller and lighter than Latin of the same size: the script may draw the Arabic file 6 % larger, so that a line of both looks even (UNVERIFIED). A browser that fails to load the file shows the system font; everything stays readable, because no width is computed from the font.

**Scale.** Size / line height in px. TV values are TV px at 1080p. The two `type-wall` tokens are new; the others keep their names.

| Token | TV | Fold open, tablet | Phone | Desktop | Weight | Used for |
|---|---|---|---|---|---|---|
| `type-wall-1` (new) | 112 / 124 | 44 / 54 | 36 / 44 | 64 / 76 | 600 | The one big title of a screen: Home, a film, a series, Welcome, a failure. Two lines at most |
| `type-wall-2` (new) | 84 / 96 | 32 / 40 | 30 / 38 | 44 / 54 | 600 | The wall's title in a section (the film, the channel or the setting the remote is on); the title in the window on touch. One line; two as the step under `type-wall-1` |
| `type-display` | 56 / 64 | 28 / 34 | 28 / 34 | 40 / 48 | 600 | The player's title; the last step of a wall title that is too long; on the phone, a title that has no room beside its ⋯ in the window |
| `type-title-1` | 40 / 48 | 22 / 28 | 22 / 28 | 28 / 36 | 600 | Dialog, sheet and form titles |
| `type-title-2` | 32 / 44 | 20 / 26 | 18 / 24 | 20 / 28 | 600 | Row headings; the wall's one line of facts (400) |
| `type-body-lg` | 28 / 38 | 17 / 24 | 17 / 24 | 18 / 28 | 400, 600 for the name | Rows, keys, categories, tabs, plots |
| `type-body` | 24 / 32 | 16 / 24 | 16 / 24 | 16 / 24 | 400, 600 on keys | Facts at the end of a row, inputs, default text |
| `type-secondary` | 22 / 30 | 14 / 20 | 14 / 20 | 14 / 20 | 400 | Hints, captions |
| `type-label` | 22 / 28 | 13 / 16 | 13 / 16 | 13 / 16 | 600 | Badges, chips; tab labels on touch, 400 at rest and 600 when open |
| `type-numeral-xl` | 64 / 72 | 40 / 48 | 36 / 44 | 40 / 48 | 600, tabular | Number entry. The code of S04 on the wall uses 176 / 196 on TV (`UI-19`), and 56 / 64 on the page on touch (`AND-03e`) |

These sizes are set for Rubik.

Rules:
- **TV minimums:** 22 TV px for any word (PRD §5.7 asks for 20), 24 for body text, 32 for headings. Nothing on TV is smaller than 22 TV px, badges included.
- **Phone minimums:** inputs 16 px (iOS doesn't zoom in), body 16 px (PRD: at least 15), badges 13 px semibold only.
- **Big titles** have a tracking of −0.025 em in Latin letters and **none in Arabic**, whose letters join. A title that needs a third line steps down, `type-wall-1` → `type-wall-2` → `type-display` (112, 84, 56 on TV; 44, 32, 28 on the Fold): the first size that holds in two lines (§3.6 has the one exception, a wall too full for them), then an ellipsis; its full text is the accessible name.
- **Line length:** TV plot text at most 60 characters per line (`max-width: 60ch`). Phone text runs the full width minus margins.
- **Case:** sentence case everywhere. No all-caps labels: they read badly in French and don't exist in Arabic.
- **Truncation:** only provider text (titles, names, plots) is truncated, with an ellipsis, and the full text is always reachable (the wall on TV, the detail page, the screen reader name). Interface labels never truncate; they wrap to a second line. Buttons and tabs grow with their label (§7.6).
- **Fewer words.** A line that repeats what the picture, the place or the focus already says goes. Every screen's block "The look" (§4) lists the words it keeps.

### 2.5 Spacing
A 4-step base on phone and desktop, 8-step on TV.

| Token | TV px | Phone / desktop px | Typical use |
|---|---|---|---|
| `space-1` | 4 | 4 | Icon-to-text gap inside badges |
| `space-2` | 8 | 8 | Gap between two rows of a list |
| `space-3` | 12 | 12 | Padding inside chips and small buttons |
| `space-4` | 16 | 16 | Page margin under 400 px wide; padding inside rows |
| `space-5` | 24 | 20 | Page margin from 400 px wide, phone and Fold; gap between keys |
| `space-6` | 32 | 24 | Gap between posters; padding inside dialogs |
| `space-7` | 48 | 32 | Gap between cards of a row on TV (44 in the drawings); between rows |
| `space-8` | 64 | 48 | Large section separation |

### 2.6 Radii
Everything one can touch or choose is round; the wall's window is an arch; nothing has a square corner except the screen.

| Token | TV px | Phone / desktop px | Use |
|---|---|---|---|
| `radius-sm` | 8 | 6 | Badges |
| `radius-md` | 24 | 16 | Rows, fields, menus' lines, programme pieces |
| `radius-poster` (new) | 20 | 16 | 2:3 posters |
| `radius-picture` (new) | 24 | 18 | 16:9 cards, plates (a plate takes 60 % of its row's radius) |
| `radius-lg` | 40 | 28 | Dialogs, popovers |
| `radius-table` (new) | 56 | 32 | The table's top corners; the top corners of a sheet on touch; a side sheet's two inner corners |
| `radius-window-foot` (new) | 0 (the window stands on the table) | 26 | The two lower corners of the arch |
| `radius-pill` | 999 | 999 | Keys, chips, tabs, the thread |

The arch's upper corners are `border-radius: 50% 50% 0 0 / <half the width> <half the width> 0 0`: a half circle as wide as the window (§2.14). The focus frame's radius is the element's radius plus the frame's offset.

### 2.7 Elevation
There are three depths, and the eye reads them from their colour and one lit edge, never from a blurred shadow.

| Level | Surface | Edge | Shadow (touch and desktop only) | Used for |
|---|---|---|---|---|
| 0 | The wall: `wall-top` → `wall-mid` → `wall-low`, with `wall-light` over it | — | — | Every screen |
| 1 | A piece on the wall: surface-1 | — | — | Rows, fields, cards without their picture |
| 2 | The table: surface-2 → `table-low` | 2 px `table-edge`, fading at both ends | On touch: `0 -16px 40px` of the wall's low colour at 60 %, static | The table, side sheets, bottom sheets, menus, dialogs, the player's controls |
| 3 | A key on the table: surface-3 → `key-low` | 1 px `key-edge` inside the top edge | — | Buttons, chips, programme pieces |
| Veil | `color-veil` at 62 % | — | — | Behind a sheet or a dialog |
| Over video | The table itself carries the words, opaque. Over the picture, only round keys on dark plates of their own, on touch, where there is no band beside it (§4.11.4). The wall isn't painted on the player's screen (§3.7) | — | — | The player |

**Forbidden on TV:** `backdrop-filter`, `filter: blur()`, animated or blurred `box-shadow`, full-screen semi-transparent layers that change every frame. A halo is a `radial-gradient`, not a shadow.

### 2.8 Focus and interaction states
**On TV, four signs say where the remote is.** Any one of them is enough to find it; none is a colour alone.

| # | Sign | A picture (card, poster, episode, plate) | A control of words (key, row, tab, option, field, programme piece) |
|---|---|---|---|
| 1 | **It is framed or filled with light** | A linen frame of 7 TV px, with a dark gap of 7 TV px (`bg-canvas`) between it and the picture | The control is filled with linen and its words turn to ink; a dark gap of 7 TV px and a ring of 4 TV px in the lamp's colour around it. A programme of the evening grid is such a control: it is filled too, and the part already gone stays a shade darker |
| 2 | **It is larger** | Scale 1.08, above its neighbours, at once: it doesn't grow | Same size (a row that grew would push the list) |
| 3 | **The lamp shines under it** | A halo of `color-glow`, 1.7 × its width, 2.2 × its height | — |
| 4 | **The wall says its name** | The title and its line of facts change at once; the picture follows when the focus has rested 300 ms (§2.14) | The same where the row names a thing (a channel, a setting) |

| State | TV (D-pad) | LG pointer | Touch | Desktop |
|---|---|---|---|---|
| **Focused** | The four signs above | Hover = focus: exactly the same look, still only one focused element | Not shown | On keyboard focus only (`:focus-visible`): a linen frame of 3 px with a 3 px dark gap, no fill, no scale |
| **Hover** | — | = focused | — | The key-edge light at 80 %; posters scale 1.04 |
| **Pressed** | On OK key-down: scale 0.96 for 100 ms, back on key-up | Same on click | Scale 0.97 | Scale 0.98 |
| **Selected** | The open section, category or season: one dot of the lamp's colour, 12 TV px, before the word (under it in the top line), + semibold. The chosen option: a tick + semibold | Same | Chip: a key's matter + semibold. Tab: its icon is lit (§2.10) + semibold. Option: a tick + semibold | As TV |
| **Disabled** | Text in `text-disabled`. **Stays focusable on TV** and shows why ("Add a username first") in a hint line. OK does nothing else. | Same | Not tappable; the reason is shown as text | Same as touch |
| **Loading** | The label stays and the width is fixed; a small spinner replaces the icon after 500 ms | Same | Same | Same |
| **Error** | Danger icon + message; fields get a danger border and a message under them | Same | Same | Same |

**Implementation notes:**
- Frame, gap and halo are **one `::before` and one `::after`** of the focused element, always there at opacity 0 and shown by opacity. They are not `outline`s: Chromium before version 94 (the webOS 6 and 22 browsers) draws outlines as square boxes around rounded corners, and the `inset` shorthand needs Chromium 87. The frame is a border and a static, unblurred inset shadow, as today (`focus-ring.css`). In TV mode it is driven by the class the focus engine sets, not by `:focus-visible` (Chromium 86). *(2026-12-24, OD-28: on the TV's lists and walls `UI-21` draws one frame and one halo in a layer of their own above the rows, which moves. 2026-12-25: measured and kept, so that is the rule there.)*
- **Room for the frame:** 14 TV px around a control, 14 + 4 % of the width around a picture. Rows, rails and grids keep that padding inside whatever clips them (**24 TV px**, was 16), so that a focused card is never cut.
- Selected and focused together: the dot or the tick stays, in ink.
- Moving the focus changes two elements and the wall's words, never the layout.

### 2.9 Motion

| Token | TV | Touch / desktop | Used for |
|---|---|---|---|
| `motion-fast` | 100 ms | 120 ms | The focus frame's opacity, the pressed state, chip changes. On TV a focused picture (poster, plate) has its frame, scale and halo at once, with no fade: a fade made a slow processor draw the whole grid again, twice per key (CHORE-GRID-16) |
| `motion-base` | 150 ms | 200 ms | Rows, grids and lists scrolling; the table rising; a sheet sliding in; the window's picture changing |
| `motion-slow` | not used (TV cap is 150 ms) | 300 ms | Bottom sheets and drill-in transitions |
| `ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | same | Things entering or moving |
| `ease-in` | `cubic-bezier(0.3, 0, 1, 1)` | same | Things leaving |

Rules:
- **Animate `transform` and `opacity` only.** Never width, height, top/left, shadows, filters or background position. The wall's light never moves and is never animated: its variants swap at once with the screen.
- **TV:** screens swap instantly (no page transitions). Rows, grids and lists scroll by translating one container. `will-change: transform` goes on scroll containers and the table only (at most about 5 per screen), never on each card.
- **Two moves carry the look, and only two:** the table rises when Home goes from "continue" to "tonight" (one translation of the table), and the window's picture changes with a fade (two stacked pictures at most, the old one is removed).
- **An edge answers:** when a key can't move the focus any further, the frame goes 6 TV px that way and comes back, in 150 ms in all, so one knows that the press arrived (not during a repeat).
- **Key repeat:** while a key is held, scrolling and focus moves take no time (every duration is 0), so the focus never lags behind the content. The normal timing returns 100 ms after the key is released. No new picture comes into the window during a repeat; the old one may leave (§2.14).
- **Nothing flashes** more than 3 times per second. Countdown cards count with text, not a spinning ring.
- **Reduced motion** (`prefers-reduced-motion: reduce`; a Settings switch is Later, `A11Y-04`): every duration becomes 0, except opacity fades of 100 ms or less. TV mode is already close to this.

### 2.10 Iconography
- **Source:** self-drawn icons in one SVG sprite, a **separate same-origin file** that each icon uses with `<use href="…/sprite-<hash>.svg#name">`; it is not inlined in the page, so it adds no page elements toward the TV's 1,500-element budget and is cached once. No third-party icon set, so no icon licence in About.
- **The set was redrawn for the look** (`UI-12`; 75 with `filter`, `UI-22`): 74 symbols, 29.5 KB, 6.3 KB gzip (v2: 50 symbols, 2.2 KB gzip), inside the 50 KB budget for the app's own images (PRD §5.1). Those 74 paint in Chromium 79 from the external sprite, at rest and lit, under the CSP. **No gradient in the sprite:** Chromium 79 doesn't paint them from an external file.
- **The idea: an object in a dark room, lit by one lamp at its top end corner.** Three things make it: a soft body, a light edge on the lamp's side that thins out into the shade, and one part that holds the light. At rest that part is dark; lit, it takes the lamp's two colours, which meet on one arc. A state is a lamp switched on, not a tint. The small working signs (chevrons, back, close, check, more) have no body and no light.
- **Rules for a new one:** a 24 px grid, the drawing inside 2 to 22; two or three shapes, never four; the body is `currentColor` at 30 %; the light edge 1.8 wide; 1 px of ground between two pieces; lines of 2, round ends. Looked at in 24 px before it is accepted.
- **How it is painted:** the `<svg>` carries four values that the sprite's shapes inherit, so the same drawing serves every place:

  | Property | At rest | Lit (`.on`) | In a focused control (TV) |
  |---|---|---|---|
  | `currentColor` | Edges, and the body at 30 % opacity: the colour of the words beside it | The same | Ink |
  | `--lit`, `--lit2` | The colour of the words | `accent`, `accent-2` | Ink, soft ink |
  | `--glow` (opacity of the lit part) | Not set: each drawing keeps its own, 0 to 0.5 | 1 | As at rest; 1 when it is lit |

- **At rest or lit.** An icon is lit when it says **on**: the open section in a tab bar, a favourite (`star-filled`), the playing channel, a kept download, a ticked box. It is never lit to decorate, and never the only sign: the word is semibold too, or the dot is there, or the accessible name says it. On the brightest part of the wall lit and unlit are hard to tell apart, so the sections' icons stand on the table only.
- **Sizes:** phone's tab bar 28 px, rows and keys 24 to 28 px, desktop 24 px; TV 34 to 52 TV px. Never under 16.
- **Icon plus label:** keys and tabs always have a text label on TV and in the phone's tab bar. Icon-only buttons are allowed only in the player and phone headers, on the row's end marks of a TV list, and always carry an accessible name.
- **Mirroring in right-to-left:** back arrows, chevrons and "next" arrows mirror. Play, pause, skip, the seek bar, clocks, search and star don't (§7.6).
- **Last channel** (OD-19) keeps an icon of its own on the phone and the tablet: **two straight arrows, one over the other, the upper one to the right and the lower one to the left** ("there and back again", `last-channel`). Where the look shows the last channel itself (its logo on its plate, on Home and in the player), the plate replaces the icon and the accessible name says "Last channel: ‹name›". On TV the player shows it as a plate with the left arrow, the key that does it. It doesn't mirror.
- **Required set:** the 50 names of v2 (home, live TV, film, series, settings, account, all accounts, clock, warning, alert, check, tick box on and off, close, question, star, star-filled, play, pause, skip back 10, skip forward 10, next episode, previous film, last channel, audio, subtitles, language, move up, move down, list, four chevrons, back, more, external app, copy, eye, eye-off, lock, wifi-off, server, refresh, trash, edit, info, diagnostics, full screen and its exit), and new: person, search, phone, QR code, download, downloaded, calendar, evening grid, sources, sort, filter (`UI-22`; lit while a filter is on), restart, subtitles search, cast to TV, history, watchlist, new arrivals, ratings, trailer, saga, sleep timer, moon, sun, football, lantern. An icon whose screen doesn't exist yet stays out of the shipped sprite.
- **The mark** is an arch over its dot: the window with the lamp in it, and the n of Salon. Two shapes, readable in one colour down to 16 px. It stands in the TV's top line, on Welcome, on the launch screen, in the app icon (§3.7) and nowhere else. UNVERIFIED: whether it resembles an existing trademark.

### 2.11 Imagery and placeholders
- **Posters** are 2:3, **backdrops and episode stills** 16:9.
- **A channel's logo lies on its plate** (`color-plate-*`, a middle tone), `object-fit: contain`, with a margin of a seventh of the plate's height, never cropped and never recoloured.
- **Every image slot has its placeholder underneath**, so a failed or missing image changes nothing around it: no layout shift and no broken-image icon (US-19 AC3, US-30 AC2).
  - **No logo:** the plate with the channel's initials (two letters, from the clean name) in ink.
  - **No poster, no still, no backdrop: the ornament**, the only place where the app decorates. It is made of three shapes, a standing arch, a lying bowl and a dot, in one of four colour ways (§2.2) × 16 arrangements ([all 64](design/ornament.webp)). Both come from a hash of the clean title (`ornamentOf` in `ornament.tsx`, FNV-1a; two bits for the way, four for the arrangement), so a title keeps its ornament everywhere; when a neighbour in the same row has the same one, the second takes the next arrangement, in the same colours. It is CSS only (one element with gradients, plus `::before` and `::after`), so it costs no request and at most one element more than an image.
  - **How it is drawn:** on a field of 120 × 180, three rows of 120 × 60 on the ground colour; the field covers its box and is centred in it, whatever the box. A half circle has three rings, of its radius, two thirds and one third. A row is one of four: **u** one arch, 120 wide, in the arch's colours; **d** one bowl, 120 wide, in the bowl's; **U** two arches side by side, 60 wide (arch's, bowl's colours), over a bowl (bowl's) and an arch (arch's), with the dot, radius 5, at 90, 20; **D** its mirror: two bowls (arch's, bowl's colours) over an arch (bowl's) and a bowl (arch's), the dot at 30, 8. The first and the third row are the same, the second is any of the four: 4 × 4 arrangements. **Their order,** which "next" follows: the outer rows in the order u, D, d, U, and for each of them the second row in the same order (uuu, uDu, udu, uUu, DuD, DDD, …, UUU, then uuu again).
  - **On a poster or a card the ornament carries the title** on a light plate at its foot (linen, opaque, the full width): ink, semibold, three lines at most, `dir="auto"`; on touch and desktop the year after it in soft ink. A card's thread stands just above the plate. In the arch window the ornament carries nothing: the wall already has the title.
  - While an image loads, the slot shows the flat `surface-1` colour, not the ornament: a wall of ornaments that turn into posters one by one flickers. The ornament comes when there is no URL, or when the request has failed.
- **Images appear without a fade on TV** (a fade costs a repaint per image), the window excepted (§2.14). On phone and desktop they fade in over 120 ms.
- **Every `<img>` has explicit width and height,** `decoding="async"`, and is requested by the image queue (6 at a time, visible plus one screen ahead, US-30 AC3).
- **Words on a picture** sit on the veil, a gradient at the picture's foot only as tall as the words need (170 px of 338 in the phone's window), or on a plate.
- **The app icon** is the mark on the wall's colours (§3.7), with no channel, studio or league imagery (PRD §7, L3).

### 2.12 The wall and its light (new)
- **The wall is every screen's ground,** the player's excepted (§3.7). It is painted once: a gradient from `wall-top` to `wall-low` on `body`, and `wall-light` on one fixed layer over it. Nothing scrolls it: content moves over it, and on touch the wall stays fixed behind the page.
- **One lamp.** The light is one ellipse with a warm heart, behind the window's inner edge, and it cools to the wall's colour before it reaches the screen's edge. There is never a second light source, and never a glow around a control that isn't focused.
- **Its place follows the kind of screen** (centre x, y, then its two radii). **TV:** Home at 1060, 340 (860 × 700, TV px), a film's and a series' page close to it, always behind the window's left side; 1390, 210 (900 × 460) behind the small window; at the top, 1330, 30 (840 × 500), on a screen without a window (Settings, the languages, the accounts received). `UI-13b` settles one place per table edge from these, with §3.6's widths. **Laptop,** in px of a page 1440 wide (the two pictures are such pages, saved at 1280): behind the window's inner edge, 12 px outside it, so 868, 224 (520 × 400) with Home's window and 218 above the table's edge with the others, 176 with a radius of 216 behind the small one (376); without a window 1124, 40 (480 × 330), between the accounts and the clock, and 96 above the line under 1366 px, where that gap is too small for a light. Its horizontal radius is 36.1 % of the page's width at most (33.4 % without a window). **On touch,** where a screen's route names its line (`touchLight`, `UI-13c` §3) and one that names none isn't redrawn yet and has no light:

  | Kind of screen | `touchLight` | Phone, 412 wide | Fold, 884 wide |
  |---|---|---|---|
  | Home; Welcome | `home` | 350, 190 (330 × 390) | 300, 208 (430 × 440) |
  | Live TV, Movies, Series, and every other screen whose words start under its title's line (Settings, the accounts, the forms) | `section` | 400, 0 (340 × 330) | 870, 0 (380 × 340) |
  | One level down: a film · a series | `films` · `series` | 350, 190 (330 × 390) | 300, 208 (430 × 440) |
  | The player, when nothing plays, in the colours of what was playing | `player` | 350, 190 (330 × 390) | 424, 150 (520 × 450) |

  - **A phone held sideways has one place for all of them:** 888, 0 (340 × 165) at 915 wide. No screen has a window there (§2.14), so words start at the top everywhere, and at the upright places they would lie on the lamp's heart.
  - **Another width:** x keeps its share of the width; on a narrower screen the horizontal radius shrinks with it, on a wider one nothing grows. One page (600 to 743 px, §3.5) takes the phone's column.
  - **In the player there is no light while something plays. When nothing plays** (a failure, the end of a film, playback stopped) **the wall is back and so is the light,** `low` or `faint` on touch (§2.2).
- **Words keep 4.5:1 on it, everywhere,** and icons 3:1 (§2.2). On the TV that is what §3.6's widths are for. In the corner of `section`, above y 140 on an upright phone or a Fold, words that lie on the wall itself stop 80 px before the screen's end, secondary ones 124; a channel's row does, because its star stands there. **The title's line keeps its title out of that corner itself:** it stops 132 px before the screen's end, two round keys' room, sideways too. One level down, a title too long for the room left goes on two lines of `type-title-1`, then an ellipsis (`UI-19`). (Read from the pixels in Chromium, 2026-12-23, with Live TV's colours, the brightest of the four. The lowest pairs: on the Fold the title 5.1, the first row's name 4.6, the icons on their dark plates 9.5; on the phone, as drawn, 4.5; held sideways 5.1. On Home the light hangs at 208 on the Fold, 32 px lower than first drawn: at 176 the end of "Good evening" was at 3.8, now at 5.0, `UI-14`.)
- **Its variants.** `data-light` on the root element picks one of the variants of `wall-light`, **by section:** Home, Live TV, Films, Series, so that one feels where one is; `off` on the player's screen until nothing plays; Settings, forms and accounts keep Home's. One attribute, set by the shell; no JavaScript in the components. (The first drawing lit the room by the hour of the day; Velours doesn't.) A second attribute, `data-lamp`, says how strongly the lamp burns (§2.2): `full` everywhere, less only when nothing plays or a page can't show (§4.11.2, §4.14).
- **The greeting** on the phone's and the Fold's Home follows the device's clock in every case: *Good morning* from 5:00, *Good afternoon* from 12:00, *Good evening* from 18:00 (French: *Bonjour* until 18:00, then *Bonsoir*). It never carries a name. The TV has none, except on Welcome and on a Home without history (§4.5): elsewhere its wall shows what the remote is on.

### 2.13 The table and its slot (new)
**What you look at hangs on the wall; what you do lies on the table.** The table is the surface at the foot of the screen, with its two round corners and its lit edge.

- **On TV the table holds what one chooses from** (a row of cards, a grid, a list, keys) and the wall above says what the remote is on. Its top edge is a layout value of the screen, `--table-top`: 270 for a poster grid; 376 for lists, the evening grid and Settings; 658 for a failure; 660 and 678 for one row of cards; 768 for one row of keys; 716 and 744 over live and film. It runs to the foot of the screen and 96 TV px past the safe area on both sides.
- **On touch the table is fixed at the foot of the screen** and holds two things: **the slot** (what one does most here) and the tabs. It covers the page's end; the page keeps that much padding at its foot.
- **The slot** is a place in the shell, not a component of a screen: a screen declares what goes in it (`useTableSlot`, `UI-13c`), the shell draws it, and an empty slot takes no height. §4.0 lists what every screen puts in it. Rules: one main action at most, **and it stands first, on every screen**; everything in it also exists on the page or is a shortcut to it; it never holds the only copy of a message.
- **Heights on touch**, bottom inset not counted: tabs alone 72 px; tabs with a slot 146 px on the phone (slot 60, tabs 64), 104 px on the Fold (tabs at the start, slot at the end, side by side). A page one level down (a film, a series) has no tabs: the slot alone, 84 px.
- **A sheet is the same matter** seen from another side: a bottom sheet on the phone rises over the table; a side sheet on TV and desktop comes from the inline-end edge, or from the inline-start edge for the channel list over the video. Behind it the veil; the page doesn't move.

### 2.14 The arch window (new)
- **One window per screen at most**, on the wall: the thing the screen is about. It stands on the table on TV and on the Fold and the phone it hangs, with round lower corners.
- **Sizes** (width × height): TV Home and film page 864 × 632 to 722, series page 812 × 614, a failure 618 × 612, a channel 420 × 330; desktop 560 × 410. **On touch the width is the page's less its margins,** on the Fold those of the page the window stands on, **and the height comes from this table:**

  | On touch | Phone, 412 wide (window 372) | Fold, a page of 402 |
  |---|---|---|
  | Home; Welcome | 338 | 424 |
  | A film | 450 | 600 |
  | A series | 300 | 600 |
  | A failure in the player | no window: a small plate or picture over the words (§4.14) | 457, and 360 wide: 21 in from each side of the second page; its top 40 under the top of the words' box, its foot on the table |

  - **On an upright phone the height follows the width** between 344 and 480 px, in the table's proportion (338 for 372). Wider than that it stays what it is at 480. On the Fold only the failure's height changes: it is the 16:9 box's less 40.
  - **A phone held sideways has no window,** on any screen: the words start at the top. On Home "Continue" then starts with what the window shows upright.
  - The arch's rise is half the width, so a window is always taller than half its width.
- **A rim of light**, 3 TV px on TV and 1.5 px elsewhere: the lamp's colours, brighter on the lamp's side. It is a gradient ground behind the picture, larger by the rim, not a border.
- **What it shows, in this order:**
  1. the backdrop, `object-fit: cover`, `object-position: 50% 35%`;
  2. no backdrop: on TV and desktop **the poster, whole. The window keeps its size;** the poster stands in it, 2:3, centred, on the table, upper corners `radius-poster`, on `surface-1` with the section's light at its foot. Heights: 640 in a window of 722, 580 in 632, 545 in 612 or 614. (Stretched to the window it would be soft; cut to an arch it loses the first letters of its title.) On touch, the poster cropped to the window, `object-position: 50% 25%`;
  3. a channel: its logo on its plate, the plate filling the arch;
  4. nothing: the ornament (§2.11), without a label.
- **It never crops words in:** a poster whose lower third shows in the window on touch would show half a title, hence the 25 %.
- **On touch the title is inside the window's foot,** over the veil, with the thread and the hour it ends. On TV and desktop the title is beside it.
- **Changing it with the focus (TV):** the words change in the same frame as the focus; the picture is asked for when the focus has rested **300 ms**, decoded, then faded in over the old one in 150 ms. At most two pictures exist at once. **1 s after the words have stopped naming the picture's title,** the old one leaves for the ornament if the new one hasn't come, during a long hold too: the window never keeps a film the words don't name. One request at a time, cancelled when the focus moves on (03 §3.4, the image queue).
- **Memory:** `w780` at most on TV (§3.4), also at 4K.

### 2.15 The thread and the hour it ends (new)
- **The thread** replaces the progress bar everywhere: a line (`radius-pill`) from `accent-2` to `accent`, on `thread-track`, that ends in **a dot of the lamp's colour** at the place reached. Thickness and dot: 6 and 16 TV px on a TV card, 10 and 30 in the player and on a film page; 4 and 12 px on touch, 3 and 9 on a small card.
- On a picture it sits inside the foot, over 70 TV px of veil. It never touches the picture's edge.
- It runs left to right in every language, as time does (§7.7).
- Only something begun has a thread. A film watched to the end has the check; an untouched one has nothing.
- **"Ends at 22:06"** (`fin à 22:06`, the same words for a film and a live programme, on every device) stands wherever the length is known and one is about to choose or is watching: the wall's line, the film page beside the thread, the player, a live programme. The hour is the device's clock plus what is left (from the start for a film not begun), recomputed at each minute; while the video is paused it moves on with the clock. **Unknown length: no hour,** and nothing in its place. Lists and grids carry no length from the provider, so a poster grid never shows it.
- "‹32› min left" stays only where there is no clock to read against: a card's accessible name, and beside the thread on the film page.

### 2.16 Pieces: cards, rows, chips, keys, sheets, dialogs (new)
The sizes are in §3.3. All of them come from `packages/ui/src/components`; a screen adds layout only.

- **Card (16:9):** something begun, an episode; on the Home of a TV and of a laptop also the channel watched last (J1), its plate as the picture, with the thread of the programme on now when it is known (on touch that channel stands in the slot, §4.5). On TV: picture and thread, nothing else (the wall says its name). On touch, under the picture: the name, two lines at most, **with a visible ⋯ at the end of its first line,** a small mark in `text-secondary` that opens the card's sheet (a target of 48 × 48 px of its own, beside the card's link, never inside it); then **one line for the thread and "ends at 21:32"**, or "S1 E3". It is the order of the window's own words.
- **Poster (2:3):** a film or a series. On TV no words under it: the wall names the focused one. On touch and desktop, where nothing is focused, its title under it (`type-secondary`), **followed by its year** in `text-secondary`, as in today's app: on touch the two together in two lines at most, and a title that fills both leaves its year out (the film's page and the accessible name have it); on the laptop one line, with the year kept at its end. A missing poster has both on its plate, the year in soft ink, so nothing stands under it. **Kept on the art:** the language chips (§4.18), the watched check, the playability badge, the thread, the account line of two same-named films (§4.5).
- **Plate:** a channel, wherever a channel is a picture.
- **Row:** 84 TV px, no line between two rows, 8 TV px apart. Order on TV: plate, number, name, what is on, marks (star, playing), the hour it ends, and on the focused row a chevron that says "Right gives more". **A channel's row on touch,** in Live TV and in the player's List: the plate; then what is on, the thread, and under it one line with the number, the channel's name and, at its end, "ends at 22:00"; without a programme, the number and the channel's name alone, at the middle of the plate's height. **At the row's end the star, a control of its own:** one tap adds or removes the favourite, on a target of 48 × 70 px beside the row's, never inside it, so a tap anywhere else plays.
- **Key** (a button): a pill. On TV every key looks the same and the focus makes the main one obvious, because it is where one arrives. On touch the **main** key is painted with the three accent stops and ink words, one per screen; it may carry the hour it ends at its end, and the thread along its foot. The others are keys of the table, or an icon over its word when three stand in a line. On TV a key may carry its value after its word in soft colour ("Audio French").
- **Chip:** a pill 44 px high on touch, on a target of 48: a category, a season, a filter. They scroll sideways in one line; the chosen one is a key and semibold, the others are words. On TV they are words in a column or a line, and the open one has the dot.
- **Field:** a piece of `surface-1` with a 1 px `line-strong` border, `radius-md`, 72 TV px / 52 px high. The label stands above it. On TV it fills with linen when focused, and the border turns to the lamp's colour while editing.
- **Sheet:** §2.13. TV: 760 TV px wide, options 92 high (112 with a second line), group headings in `text-on-table`; the option in use has a tick. Phone: a bottom sheet, full width, at most 85 % of the height; **every one has a close key** (✕, 48 px) at the end of its title. A drag down, Back and a tap outside close it too; no handle is drawn. Fold and tablet: 480 px wide, from the inline-end edge; a phone held sideways: the same, 360 px. Desktop: 420 px, from the inline-end edge, or a popover beside its key when it has six lines or fewer.
- **Dialog:** a sheet's matter in the middle of the screen, `radius-lg`, 880 TV px / 420 px wide at most, on the veil: one title, one sentence, two keys at most. On the phone it stands at the foot like a bottom sheet, **without a close key:** its two keys are the answers ("Still watching?": Continue, Stop), Back gives the safe one, and a tap outside does nothing. The keys stand one under the other, the safe one last, under the thumb. Held sideways it stands at the foot too, 420 px wide, **its keys side by side,** the safe one at the end. **Its keys never leave the screen:** words too long for it scroll above them, the title with them.
- **Toast:** a pill of the table's matter, 24 TV px under the top line (12 px under the status bar on touch), one line; never over the table.

### 2.17 The evening grid (new)
What the household's channels show now and next, on one time line. TV and Fold: on Home (§4.5). The upright phone has no grid: it has the "On now" row. **A channel's evening, in its sheet on every device, isn't a grid:** it is a list headed "Tonight" from 18:00 and "Today" before, one line per programme, its start, its end and its title ("20:45 – 22:00  The Match, live"), from the one on now to the last one known, eight lines at most (six on the TV, where nothing scrolls to a line without focus). A title takes two lines at most; the one on now is semibold, with its thread under it on the TV, on a piece tinted up to the hour on touch. **The lines take no focus and no tap.** It is the one place that says both hours (US-23 AC2).

- **Rows:** the favourite channels in their order, then the channels of the category left last time in Live TV, 20 rows at most in all; **5** stand on the TV and on the Fold at once (more scroll by row on TV). The category is used only when its list is already on the device: Home asks for none (US-16 AC1). Neither favourites nor such a list: no grid (§4.5).
- **Time line:** it starts at the last half hour (21:00 at 21:14) and spans 1 h 45 min on TV, 1 h 30 min on the Fold. The half hours are written above it. The hour it is stands at its place in the lamp's colour, with a line down the rows and a soft light behind them (one gradient element).
- **The programme on now is a piece** (key matter), as long as what is left of it, tinted from its start up to the hour it is. It runs off the screen's end when it ends later than the line. **The next one is words only:** "21:30  ‹title›". So a row has at most three elements besides its plate, about 75 for five rows.
- **Titles** are cut to nothing rather than to three letters: under the width of about 20 minutes a piece keeps its place without words, and its full text is on the wall and in the accessible name. Places and widths are computed from the times, never measured, and set through the CSSOM (a Preact `style` object, as the virtual lists do), never as a `style` attribute in HTML (CSP).
- **When nothing is known after the next programme** (many providers give two), the row stays empty from there to the end of the line: no piece, no words, and Right stops with the edge's nudge (§2.9). When nothing is known after the one on now, the same. Once the last known programme has ended and a new request brought nothing, the row is a channel without programmes (below).
- **Focus (TV):** a programme takes it as every control of words does, filled with linen (§2.8); a channel's plate takes the frame of the pictures. Up and Down go from channel to channel; Right from a programme goes to the next one of the same row, Left back; the wall shows the programme focused, its end, and the channel's logo in the small window. **OK on the programme on now plays the channel. OK on the next one opens the channel's sheet** (§4.6), whose evening has that programme, with **Watch the channel now** first (a reminder can't be set: Salon can't alert anyone while it is closed). Right is taken by the time here, so **Left from the programme on now lights the channel's plate, and OK there opens its sheet.**
- **Touch:** a tap on a row plays the channel; a long press or its … opens the channel's sheet.
- **A channel without programmes** keeps its row: its plate and its name in `text-on-table`, no piece, and OK plays it. No "no information" words (US-23 AC3; the TV's drawings write some, the PRD wins). **When none of the channels has any,** the grid gives way to one row of plates headed "Favourite channels".
- **Gaps and overlaps:** a programme that started before the line begins at its start; a hole between two programmes stays a hole; when two overlap, the later start wins from its own start.
- **Data:** the now and next Salon already reads (`now-next`: 2 requests at a time, 5 min of cache, a pause after 3 failures; US-23 AC4). It asks when the grid is on screen, not before Home is usable. While it waits, the rows show plates and names at their final height; pieces appear in place, without moving anything.
- **Time passes:** one shared minute tick moves the line and the tint, renews a row whose programme ended, and shifts the time line every half hour while the focus isn't in the grid.

---

## 3. Layout and breakpoints

### 3.1 Layout families

```mermaid
flowchart TD
  A["App starts"] --> B{"UI mode forced?<br/>(?ui= or Settings)"}
  B -->|"yes"| M["Use the forced mode"]
  B -->|"no"| C{"Browser says it is a TV?<br/>(webOS, Android TV, Google TV)"}
  C -->|"yes"| TV["TV family: 1080p canvas, focus system on"]
  C -->|"no"| D{"Main pointer is coarse (finger)?"}
  D -->|"yes"| T["Touch family: phone or tablet by width"]
  D -->|"no"| DT["Desktop family: mouse + keyboard-as-D-pad"]
```

| Family | Variant | Viewport (CSS px) | Margins | Navigation | Poster columns (browse grid) | Home |
|---|---|---|---|---|---|---|
| **TV** | 720p / 1080p / 4K | 1280×720 · 1920×1080 · 3840×2160 (all one design, rem-scaled) | Safe area 96 / 54 TV px | One top line: the mark, the sections, the accounts, the clock | **6** (206 TV px wide), next to the 300 TV px category list | One card row of 4 and a part; then the evening grid |
| **Desktop** | — | ≥ 1024 wide, precise pointer | 48 | The same top line at desktop sizes | auto-fill, 160–220 px each (5 at 1366 and at 1440, there 196 wide; 7 at 1920) | The window at the inline-end, the rows on the table, the page scrolls |
| **Tablet, Fold open** | portrait and landscape | 600–1023 wide, touch | 20 | The table at the foot: tabs at the start, the slot at the end | 4–6 (auto-fill, min 124 px) | Two pages: the window and four cards; then the evening grid |
| **Phone portrait** | — | < 600 wide (360–430) | 20, or 16 under 400 wide, + safe-area insets | The table at the foot: the slot, then five tabs (four before `US-37`). Each tab has its word's width and an equal part of what is left, 48 px at least, so every word keeps its size and its one line from 344 on, bold when open, with text a fifth larger too; the same on the Fold opened, where the five have half the width | **3** (118 px at 412) | The window, "Continue", "On now" |
| **Phone landscape** | — | touch and height < 500 | 20 + left/right safe-area insets | The table on its side: a 72 px slab at the inline-start with icons and accessible names, the slot's key whole at its foot: five tabs and the key fill 344 px, on a lower screen the tabs scroll; one level down, without tabs, it is 96 wide and the key has its words and its hour under its icon | 5–6 | No window (§2.14): the rows, "Continue" first |

The family is still decided by the UI mode and the size, not by the device: the Android app for the phone and tablet uses the touch family, the one for Android TV the TV family (§3.7).

### 3.2 The TV canvas
- **Design canvas: 1920×1080 TV px.** The root font size follows the viewport width (§2.1), so the same layout fills a 1280×720 or a 3840×2160 viewport.
- **Safe area: 5 % per edge,** that is 96 TV px left and right and 54 TV px top and bottom (PRD §5.3). Text and anything focusable stay inside; the top line's band starts at 48, its words sit below 54. The wall, the table, the window, video and a grid's cut last row may bleed to the edges.
- **4K:** the interface is the 1080p one scaled up. Images keep the 1080p sizes (PRD §5.1), so posters look slightly soft on a 4K panel. That is accepted in exchange for memory.
- **Short viewports:** a TV browser may keep its own toolbar on screen. Layouts must tolerate a viewport shorter than 16:9. The table takes the height that is left under `--table-top`; nothing is positioned from a fixed 1080 px. TV mode asks for full screen (Fullscreen API) at the first OK press where the browser allows it. UNVERIFIED (G0-1): the viewport size the LG browser reports on 1080p and 4K panels, and whether it allows full screen.
- **Cursor-mode browsers:** some Android TV browsers turn the D-pad into a mouse cursor. Salon's Android app has none: its page gets the keys directly (US-18 AC5). If a browser is used instead and it does that, the app behaves as in LG pointer mode (§5.6), and a page longer than the screen moves at the screen's upper and lower edges. Others turn the D-pad into a finger: a drag moves the page.

**The grammar of every TV screen: the wall (top) says what the remote is on; the table (bottom) holds what one chooses from; a side sheet holds one more choice and closes with Back.**

**TV vertical rhythm (TV px):**

| Band | y from → to | Content |
|---|---|---|
| Top line | 48 → 112 | The mark · Home · Live TV · Movies · Series · Settings (v0.2: Search first) · accounts · clock at the end. Tabs 64 high, words 28; Search is its magnifier alone (`UI-10`). The open section has its dot under it, the focused one is filled |
| Wall | 112 → `--table-top` | The title (`type-wall-1` or `-2`) and one line of facts, from x 96; the window at the end, over the full height from 48 |
| Table | `--table-top` → 1080 | What one chooses from, from 22 TV px under the edge |

| Screen | `--table-top` | Window (left, top, width × height) |
|---|---|---|
| Home, first row | 678 | 960, 48, 864 × 632 |
| Home, evening grid and the rows after it; Live TV; Settings | 376 | 1404, 48, 420 × 330 (a channel's logo; none in Settings) |
| Movies, Series (the grid); Search | 270 | none |
| Film page; the end of a film (§4.11.2) | 768 | 960, 48, 864 × 722 |
| Film page, on a row under the keys (the actors, the same category) | 376 | The actors: 1230, 48, 594 × 330. The same category: none |
| An actor (§4.9.1): two rows · one kind alone | 470 · 606 | 1330, 48, 340 × 424 · 1230, 48, 440 × 560 |
| Series page | 660 | 1012, 48, 812 × 614 |
| Welcome, Receive from my phone | 768 | 960, 48, 864 × 722 (receive: 660 wide, the QR code in it) |
| Playback failure; a page that can't show, with the lamp low (§4.14) | 658 | 1206, 48, 618 × 612 |
| Player, live · film | 716 · 744 | the video fills the screen |
| A screen that hasn't been redrawn yet (from `UI-13b` to `UI-19`), and forms, S20, Diagnostics, About | 134 | none; the title is in the table |

- **The top line's order:** the mark, the sections, the accounts control, the clock at the far end. **The accounts control is an icon alone while All accounts are shown; when one account of several is chosen, its name stays beside the icon, at rest too,** because one forgets that the view is narrowed. While the remote is on it, it always says its words ("All accounts", or the account's name), but not when another part of the line has the focus (§4.4).
- **A screen one level down has no sections** in its top line, only the clock: Back leads out (P4).
- **`--table-top: 134` is the plain stage.** It leaves the 892 TV px of height under the top line that today's screens need (they have 828), so a screen works in the new shell before it is redrawn. *(2026-12-25, `UI-13b`)* Home stands on it too until the TV's part of `UI-14`, and so do a film's and a series' page until `UI-16`: a TV screen says its own edge when it is redrawn.
- **The top line stays.** v2 slid the two header lines away when a grid scrolled; one line of 64 TV px costs no row, so that motion is dropped. Up from the first row still reaches it.

**TV Movies and Series columns (TV px):**

```text
x: 0    96            396  430                                                            1816 1824  1920
   |safe| categories  |gap|  grid: 6 × 206, gaps 30 → 1,386                                 |safe|
   |    | 300 wide    |   |  poster 206×309, no words under it, row gap 32 → rows of 341      |    |
   |    | 78 per row  |   |  first row 300 → 609, second 641 → 950, the third cut by the edge |    |
```

The grid's box keeps **24 TV px of room** on each side for the focused poster's frame and scale (§2.8; it was 16, `UI-04`); the tiles keep their place. UNVERIFIED on the TVs.

**TV Live TV columns (TV px):** categories 96 → 396 · gap 34 · channels 430 → 1824 (rows 84, 8 apart): plate 108 × 66, number 36, name 276, what is on, star, "ends 22:00", chevron. The information column of v2 is gone: the wall says it.

### 3.3 Card and row sizes

| Element | TV (TV px) | Phone portrait (412 wide) | Fold open, tablet | Desktop |
|---|---|---|---|---|
| Card, 16:9 (Continue, episodes) | 400×225, 44 apart, no words under it | 172×98; the name (two lines) with its ⋯, then one line | 194×112, the same | 256×144, the same |
| Poster in a grid | 206×309, 30 apart, no words | 118×177, 9 apart, title and year under it, two lines together | 124×186 (4 to 6 columns), the same | 160–220 wide, title and year under it, one line |
| Poster in a row (favourite films and series on Home) | 206×309 | 120×180 | 124×186 | 160×240 |
| Channel plate | 140×96 (evening grid), 108×66 (rows) | 80×64 (rows), 64×48 (On now) | 88×66 (evening grid), 80×64 (rows) | 72×54 |
| Section tile (Home without history) | 400×225, icon 56 over its word | Live TV on the full width, then two by two, 88 high, 12 apart | The same on the second page, beside the window, 112 high | The five in one line, 144 high |
| Channel row (Live list) | 84, 8 apart | 98 from one row to the next, the plate's 64 and 34 of air; the star's target 48×70 at the end | the same | 56 |
| Category (side list on TV and desktop) | 78 | a chip 44 high in the slot, target 48; 56 in the sheet | the same | 44 |
| Evening grid | rows 96, 20 apart, hours 78 high | — | rows 66, 11 apart, hours 58 high | the Fold's |
| Review row (S20) | 72: tick box 40, name (up to 2 lines), chips, "Changed by you" | 56 | 56 | 44 |
| Settings row | 96, the value at its end | 64 | 64 | 56 |
| Option in a side or bottom sheet | 92 (112 with a second line) | 60; 48 held sideways | 60 | 48 |
| Language chip | 34, `type-label`, padding 12 | 20 | 20 | 20 |
| Episode | a card, "E4" on it | card 172×98 with title, length, two lines of plot beside it (row 112) | the same | the same |
| Keys | 88 (104 on a film page and at the end of a film) | 62 main, 60 others, 48 inside pages | 62 | 44 |
| Focusable minimum | 64×64 (also the Magic Remote target size) | 48×48, 8 apart | 48×48, 8 apart | 32×32 |

### 3.4 Image requests per breakpoint
TMDB URLs of the form `image.tmdb.org/t/p/<size>/…` are rewritten to the size below (US-30). Other image URLs are used as they are.

| Use | TV (any pixel ratio) | Phone / tablet, ratio ≥ 2 | Desktop, ratio 1 | Desktop, ratio ≥ 2 |
|---|---|---|---|---|
| Grid and rail posters | `w185` | `w342` | `w185` | `w342` |
| Poster in the window, or on a detail page (§2.14) | `w342` | `w342` | `w342` | `w342` |
| Backdrop in the window | `w780` | `w780` | `w780`, or `w1280` when the window is ≥ 1440 wide | `w1280` |
| 16:9 card on Home (new) | `w780`, **the same file as the window's**, so the window has it already when the focus arrives; five at most on screen | `w780` | `w300` | `w780` |
| 16:9 card without a backdrop | The poster at its own size above, cropped at `50% 25%` | same | same | same |
| Episode still (16:9) | `w300` | `w300` | `w300` | `w300` |
| Channel logo | as provided, shown at most 260 px wide | as provided | as provided | as provided |
| Missing or failed | the ornament or the plate (§2.11), no request | same | same | same |

**Where a backdrop comes from:** the detail Salon reads when a film's or a series' page opens or it starts to play. Home asks for nothing more: the picture's address is saved with the library record (`ItemSnapshot.backdrop`, a small contract item, 07 §6.1). A record saved before that, or a film without a backdrop, shows its poster.

### 3.5 Phone and tablet specifics
- `viewport-fit=cover` with `env(safe-area-inset-*)` padding keeps content clear of the status bar, the camera hole and the home indicator (US-17 AC2). The wall and the table run under them, edge to edge.
- **Phone portrait:** the table at the foot; the page scrolls vertically behind it; rows scroll sideways with scroll snapping to card edges.
- **Phone landscape** (height < 500): the table on its side (§3.1), plus the safe-area inset on the camera's side. The player always fills the viewport in landscape.
- **Fold open, tablet:** two pages of equal width with a quiet gutter of 40 px on the fold (20 px margins, 402 px pages at 884 px wide). **Nothing that must be read or tapped crosses the gutter,** the evening grid excepted, which is made of pieces that cross it as time does. One page wide (600 to 743 px): the phone's order in one column, at the tablet's sizes.
- **Unfolding and folding** keep the screen, the scroll position and the player (`UI-06b`); the layout changes at once, without a transition.

### 3.6 The stage: how a screen is put together (new)
Every screen of `UI-13b` and later has the same parts, given by the shell (`packages/ui/src/shell`). A screen fills them; it doesn't build them.

| Part | TV and desktop | Fold, tablet | Phone |
|---|---|---|---|
| **Top** | The top line, or the clock alone one level down | **The title's line:** the greeting or the section's title at the start; at its end the accounts button, then ⋯ where the screen has one (§4.4). One level down **‹ Back** and the title | The same |
| **Wall** | Title, one line of facts, the window | The window and its words on the first page | The window with its words inside, then the rows |
| **Table** | What one chooses from | Tabs at the start, the slot at the end | The slot, then the tabs |
| **Slot** | — (the keys are the table's content) | One main key, one more at most | The same |
| **Sheet** | From the inline-end edge; the channel list from the inline-start | From the inline-end edge, 480 px | From the foot |
| **Notices** | A toast under the top line; the expiry line (§4.5) between the top line and the title, at y 128, on Home's first row only | A toast under the status bar; the expiry line under the title | The same |

**What each screen puts on the wall, on the table and in the slot:**

| Screen | Wall (TV) | Table (TV) | Slot (phone, Fold) |
|---|---|---|---|
| S01 Welcome | *Good evening*, two lines; the mark in the window, its lamp out when the home server doesn't answer | Receive from my phone · Type it here · About | Add an account |
| S02 Add an account | — (plain stage: the title in the table) | The form in one column of 880; its key at the foot | Check account |
| S03 Check card | The account's name, "Active", its end | Save account · its name | Save account |
| S04 Receive | The code; the QR code in the window | What is happening, then the accounts received; Keep them | In the Android app (`AND-03e`): nothing with the code, then **Keep ‹n› accounts** |
| S05 Send to TV | — | — (never on a TV) | Send ‹n› accounts |
| S06 Chooser | a side sheet, with the open category's choices under the accounts (§4.4) | — | a bottom sheet |
| S07 Accounts | The focused account: name, state, end | Rows, one per account | Add an account |
| S08 Status, S18 Diagnostics, S19 About | plain stage | Rows of facts, one key | — |
| S09 Home | What the remote is on | Continue, then Tonight, then the favourites | Resume · last channel |
| S10 Live TV | The focused channel: what is on, its end, what follows; its plate in the window | Categories, channels | Category chips |
| S11 Movies, Series | The focused title, its year, length and rating where the list has them, its language chips | Categories, the poster grid | Category chips |
| S12 Film page | Title, facts, chips, the plot's line; the backdrop | The thread; Resume · Favourite · From the start · More | Resume or Play · Favourite |
| S13 Series page | Title, its chips and facts, the episode the remote is on and its end, the plot's line; Favourite, More | Episodes, then the seasons | Resume or Play S2 E5 · Favourite |
| S14 Search (v0.2) | The words said or typed; on the laptop the field, at the end of the title's line, over a table that starts at 270. The TV: the field, and beside it what the remote is on | The TV: one row a kind, its name at the start (§4.10); Speak and With my phone are Later. The laptop: the filter, then the results | The filter: All · Channels · Films · Series. **Not the field:** the phone's keyboard covers the foot of the screen, so the field stands at the top (`US-37`) |
| S15, S16 Player | The video | The controls | The controls |
| S15, S16, nothing plays | What happened, and what Salon does about it; the plate or the poster under a veil (§4.14) | The sources tried; the player's keys, all of them | The same keys |
| S15, the end of a film (§4.11.2) | "This film has ended", the next film and its facts; its picture in the window | What became of the stream; Play next film · Play again · Back | The same keys |
| S17 Settings | The focused setting, and what it does in one line | Sections, rows | — |
| S20 Languages | plain stage | The two panes of §4.17 | Save and continue |

**How far a word goes on the TV's wall.** The light begins before the window does, so the words stop where the worst light that can stand under them still gives 4.5:1 (§2.2), in TV px from x 96:

| `--table-top` | Title and sentence (`text-primary`) | Facts (`text-secondary`) |
|---|---|---|
| 270 (one line: title, facts, chips) | 1,078 together | in it |
| 376 | 1,024 | 952 |
| 658 (the lamp is low or faint) | 1,024 | 928 |
| 660 | 834 | 696 |
| 678, 768 | 664 | 592 |

The plot keeps §4.8's 720: it stands lower than the lamp's heart. The words keep these widths whatever the window shows.

*(`UI-15`)* **On the one line of Movies and Series** no key stands (J3), so the words have the whole 1,078: the title, its facts, then its chips. When the films aren't those of the account in use, the facts end with it ("2021, rated 7.4 · From: Backup", §4.7). The title gives way: its smaller size (§2.4), then two lines of `type-title-1` (`UI-21c`: a long category or film is whole there, since nothing else on the screen says it all), then its ellipsis. The chips stay whole; the facts have 608 at most, so an account's very long name ends with an ellipsis.

**The laptop's stage** (`UI-13b`), in px. A route names the kind of screen with the TV's number; the laptop has its own edge for it. The top line is 80 high, and the page scrolls under it.

| `--table-top` on TV | The table's edge | The window | Words start at y | Title and sentence, at 1280 · 1366 · 1920 | Facts, at 1280 · 1366 · 1920 |
|---|---|---|---|---|---|
| 134 (the plain stage) | 80 | none | — | — | — |
| 270 (a poster grid) | 168; 224 under 1280, the keys on a second line | none | 92 | one line: title, facts, chips, then the keys at its end | in it |
| 376 | 272 | 280 × 202 | 112 | 797 · 873 · 1,419 | 762 · 836 · 1,380 |
| 658 | 442 | 400 × 410 | 128 | 677 · 753 · 1,299 | 642 · 716 · 1,260 |
| 660 | 480 | 528 × 410 | 104 | 549 · 625 · 1,171 | 514 · 588 · 1,132 |
| 678 | 442 | 560 × 410 | 128 | 517 · 593 · 1,139 | 482 · 556 · 1,100 |
| 768 | 528 | 560 × 410 (a code: 428 wide) | 104 | 517 · 593 · 1,139 | 482 · 556 · 1,100 |

Under 1366 px the windows of 658 and 678 are 370 high and their words start at 112; under 1280 the windows get narrower with the page. The words stop 31 % of the lamp's radius before its centre in the first colour, 38.5 % in the second: 4.5:1 there, read from the pixels in Chromium at 1024, 1280, 1366, 1440 and 1920. The plot is 600 wide at most and has two lines under 1280 px. The keys may go as far as the window, on a second line if they must: they have a ground of their own.

**A wall too full for its title** (the exception to §2.4 on the laptop). What stands under the title stays 8 px clear of the table, so that a key's ring is whole. Where two lines of one size would push it lower, the title takes the next size, as if it needed a third line. It is so on a film's page that has been begun, whose thread stands between the plot and the keys: there `type-wall-1` holds on one line only, and a longer title goes to `type-wall-2` (at 1366, "Le Phare de Brumeval" is 44 px on one line; before the film is begun, 64 on two). Home, Welcome, a failure and a film not begun have the room for two lines of `type-wall-1` at every width from 1024; an Arabic title, whose lines are higher, steps down sooner. If even two lines of `type-display` don't fit, the title keeps to one, with its ellipsis.

### 3.7 The Android app's surfaces (new)
Salon ships as **one Android app for the phone, the tablet and Android TV**, made of these same web screens with Android's own player under them (OD-22 item 4). [ADR-0021](adr/0021-android-app.md) holds the technique. The `DIST-07` launcher that this document used to name was never built (amended 2026-12-25, `AND-01`). This section says what the design asks of each surface. The screens themselves are those of §4; they keep working in a browser, for the iPhone, the laptop and the LG.

**The TV is measured first** ([`AND-00`](briefs/AND-00.md), on the CHiQ): the frame that shows the focus must come within 100 ms, half of the time, and 150 ms, nine times out of ten (P50, P90). If the look is too heavy for that TV, **the look gets lighter first**, in this order: the lamp's light becomes one still picture or a plain gradient, the halo under the focused picture goes, the scale of 1.08 goes, the window's fade goes. Each is one token or one class (§2.1), so nothing else changes. Only if that isn't enough would the TV's screens be drawn by the system instead, with the same places, words and paths. Until the measure is known, the TV's stage (§3.6) isn't frozen.

*(2026-12-24, OD-28)* **Measured** ([results](qa/and-00-results.md)): today's page is too slow, without its effects too. So before a lighter look the TV's lists and walls are drawn another way (`UI-21`), with this whole look, the lamp's light and the window included; the order above serves if that is still too slow. *(2026-12-25)* **The lists and the wall pass on the owner's TV with the whole look, and leaving it out changes no result** (1 ms at P50 and 4 to 11 at P90, over a video; [ADR-0021](adr/0021-android-app.md) §1.5): nothing gets lighter there.

| Surface | What the design asks |
|---|---|
| **App icon** | Adaptive: the wall's colours with the lamp's light as background layer, the mark as foreground, inside the 66 dp safe circle of 108. A **monochrome** layer with the mark alone, for themed icons. The same drawing gives the iPhone's 180×180 icon and the web manifest's |
| **Banner of the TV home** (320×180 dp) | The mark and the word "Salon", from the font, on the wall with its light. No picture, no other word. It must read at 160×90 on the launcher's row |
| **Launch screen** | The wall's flat colour (`bg-canvas`) and the mark in the middle, nothing else. The first web paint has the same colour, then Home appears in one step: **no white, no black flash, no logo that moves.** On TV the same. `theme-color` and the window's background carry the same value |
| **Edge to edge** (phone, tablet) | The wall runs under the status bar and the table under the navigation bar; both bars transparent, light icons. Words and controls stay inside the insets, the camera hole's included; in landscape the player's picture goes under the hole, its controls don't |
| **The fold** | §3.5: the gutter. Half open like a book, nothing changes |
| **Android's Back gesture** | It is the app's Back (§5.2), sheet by sheet, then screen by screen, and at Home it leaves the app without a question, on the phone as on the TV (J5, §5.2 row 10). A swipe from the edge never zaps nor seeks (§5.8). Where Android draws a preview of the previous screen, it must be the right one |
| **Picture-in-picture** (phone, tablet) | Offered by leaving the player with Home while something plays, and by a key in ⋯. The small window shows the video alone, no control of ours; Android's own play and pause, and nothing else in the first version. Coming back restores the player as it was. Never on TV. One stream at a time holds: picture-in-picture is that stream |
| **Media notification and lock screen** | Title, the channel or the series, the poster or the logo on its plate. **First version: play, pause, stop, and −10 / +10 for a film or an episode; nothing else** (ADR-0021 §5). Its text follows the interface's language; it never names the account. A later idea, not in the first version: previous and next channel from the lock screen |
| **"Watch next" row of the Android TV home** | If it is ever built: only what "Continue" shows, at most the first five, with one press to resume, and **off until the household turns it on**, because that row is outside the app, for anyone in the room to see. ADR-0021 doesn't build it now |
| **Offline films** (phone) | One more place, "On this phone", in Movies and Series, and the `downloaded` mark on a card. Their design belongs to their own item (07 §6.2) |
| **Remote** | The keys of §6. The app must hand over Back, the arrows, OK and the media keys unchanged; a key it doesn't know does nothing |

UNVERIFIED: every line of this table, on every device, until there is an app to try it on.

**What the look must respect from now on, so that the app can put its own player under the page** (ADR-0021 §9, which adds three rules for the code; they cost nothing on the web):
1. **On the player's screen nothing is painted behind the controls.** The wall, the shell and the page are transparent there (one root attribute, `UI-18`), because the picture may lie under the page instead of inside it.
2. **The picture is a plain, still rectangle:** no round corners, no arch, no zoom, no fade, no scrolling. To fade it, a dark layer goes over it. On an upright phone it stays fixed at the top. No video ever plays in the arch window.
3. **Nothing reads the picture:** no blur, no blend mode, no colour taken from it. What lies over it is the table's matter (opaque: the table, a sheet, the next episode's card), a dark veil, or a round key on its own dark plate (§4.11.4).
4. **Sizes change while the app runs** (folding, turning, split screen): heights come from `--viewport-block-size`, margins from `--safe-area-*`, and nothing is measured once. No raw `100vh`.
5. **Every screen has a state without the home server,** and what only an app can do (downloads, picture-in-picture) shows because the device says it can, never because it is Android.

**Full screen in the app** *(2027-01-01, `AND-05a`)*. On a tablet the key of §4.11.4 gives the picture the page's whole window; Back puts a film's controls away, then leaves full screen, then the film. **A phone has no such key in the app:** its picture grows by turning the phone, and a page can't turn it there.

---

## 4. Screens and wireframes

### 4.0 Wireframe legend and screen inventory
Wireframes show layout, order and focus, not final visuals. TV frames represent the 1920×1080 canvas, already inside the safe area. Phone frames represent a 390 px wide iPhone in portrait unless stated.

**How this chapter reads since the new look (OD-22).** Every screen that changes shape starts with a block **"The look"**: the TV first (arrows, OK, Back), then the Fold, then the phone, then the laptop. It wins over the frames and the layout words below it. The rules, the words in both languages, the order of things and what each key does are those of v2 unless the block says otherwise.
- **Redrawn here:** Home, Live TV, Movies and Series, the film page, the series page, the players. Their v2 frames are gone (git has them).
- **Kept as v2 drew them:** the frames of the forms, the handoff, the accounts, Settings, the language step, the player's panels and the dialogs. **Read them for the words, their order and the first focus, not for the place of the boxes.** In them:

| A v2 frame shows | The look draws |
|---|---|
| Two header lines: Salon, clock, expiry, account; then the tabs | One top line (§3.2); one level down, the clock alone |
| `┃` a bar beside the selected item | The dot of the lamp's colour and semibold (§2.3) |
| `╔═══╗` a ring | The four signs of the focus (§2.8) |
| `▓▓▓░░░` a bar | The thread and its dot (§2.15) |
| A box, a panel, a popover, a dialog | The table's matter: a side sheet, a bottom sheet or a dialog (§2.16) |
| `[ Label ]` | A key |
| A side rail on the tablet, a tab bar on the phone | The table and its slot (§2.13) |
| On the phone and the tablet, a header with the time left, the account's chip and ⚙ | The title's line with its accounts button (§4.4) |
| `(●)` a chosen option | The tick (§2.3) |

**Pictures.** [`design/`](design/README.md) holds one picture per drawn screen, in Velours: 38 of the TV, 22 of the phone, 4 of the Fold and 2 of the laptop. Their titles, channels and logos are invented. **Where a picture and this document differ, this document wins;** the README lists the known differences. Not drawn, because words and v2's frames are enough: the login form, the check card, the accounts manager, Diagnostics, About, the small dialogs, toasts, empty states, the end of a film on touch. They are made of §2.16's pieces only.

| Symbol | Meaning |
|---|---|
| `╔═══╗` | The element that has the focus in this state |
| `[ Label ]` · `[ Label ▾ ]` | Button · button that opens a menu |
| `●` · `┃` | Selected item, in the new frames · in v2's |
| `▓▓▓░░░` | Progress: watched part, then remaining |
| `{poster}` `{logo}` `{still}` `{orn.}` | Image slot (§2.11 when the image is missing) · the ornament |
| `∩` over `.` · `⚇` | The mark · the accounts control |
| `◷` `(!)` `(x)` `✓` `?` | Clock, warning, alert, check and unknown icons |
| `★` `☆` · `▶` `❚❚` · `‹` `⋯` `⌕` `⚙` | Favourite on/off · play, pause · back, more, search, settings |
| `•••` | Masked characters |
| `◫` | All accounts (the chooser's view, §4.4) |

**Screen inventory (v0.1 unless marked).** Routes are the hash routes defined in [`03-architecture.md`](03-architecture.md) §3.6. They hold only IDs, never credentials (US-12 AC4). A reload of a `#/play/…` route opens the item's detail page instead, because playback never restarts by itself (PRD §5.5). **First-run flow (v0.1):** S01 → S02 → S03 → **S20** → S09; S20 is skipped when the provider host already has a choice (US-63 AC1).

| # | Screen | Route | Main stories | Release | TV | Phone |
|---|---|---|---|---|---|---|
| S01 | Welcome (first launch) | `#/welcome` | US-01, US-54 | v0.1 (Receive from my phone: round 14, with the companion) | §4.1 | §4.1 |
| S02 | Add or replace an account (login form) | `#/accounts/new`, `#/accounts/:id/replace` | US-02, US-03, US-08, US-10 | v0.1 | §4.2 | §4.2 |
| S03 | Account check card | step of S02 | US-04 | v0.1 | §4.2 | §4.2 |
| S04 | Receive from my phone (TV; in the Android app a phone and a tablet too, `AND-03e`): the code, then the accounts received | `#/receive` | US-05 | **Round 14**, with the companion (OD-16) | §4.3.1 | §4.3.1 |
| S05 | Send to TV (phone, tablet, desktop; also the QR page) | `#/send?code=` | US-05 | **Round 14**, with the companion (OD-16) | — | §4.3.2 |
| S06 | Account chooser and switcher (popover or sheet): **All accounts** first with two or more saved accounts | layer on any top-level screen | US-07, US-09, US-69 | v0.1 | §4.4 | §4.4 |
| S07 | Accounts manager | `#/accounts` | US-06, US-08 | v0.1 | §4.4 | §4.4 |
| S08 | Account status | `#/accounts/:id` | US-50 | v0.1 | §4.13 | §4.13 |
| S09 | Home | `#/home` | US-16, US-09, US-62 AC4, US-69 | v0.1 | §4.5 | §4.5 |
| S10 | Live TV (grouped under All accounts) | `#/live`, `#/live/c/:catId` (`?acc=` names the member, ADR-0020 §12) | US-19, US-25, US-48, US-67 | v0.1 | §4.6 | §4.6 |
| S11 | Movies and Series browse | `#/movies/c/:catId`, `#/series/c/:catId` (`?acc=`) | US-26, US-29, US-32, US-48, US-69 | v0.1 | §4.7 | §4.7 |
| S12 | Movie details | `#/movie/:id` (`?acc=`) | US-27, US-28, US-29, US-39, US-40, US-44 AC9 | v0.1 | §4.8 | §4.8 |
| S13 | Series details | `#/show/:id` (`?acc=`) | US-29, US-33, US-34 | v0.1 | §4.9 | §4.9 |
| S14 | Search | `#/search` | US-37, US-38 | **v0.2** | §4.10 | §4.10 |
| S15 | Player: films and episodes | `#/play/:kind/:id` (`?acc=`) | US-42 to US-47, US-35, US-65, US-70 | v0.1 | §4.11 | §4.11 |
| S16 | Player: live | `#/play/:kind/:id` (`?acc=`) | US-20 to US-24, US-44, US-65 | v0.1 | §4.11 | §4.11 |
| S17 | Settings (with Audio and subtitles, Interface language) | `#/settings/…` | US-15, US-44 AC8, US-49, US-53, US-61 AC2, US-66; US-41 (v0.2) | v0.1 | §4.12 | §4.12 |
| S18 | Diagnostics | `#/diagnostics` | US-52 | v0.1 (device report: v0.2) | §4.13 | §4.13 |
| S19 | About | `#/about` | US-54 | v0.1 | §4.12 | §4.12 |
| S20 | What does your family watch? (first run) and Content languages (Settings) | `#/languages`, `#/settings/languages` | US-63, US-48, US-49 AC4, US-68 | v0.1 (new, OD-01) | §4.17 | §4.17 |
| S21 | An actor | `#/person/:id` (an ID of the home server's, ADR-0024 §9.2) | US-75 | v0.2 | §4.9.1 | §4.9.1 |
| ~~L1~~ | Dropped with the `DIST-07` launcher (2026-12-25): the Android app opens without the server | — | US-18 AC5 | — | — | — |
| — | Language chips and track notices | on cards, detail pages, the player | US-29, US-44 | v0.1 | §4.18 | §4.18 |
| — | Error, empty and loading states | in place | US-51, US-55 | v0.1 | §4.14, §4.15 | §4.14, §4.15 |
| — | Small dialogs (leave, leaving received accounts, link warning, category options, reset to automatic, update, the list of sources) | layers | US-12, US-45, US-48, US-63 AC10, US-62, US-65 | v0.1 | §4.16 | §4.16 |

### 4.1 Welcome (S01)
**Purpose:** the content-free first screen (US-01). It must show that the app contains nothing, and get the user to a working account fast.

**The look** (OD-22)
- **TV:** the wall says *Good evening* (the hour's greeting, §2.12) in `type-wall-1`, then two lines: "Salon has no account yet. Your phone can send it yours." and, smaller, "Salon is a player: it comes with no channels and no films." The window holds the mark. The table (768) holds **Receive from my phone** (focused; only with the companion), **Type it here**, and **About** as a third key; under them, small, "You are responsible for having the rights to the sources you add." Back leaves as it does from Home (§5.2 row 10). **Without the companion** the lamp of the mark is out, the line is "Your home server doesn't answer. You can type an account here." where a companion is expected, else "Add your provider account to start."; the keys are **Add an account**, **Try again** where one is expected, and **About** last. Expected: the last ask got no answer or an error. A 404 says there is no home server: no Try again. **In the Android app** Receive from my phone is there without a server too, and while it is silent: it opens Home server, where its address is typed (§4.12.5).
- **Laptop:** the same on its own wall, without Receive: **Add an account** first, and "Add your provider account to start."
- **Fold and phone:** the window with the mark, the greeting under it, the same lines, **Add an account** in the slot, and **About** as a line of text on the page. In a browser they don't receive either: the laptop's line. **In the Android app** they do (`AND-03e`): **Receive from another device** is a key on the page, under the words, with a line of its own. Add an account keeps the slot, so that no key moves under the thumb when the home server answers late.

| English | Français |
|---|---|
| Salon has no account yet. Your phone can send it yours. | Salon n’a encore aucun compte. Votre téléphone peut lui envoyer les vôtres. |
| Add your provider account to start. | Ajoutez le compte de votre fournisseur pour commencer. |
| *The app on a phone:* Salon has no account yet. Another device, or this phone’s browser, can send it yours. (on a tablet and the Fold opened: this device’s browser) | Salon n’a encore aucun compte. Un autre appareil, ou le navigateur de ce téléphone, peut lui envoyer les vôtres. (le navigateur de cet appareil) |
| Your home server doesn’t answer. You can type an account here. | Le serveur de la maison ne répond pas. Vous pouvez saisir un compte ici. |
| Salon is a player: it comes with no channels and no films. | Salon est un lecteur : il n’apporte ni chaîne ni film. |
| Type it here | Saisir ici |

**Rules**
- **Nothing but the actions, the mark and three lines** (US-01 AC1): no other image. Without the companion **Add an account** is focused.
- **With the companion** (`capabilities.features.handoff`, round 14, OD-16), TV mode has **Receive from my phone**, first and focused. **Without the companion the button isn't there** and the screen is the two-action one (US-05 AC7). If the companion's answer comes after the screen is drawn, the button is added and the focus stays where it is, unless nobody has pressed a key yet: then it goes to the button.
- **The form is always a page of its own** (`UI-19`), on the phone and the laptop too: until then the welcome held it there. A phone's or a laptop's browser only sends. In the Android app a phone and a tablet receive too (`AND-03e`): the app has a storage of its own, so the accounts of the browser beside it aren't there.
- The disclaimer line is the short version of PRD §7 L6. About carries the full text.

Pictures: [`tv-welcome`](design/tv-welcome.webp), [`tv-welcome-no-server`](design/tv-welcome-no-server.webp).

### 4.2 Add or replace an account (S02) and the check card (S03)
**Purpose:** typed login with forgiving clean-up (US-02), smart paste (US-03), the account check before saving (US-04), and replacing an account in place (US-08).

**The look** (OD-22)
- **TV:** the plain stage (§3.2): the title "Add an account" is in the table, the fields stand in one column of 880 TV px, 72 high, 24 apart, the label above each; **Check account** closes the column. A side sheet is never opened over a form. The system keyboard covers the lower half: the field being edited scrolls to the upper half first.
- **The check card** takes the wall (376): the account's name in `type-wall-2`, "Active, ends Tue 8 Dec, 21:40" on its line; the table holds the facts as rows, the nickname's field, then its keys. A check that failed stays on the plain stage: why, then its next step, focused.
- **Fold and phone:** the form is the page; **Check account** is the slot's main key and rises with the keyboard (it stands over it, never under it). ‹ Back on the check card, and the phone's own Back, return to the form. A field's error is a line under the field; a provider's error takes the place of the page's first line, with its next step. It stays while a field is corrected, but **Save anyway** goes with the first change: it is for the details that were checked, and **Try again** checks what the fields hold now. A change while a check runs drops that check.

**Fields:** Server address · Username · Password (masked, **Show**/**Hide** button). The nickname comes on the check card, pre-filled with the host and today's date (US-04 AC1).

**Rules**
- Field attributes: server `type="url"`, `inputmode="url"`; username and password with `autocapitalize="off"`, `autocorrect="off"`, `spellcheck="false"`; `autocomplete="username"` and `"current-password"` so iOS can offer saved passwords. The server placeholder is `http://provider.example:8080` and nothing else (US-01 AC3).
- **Clean-up is visible:** after leaving the server field, the cleaned value replaces what was typed and a hint says what changed ("Added http:// and removed the trailing /").
- **Smart paste (phone and desktop):** a "Paste the link or message from your provider" box sits above the fields. Pasting into it, or a URL into the server field, fills the three fields, briefly highlights them and says "Filled in from your paste: server, username, password". Unrecognised text changes nothing and shows the accepted formats (US-03 AC4). The box is hidden in TV mode, where pasting is rare. What reads a pasted text loads as the form opens, and the form doesn't wait for it (`CHORE-SIZE-17`): a text pasted before it is there says "Reading the text…", then fills the fields, except one typed in meanwhile; if it doesn't load, "This text couldn’t be read, because part of Salon didn’t load. …" with **Try again**, the text still in the box. The phone's sending screen (§4.3.2) does the same.
- **Check account** stays disabled until all three fields are filled. On TV it stays focusable and names the missing field (US-02 AC4).
- **TV text fields have two states.** *Focused:* the arrows move between fields; OK starts editing. *Editing:* the system keyboard is open and owns the arrows; its Enter/Done key ends editing and moves the focus to the next field, opening that field's keyboard (after the password field it moves to **Check account** with the keyboard closed). Back closes the keyboard first. Android's keyboard does that by itself and tells the page nothing, so an Up or a Down that comes to the page while a field is edited ends the editing and moves between fields: no other keyboard opens (`AND-04`, 2027-01-02; seen on CI's Android TV 11).
- **Keep the edited field visible above the TV keyboard:** while a field is being edited, the form shifts up so the field sits in the top third of the screen. UNVERIFIED (G0-1, G0-2): how much of the screen each TV's keyboard covers, whether the app can open the keyboard for the next field, and the reported webOS password-field bug (research §3.1).
- **The page never moves under a press** (`CHORE-FORM-16`, `CHORE-FORM-17`). A press of the mouse, of the LG pointer or of a finger takes the focus from the field. What that changes on the page waits for the release and comes right after the click: the TV's form coming down, the line under the field (what the clean-up changed, or why the address is refused), the paste box's note. Else the release lands beside the button and nothing happens. Only what is shown waits: the address is cleaned at once, so the cleaned one is what gets checked. A press that opens a menu instead of a click, Ctrl+click on a Mac, has no release: the menu ends it (`CHORE-SHELL-17`). With the keys (Enter, the phone's Go, the remote's OK) nothing waits. The new account of Send to TV (§4.3.2) has the same fields and the same rule.
- **Show password** shows it for 30 s or until the screen is left (US-10 AC2).
- **Replace mode** (`#/accounts/:id/replace`): the title reads "Replace details for “Trial Monday”" (the nickname in `<bdi>`). The check card's main button becomes **Replace**. A different host shows the warning from US-08 AC3, with **Save as a new account** focused.
- **The add form, on a server where a saved account has lost its login** (`AND-03b`): the card says "“Papa” uses this server too, but its login was lost. Salon can't tell whether it is this account.", in French "« Papa » utilise aussi ce serveur, mais ses identifiants ont été perdus. Salon ne peut pas savoir si c'est ce compte." Two keys: **Save as a new account** (focused, with its name's field above), then **Replace “Papa”**.
- **In TV mode, with the companion** (round 14), the add form shows **Receive from my phone** above the fields. It's one Up from the server field, which keeps the initial focus. It isn't in replace mode, and it isn't there without the companion. In the Android app a phone and a tablet have it at the same place, **Receive from another device** (`AND-03e`).
- **Before the handoff is on the household's server, and as a second way after it:** the server field fills all three fields from a full provider link pasted into it, in TV mode too (OD-16 item 5). A phone's remote-control app with a keyboard can paste that link. UNVERIFIED on the CHiQ.
- The check runs once per press. **No automatic retry after a refused login** (US-04 AC2).
- **After Save account,** the language step (S20, §4.17) opens when this provider host has no content-language choice yet; otherwise Home opens (US-04 AC7, US-63 AC1).

Accounts that come from the phone don't use this card: they have their own list, for one account as for several (§4.3.1).

**Check card variants** (same frame, message per US-04): wrong login, expired/banned/disabled, provider not reachable (**Retry** focused, **Save anyway**), not an Xtream server, and "Live TV may not play in this version" when `m3u8` isn't allowed. The words are in §4.14.

**Save and send to TV** is there with the companion only (round 14). It saves the account on the phone, then opens S05 (§4.3.2) with that account ticked.

### 4.3 Receive from my phone (S04, TV) and Send to TV (S05, phone, tablet, desktop)
**The look** (OD-22)
- **TV, the code:** the wall says "On your phone, scan this, or type this code in Salon", then the code alone, very large (176 / 196), in two groups of three. The QR code fills the window (ink on linen, quiet zone kept). The table says what is happening, with the phone icon: "Waiting for your phone", then "9 min left", and one key, **Type it with the remote**.
- **TV, the accounts received:** the wall says how many came ("4 accounts received") and one line under it: "Choose the ones to keep on this TV." while the remote is on the keys, the account's name, state and end while it is on a row or its box; the table (376) holds the rows with their boxes and, at its foot, the focused key **Keep 4 accounts**. The rules, the states and the words of §4.3.1 hold. **A TV that has no account yet** keeps what it receives by itself once every account has answered Active, Home opens, and a notice says how many and which (J11, §5.4; the rules are in §4.3.1).
- **Fold and phone in the Android app, the same S04** (`AND-03e`): no wall, so the words are on the page and the code is large under them; the QR code only where there is room, on a tablet and the Fold opened; then the accounts received, with **Keep 4 accounts** in the slot (§4.3.1).
- **Fold and phone, Send to TV:** the accounts are rows with a tick box; **Send 4 accounts** is the slot's main key, with the number in it. The code is typed in one field of six digits (§2.16) that opens the number pad.

**Release: round 14** (`ONB-05`, `SRV-19`, US-05; OD-16), with the companion ([ADR-0012](adr/0012-phone-to-tv-account-handoff.md)). (Rewritten 2026-12-21, `DOC-0012b`: one or several accounts in one go.)

**Purpose:** move the accounts saved on the phone to the TV with a one-time code, several at once, so nobody types a password with a remote (US-05).

**Only where the companion answers.** Every entry point below depends on `capabilities.features.handoff`. Without a companion (a 404, an error such as a 502, or no answer when the app starts) **none of them is shown**, on the TV or the phone: no disabled button and no reason to read, just today's screens. Nothing in the app leads to `#/send` then, but its address can still be opened, typed by hand or from a TV's QR code. It opens Send to TV, which says **Sending accounts needs the home server** and why, with **OK** to Accounts, or to Welcome with no saved account (words in §4.3.2). `#/receive` typed by hand opens Salon as usual: today `#/send` is the only address the app reads when it starts. **The Android app** is the exception, on every device: without an address, or while the server at it is silent, its Receive shows and opens Home server (§4.12.5).

**Where it's offered**

| Device | Place | Control |
|---|---|---|
| TV | Welcome (§4.1) | **Receive from my phone**, first and focused |
| TV | The account form, S02 in TV mode (§4.2); the chooser's **Add account** row opens it | A button above the fields |
| TV | Accounts (§4.4) | Next to **Add account**; one Left or Right away |
| TV | The sheet of Home's expiry line (§4.5) and the "Account expired" panel (§4.14.2) | Between **Replace** and **Switch account** |
| Phone, tablet, **in the Android app only** (`AND-03e`) | Welcome (§4.1); the add form, above the fields (§4.2); Accounts, before **Send to TV** (§4.4) | **Receive from another device** |
| Phone, tablet, desktop | Accounts (§4.4) | **Send to TV**, a top action; also in each account's menu, with that account ticked |
| Phone, tablet, desktop | The check card (§4.2) | **Save and send to TV** |
| Phone | The QR code on the TV | `#/send?code=…`, the code filled in |

#### 4.3.1 The TV: the code, then the accounts received (S04)
**The code**
- The TV shows the **6-digit code in two groups** (`482 913`), a **QR code** that opens the send page with the code filled in, and the time left. The QR code is drawn on the device; no external service is used. It points at the app's **tailnet address** (`http://salon.<tailnet>.ts.net/`), the one the phone uses at home and away (US-18 AC4, [`03-architecture.md`](03-architecture.md) §4.7). UNVERIFIED (G0-3): that the iPhone camera opens that address.
- "Waiting for your phone" and the time left, in minutes, then in seconds in the last one. **Type it with the remote** is focused and opens the form (§4.2); on a laptop or a phone that opened the page by its address, it reads **Type the details instead**.
- **No address to scan** (the tailnet isn't known): no window; the wall says where Salon asks for the code, the whole sentence, on as many lines as it takes.
- When the code expires, the code and the QR code go, and "This code has expired" shows with **Get a new code** focused.
- **One code, one sending.** The accounts replace the code on the same screen within 3 s of **Send** on the phone, and the code is dead.

**The accounts received.** One screen, for one account as for twenty (S03 isn't used here):
- **One row per account,** in the phone's order: a tick box, the nickname, the partly hidden host, the result, the expiry; under it what will happen. The list shows at once, every row ticked and "Checking…". The checks run up to 4 at a time, one at a time per server in the list's order, 10 s each, never retried (`ONB-06`).
- **Sizes on the TV:** All 72 high, a row 112, the Replace box 72, indented to the name, with no gap above it and 24 under it. Three accounts and one box fill the table; beyond that the list scrolls and the keys stay.
- **The result decides the tick:**

  | The provider says | Tick | Under the row |
  |---|---|---|
  | Active | Stays ticked | **New**, or **Already on this TV: its details will be updated** (the same server and user name) |
  | Expired, disabled, login refused, not an Xtream server | Unticked, can't be ticked | Why it can't be kept. For an account already on this TV: "The one on this TV stays as it is." |
  | Nothing (timeout, provider down) | Unticked, can be ticked for a new account | "Tick it to keep it anyway": it's checked again at its first use (US-04 AC4). An account already on this TV can't be ticked; it stays as it is |

- **All** is the first row when two or more accounts can be kept. It ticks every one of them, or unticks them all; it shows as ticked only when all of them are.
- **The main button** says what it does: **Keep ‹3› accounts**. While a ticked account is being checked it reads "Checking… ‹3› of ‹4›" (answers in, of all received) and does nothing, but it keeps the focus. So for the usual case the person presses OK once, when it's ready. Unticking a slow row stops waiting for it.
- **Check again** sits beside it once an account didn't answer, and asks only for those.
- **Replacing an account that is out.** When a **new** account **answers as Active** and its server is also the server of a saved account that is out, or has under 6 h left (the amber band of §2.3), its row gains a second tick box, **unticked**: "Replace “Trial Monday” (expired) with this account". Ticked, the new login takes that account's place: its name, its order and its library stay, and no dead copy is left. Unticked, both are kept. Nothing is ever replaced without that tick (OD-16 item 2).
  - **A saved account of that server whose login is lost is offered too** (`AND-03b`), whatever time it has left: "Replace “Papa” (login lost) with this account". Salon can't tell whether it is the one received.
  - **Never offered:** a saved account that another row updates ("Already on this TV"), whatever that row's result or tick. So one saved account never gets two new logins.
  - **Each saved account is offered on one row,** the first new account of its server that answered Active, and a row has one offer at most. An account that is out, or that didn't answer (even ticked by hand), gets no offer. An offer that is shown doesn't move to another row after **Check again**.
- **After Keep:** everything ticked is saved in one go, and a toast says what happened ("3 accounts saved, 1 updated."). The account in use doesn't change, unless there was none, or it is **still out after the ticked rows are saved**: then the first account kept as Active is used. An account in use that was just updated or replaced works again, so it stays in use (US-08 AC1). The app goes back to where the person came from: Accounts (the focus on the first account kept), or Home from Welcome and the banner. **The language step (S20) comes once** when the account in use is on a server with no content-language choice yet (US-63 AC1); the other servers keep the defaults, and Settings → Content languages changes them (§4.17).
- **A TV that has no account yet doesn't ask** (J11; [ADR-0012](adr/0012-phone-to-tv-account-handoff.md) §8.1). The list shows during the checks, its keys focused as above, and the wall says "This TV keeps them as soon as they have been checked." Once **every** account has answered Active they are saved, **Home opens** (the language step is skipped, its defaults hold), and a notice stays 10 s over it with how many, the first three names and where one is removed.
  - **It asks like the others** when one account is expired, disabled, refused or didn't answer, when a row was ticked or unticked, when Back asked its question, or when an account was saved on the TV meanwhile. Back, then **Leave**, keeps nothing.
  - An account that couldn't be written, or the one to use that doesn't open: as after **Keep**.
- **None can be kept:** the title stays, the rows say why, and the actions are **Get a new code** (focused) and **Type it with the remote**.
- **Back** asks first, because the accounts would have to be sent again: "Leave without keeping them?" (§4.16). The received accounts live in the page's memory only. A reload loses them, and `#/receive` then shows a new code.
- **A row never shows a user name or a password** (US-10). The host is partly hidden, as in Accounts.

| Where | English | Français |
|---|---|---|
| The button that opens it | Receive from my phone | Recevoir depuis mon téléphone |
| The page's name, before the code | Receive accounts from your phone | Recevoir des comptes depuis votre téléphone |
| The wall, with the code | On your phone, scan this, or type this code in Salon | Sur votre téléphone, scannez, ou tapez ce code dans Salon |
| … without a QR code | On your phone, open Salon, then Accounts → Send to TV, and type this code | Sur votre téléphone, ouvrez Salon, puis Comptes → Envoyer vers la TV, et tapez ce code |
| Waiting | Waiting for your phone | On attend votre téléphone |
| The time left | ‹9› min left · ‹45› s left | encore ‹9› min · encore ‹45› s |
| The other way | Type it with the remote (off the TV: Type the details instead) | Saisir à la télécommande (Saisir les informations à la place) |
| No code yet | Getting a code… | Demande d’un code… |
| The code expired | This code has expired · Codes last 10 minutes. · Get a new code | Ce code a expiré · Les codes sont valables 10 minutes. · Obtenir un nouveau code |
| The helper stopped answering | The home server's helper isn't responding. You can still type the details. · Try again | L’assistant du serveur de la maison ne répond pas. Vous pouvez toujours saisir les informations. · Réessayer |
| What came can't be read | Salon couldn't read what your phone sent. Reload Salon on both devices, then try again. · Get a new code | Salon n’a pas pu lire l’envoi de votre téléphone. Rechargez Salon sur les deux appareils, puis réessayez. · Obtenir un nouveau code |
| Title, once received | 1 account received · ‹4› accounts received | 1 compte reçu · ‹4› comptes reçus |
| The line under it | Keep it on this TV? · Choose the ones to keep on this TV. | Le garder sur cette TV ? · Choisissez ceux à garder sur cette TV. |
| … on a TV that has no account yet | This TV keeps it as soon as it has been checked. · This TV keeps them as soon as they have been checked. | Cette TV le garde dès qu’il est vérifié. · Cette TV les garde dès qu’ils sont vérifiés. |
| The first row | All | Tous |
| A result | Checking… · Active · Expired · Disabled · Login refused · Not an Xtream server · Didn't answer | Vérification… · Actif · Expiré · Désactivé · Accès refusé · Pas un serveur Xtream · Pas de réponse |
| Under a new account | New | Nouveau |
| Under an account of the TV | Already on this TV: its details will be updated | Déjà sur cette TV : ses identifiants seront mis à jour |
| … whose check failed | The one on this TV stays as it is. | Celui de cette TV reste tel quel. |
| Can't be kept | Can't be kept: this account has expired · … the provider has disabled it · … the provider refused this login · … this address doesn't answer like an Xtream server | Impossible à garder : ce compte a expiré · … le fournisseur l’a désactivé · … le fournisseur a refusé ces identifiants · … cette adresse ne répond pas comme un serveur Xtream |
| No answer | Tick it to keep it anyway | Cochez-le pour le garder quand même |
| The offer to replace | Replace “‹nickname›” (expired) with this account · … (expires in ‹4 h›) · … (disabled) · … (login refused) · … (login lost) | Remplacer « ‹nickname› » (expiré) par ce compte · … (expire dans ‹4 h›) · … (désactivé) · … (accès refusé) · … (identifiants perdus) |
| The main button | Keep 1 account · Keep ‹3› accounts | Garder 1 compte · Garder ‹3› comptes |
| … while checking | Checking… ‹3› of ‹4› | Vérification… ‹3› sur ‹4› |
| … nothing ticked | Keep accounts · Tick at least one account. | Garder les comptes · Cochez au moins un compte. |
| Check again | Check again | Vérifier de nouveau |
| The toast | ‹3› accounts saved. · ‹1› account updated. · ‹3› accounts saved, ‹1› updated. | ‹3› comptes enregistrés. · ‹1› compte mis à jour. · ‹3› comptes enregistrés, ‹1› mis à jour. |
| The notice, on a TV that had no account | ‹5› accounts kept on this TV: ‹name›, ‹name›, ‹name› and ‹2› others. To remove one: Settings → Accounts. | ‹5› comptes gardés sur cette TV : ‹nom›, ‹nom›, ‹nom› et ‹2› autres. Pour en retirer un : Réglages → Comptes. |
| Back's question | Leave without keeping them? · The accounts you received won't be saved on this TV. · **Keep choosing** · Leave | Quitter sans les garder ? · Les comptes reçus ne seront pas enregistrés sur cette TV. · **Continuer à choisir** · Quitter |

**On a phone and a tablet, in the Android app** (`AND-03e`). The same screen, rules and words as above, except:
- **The usual case is one phone:** its browser has the accounts, and the app beside it has none. So the page says where to type the code, with the names of our own screens, and the code is large enough to be remembered from one app to the next. **Type the details instead** is on the page; nothing is in the slot.
- **The QR code** shows under the code on a tablet and the Fold opened, for another phone: a phone can't scan its own screen.
- **The app is hidden while the code is typed.** The code stays the same as long as it is valid. Back in front, the app asks the home server at once, and what was sent is there. A code that is over by then gives a new one by itself, and a line under it says that nothing arrived with the last one: the browser may have said "Sent". A code that expires in front of the person says so, as on the TV.
- **A check that got no answer while the app was hidden** is made again by itself when it is shown, one at a time per server as the first time: Android may have cut it, so it says nothing of the account. Until then its row says "Checking…". A refusal stands, and so does "No answer" said in front of the person. It holds on a TV in the app too.
- **The accounts received:** the page scrolls whole. When some got no answer, a line says how many, with **Check again** at its end: what **Keep** leaves out. It stays at the foot of the screen, beside Keep, while the rows scroll under it. A row is stacked, as in Accounts: the name and the result, the host and the end, then what Keep does. **Keep ‹3› accounts** is in the slot; it waits there during the checks, and the page says why when nothing is ticked.
- **It always waits for Keep,** on a device without an account too: J11 is the TV's, where each press costs.

| Where | English | Français |
|---|---|---|
| The button that opens it | Receive from another device | Recevoir depuis un autre appareil |
| The page's name | Receive accounts | Recevoir des comptes |
| What to do with the code | Open Salon in this phone’s browser or on another device, go to Accounts → Send to TV, and type this code (on a tablet and the Fold opened: this device’s browser) | Ouvrez Salon dans le navigateur de ce téléphone ou sur un autre appareil, allez dans Comptes → Envoyer vers la TV, et tapez ce code (le navigateur de cet appareil) |
| Under the QR code | Another phone can scan this instead. | Un autre téléphone peut aussi le scanner. |
| Waiting | Waiting for your accounts | On attend vos comptes |
| What came can't be read | Salon couldn’t read what was sent. | Salon n’a pas pu lire ce qui a été envoyé. |
| The line under the count | Keep it on this device? · Choose the ones to keep on this device. | Le garder sur cet appareil ? · Choisissez ceux à garder sur cet appareil. |
| Under an account it has | Already on this device: its details will be updated · The one on this device stays as it is. | Déjà sur cet appareil : ses identifiants seront mis à jour · Celui de cet appareil reste tel quel. |
| Under a new code | This is a new code: nothing arrived with the last one. | Voici un nouveau code : rien n’est arrivé avec le précédent. |
| Beside Keep, before **Check again** | 2 accounts got no answer | Pas de réponse pour 2 comptes |
| Back's question | … won’t be saved on this device. | … ne seront pas enregistrés sur cet appareil. |

**Focus (TV)**

```mermaid
flowchart TB
  CODE["The code<br/>Type it with the remote (focused)"] -- "accounts arrive" --> KEEP
  CODE -- "OK" --> FORM["The form (S02)"]
  CODE -- "expired" --> NEWC["Get a new code (focused)"]
  NEWC -- "OK" --> CODE
  KEEP["Bottom actions<br/>Keep n accounts (focused) · Check again"] -- "Up" --> LAST["The last row"]
  LAST -- "Up / Down, row by row<br/>(a Replace box is its own stop)" --> ALL["All, the first row"]
  LAST -- "Down" --> KEEP
  ALL -- "Up" --> BACK["‹ Back (laptop)"]
  LAST -- "OK" --> LAST
  KEEP -- "OK" --> DONE["Saved: toast, then Accounts, Home or S20"]
  KEEP -- "no account on this TV yet:<br/>by itself, once all are Active" --> HOME["Home, with the notice"]
  KEEP -- "Back, from anywhere" --> ASK["Leave without keeping them?"]
```

- The actions stay at the bottom while the list scrolls under the wall's edge. The focus starts on the main button and stays there while the results come in. A row that can't be ticked can still be focused, so its reason is read out.
- The usual case is **one OK** on arrival (§5.9). Dropping one account of four is Up to its row, OK, back Down, OK.

Pictures: [`tv-receive`](design/tv-receive.webp), [`tv-accounts-received`](design/tv-accounts-received.webp), [`tv-accounts-received-replace`](design/tv-accounts-received-replace.webp).

#### 4.3.2 The phone, the tablet and the desktop: Send to TV (S05)
**Rules**
- **The code first:** one field of six places (`inputmode="numeric"`, `autocomplete="one-time-code"`, a paste fills all six). From the QR code it's already filled in. After the sixth digit the keyboard closes, so the list is visible.
- **Saved accounts with checkboxes,** in Accounts' order, with **All** first when there are two or more: nickname, status chip, countdown, partly hidden host (on the phone the chip shows only when the account isn't Active). Opened from Accounts' **Send to TV**, nothing is ticked yet, and **All** is one tap; a single saved account comes ticked. Opened from an account's menu, that account is ticked.
- **An account that is out** (expired, disabled, login refused) can't be ticked and says why. All leaves it out: the TV couldn't keep it.
- The phone doesn't check saved accounts again before it sends them; the TV checks each one. Up to 40 accounts go at once (`HANDOFF_MAX_ACCOUNTS`).
- **Send a new account instead ›** is the second way: the three fields with smart paste (§4.2), for an account this device doesn't have. It's checked here first (`ONB-06`), then sent. **Save it on this phone too** is ticked in the app and unticked on the QR page in Safari.
- **The iPhone's camera opens Safari, not the Home Screen app,** and Safari has its own storage: the QR page sees no saved account there, so it opens on the new-account form, with a line that says where the saved ones are. On an Android phone the camera usually opens the browser Salon was used in, so the list shows. UNVERIFIED on both.
- **The main button** counts: **Send ‹3› accounts**. It stays disabled until the code is complete and at least one account is ticked, and says which is missing. After it: **"Sent. Look at the other device."**, with **Done**.
- **A code that doesn't work** (mistyped, expired or already used; the server can't tell which) keeps the ticks, clears the code and puts the cursor back in it. Five wrong codes in a minute block this device for one minute (US-05 AC5).
- **When sending fails, the words say only what is sure.** The helper **refused** (503): nothing was sent, the ticks and the code stay, and **Try again** sends again. **No answer** in 10 s, or a connection lost on the way: the accounts may be there already, and a code works once ([`03-architecture.md`](03-architecture.md) §6.2). So there is no Try again and no "Nothing was sent": the person looks at the other device first. The ticks (or the fields) stay and the code is cleared, ready for a new code if nothing is there.
- The foot line says where the accounts go. Passwords are never shown here.

| Where | English | Français |
|---|---|---|
| The action, and the title | Send to TV | Envoyer vers la TV |
| On the check card | Save and send to TV | Enregistrer et envoyer vers la TV |
| The code (the receiver may be a phone, `AND-03e`) | Code shown on the other device | Code affiché sur l’autre appareil |
| The list | Accounts to send | Comptes à envoyer |
| The first row | All | Tous |
| An account that is out | Expired: it can't be sent · Disabled: it can't be sent · Login refused: it can't be sent | Expiré : impossible de l’envoyer · Désactivé : impossible de l’envoyer · Accès refusé : impossible de l’envoyer |
| The other way, and back | Send a new account instead · Send saved accounts instead | Envoyer plutôt un nouveau compte · Envoyer plutôt des comptes enregistrés |
| New account | Account to send · Save it on this phone too (on a tablet or a computer: Save it on this device too) | Compte à envoyer · L’enregistrer aussi sur ce téléphone (… sur cet appareil) |
| The iPhone's QR page | Your saved accounts are in Salon on your Home Screen: Accounts → Send to TV. | Vos comptes enregistrés sont dans Salon, sur votre écran d’accueil : Comptes → Envoyer vers la TV. |
| The main button | Send 1 account · Send ‹3› accounts | Envoyer 1 compte · Envoyer ‹3› comptes |
| … for a new account | Check and send | Vérifier et envoyer |
| … disabled | Enter the 6 digits of the code. · Tick at least one account. | Saisissez les 6 chiffres du code. · Cochez au moins un compte. |
| While sending | Sending… | Envoi… |
| Sent | Sent. Look at the other device. · ‹3› accounts sent. · Done | Envoyé. Regardez l’autre appareil. · ‹3› comptes envoyés. · Terminé |
| A code that doesn't work | This code doesn't work. Check its 6 digits: a code lasts 10 minutes and works once. | Ce code ne fonctionne pas. Vérifiez ses 6 chiffres : un code est valable 10 minutes et ne sert qu’une fois. |
| Too many wrong codes | Too many wrong codes. Wait a minute, then try again. | Trop de codes erronés. Attendez une minute, puis réessayez. |
| The helper refuses it (503) | The home server's helper isn't responding. Nothing was sent. · Try again | L’assistant du serveur de la maison ne répond pas. Rien n’a été envoyé. · Réessayer |
| No answer, or the connection was lost | The home server didn't answer, but the other device may have what you sent. Look at it first. If nothing is there, go back on that device, choose Receive… again, then enter the new code here. | Le serveur de la maison n’a pas répondu, mais l’autre appareil a peut-être reçu votre envoi. Regardez-le d’abord. S’il n’y a rien, revenez en arrière sur l’autre appareil, choisissez de nouveau Recevoir…, puis saisissez ici le nouveau code. |
| `#/send` opened from its address, before the companion has answered | Asking the home server… | Connexion au serveur de la maison… |
| … without the companion (§4.3) | Sending accounts needs the home server · Salon's helper on your home server isn't answering, so this device can't send accounts. On the other device, you can still type the details. · OK | L’envoi de comptes passe par le serveur de la maison · L’assistant de Salon sur le serveur de la maison ne répond pas, donc cet appareil ne peut pas envoyer de comptes. Sur l’autre appareil, vous pouvez toujours saisir les informations. · OK |
| The foot line | They go through your home server, which deletes them as soon as the other device has them. | Ils passent par le serveur de la maison, qui les supprime dès que l’autre appareil les a reçus. |

**Focus and order:** ‹ Back · code · All · each account · Send a new account instead · Send. On the desktop, Tab follows that order, Space ticks and Enter in the code field moves to the list. On touch the main button is in the slot, with why it waits under it, and it stands over the keyboard. Rows are 56 px tall, without boxes, and tap anywhere on the row to tick. **Tablet and desktop:** the same column, 480 px wide, centred. Once sent, Back is **Done**.

### 4.4 Account chooser and switcher (S06) and Accounts manager (S07)
**Purpose:** see every account's health at a glance, choose between **All accounts** and one account (US-69, OD-15), switch in at most 4 presses (US-07), replace an expiring one in place (US-08).

**The look** (OD-22)
- **TV:** the accounts control stands in the top line, after the sections. It is an icon, with words or without:

  | The view | At rest | With the remote on it |
  |---|---|---|
  | All accounts | The icon `all-accounts`, alone | The icon and "All accounts" |
  | One account chosen, of several | The icon `account` **and the account's name**, because one forgets that the view is narrowed. A long name ends with an ellipsis | The same, filled |
  | One saved account only | The icon `account`, alone: there is nothing to narrow | The icon and the account's name |

  The focus on another part of the line doesn't bring the words. The accessible name always says the view in full. The warning mark of §2.3 sits on the icon's corner when an account ends in under 6 h; the time left follows the words while the remote is on it, and is in the sheet and in Home's line (§4.5). OK opens the chooser as **a side sheet** (not a popover): group "Show", the rows with their state and end, a tick on the view shown, then "Manage accounts…". **Opened from Live TV, Movies or Series, a second group stands under it, headed by the open category's name: From ‹nickname› · Sort ‹most recent first› · Hide.** It holds what v2's toolbar held (J3), so nothing stands between a grid and the top line. **The accounts scroll and this group doesn't:** it stays at the foot of the sheet, in sight however many accounts there are. Right goes to it from any row, in one press, and Left comes back to the row one left; Down from the last row reaches it too. The list opens scrolled to the account in use, with two rows in sight over it. A group is given only to the sheet opened from the top line: a page's own Switch account opens the accounts alone. The countdown of an account that has time left isn't in the top line any more: it is in this sheet, on its row.
- **The accounts manager** (S07): the wall names the focused account, its state and its end; the table (376) holds one row per account, 96 high; without boxes; the row's actions are in its side sheet (Replace, Rename, Remove, Status). Away from the rows the wall says "Accounts" and what OK on one does. **Remove all accounts from this device** is under the list, last.
- **The manager on touch:** the title line, one sentence, **Send to TV** where the companion answers, then the rows; **Add account** is the slot's main key.
- **Laptop:** the same line, but the control keeps its words, since no remote stands on it. Where the line has no room for "Tous les comptes", it says **"Tous"**, beside the icon, never an ellipsis ("All" in English); its accessible name stays whole. An account's own name may be cut. The same sheet, 420 px, with ✕; a popover under the control while it has six lines at most (§2.16).
- **Fold and phone: one round accounts button** (48 px, 52 on the Fold) **on the four top-level screens,** Home, Live TV, Movies and Series, at the end of the title's line and before ⋯ where the screen has one. So the accounts are one tap away from each of them, as today (US-07 AC1).

  | The view | The button | The title |
  |---|---|---|
  | All accounts, or one saved account only | The icon alone (`all-accounts`, or `account`), round | At its size |
  | One account chosen, of several | It becomes a pill: the icon `account` **and the account's name**. 148 px wide at most, then the name ends with an ellipsis | Gives way: `type-display`, then an ellipsis |

  - **An account that ends within 7 days puts a mark on the icon's corner,** with the shapes of §2.3: the clock; the warning sign under 6 h; the alert sign under 1 h and once it has ended. The mark doesn't say how long. The button's accessible name does ("All accounts, “Trial Monday” ends in 23 h 41 min"), the sheet has the time on the account's row, and under 6 h Home has its line (§4.5).
  - **The sheet** (§2.16): the accounts with a tick on the view shown, Add account, Manage accounts, then **Settings** as its last row, since the phone's tabs are four. That is 2 taps from any section; ⚙ in today's header is 1 (J16). v2's chip and its strip are gone.

**What the accounts control says, on every device.** It names the **view**: All accounts (the default with two or more saved accounts) or the account chosen (OD-15, [ADR-0020](adr/0020-several-accounts-together.md) §9). Its mark is about the account shown; under All accounts, about the **taking-part account that ends soonest** within 7 days, which the accessible name names. No expiry: no mark (US-09 AC2). It carries no status dot: each account's status is in the sheet. The time left corrects for a wrong device clock (US-09 AC3). In its **last minute** it says "less than a minute", here and in Home's line (§4.5), never "0 s".

**Switcher rules** (one saved account; with two or more, the same list becomes the chooser below)
- TV: Up from the tabs reaches the accounts control; OK opens its side sheet. **The focus starts on the most recently used other account**, the likely target, so the switch is Up, Up, OK, OK from the first row of any top-level screen. The active account carries a check mark and "In use".
- Phone and desktop: a tap or a click on it opens a sheet (phone), or a popover or a side sheet (desktop, by its length), with the same list. On touch the sheet has one scrolling area, held sideways too.
- Each entry: nickname, status chip, countdown. On the TV and the laptop an account that is well says nothing: "Active", "No expiry" and a date far off are read by a screen reader only. Last entry: **Manage accounts…** On the phone the sheet also has **Settings**.
- Switching stops any playback first (US-07 AC2). Home then shows the new account's content within 2 s if cached. An expired target still switches, and Home shows the expiry line (US-07 AC3).

**The account chooser** (two or more saved accounts; OD-15, US-69, ADR-0020 §9). The same side sheet (TV, desktop) or sheet (phone, tablet), grown by one row:
- **Rows, in order:** **◫ All accounts**, with "Every saved account together" under it; then each saved account in the user's order (nickname, status chip, countdown, as above); then **Add account**, **Manage accounts…** and, on the sheet, **Settings**.
- **Marks:** ✓ on the current view (a shape, never colour alone; the accessible name adds "shown" on touch; on the TV and the laptop the rows are radio buttons, and the one checked is the view). "In use" stays on the account in use: with one account chosen that account carries "✓ In use", as today; under All accounts the ✓ is on All accounts, and "In use" tells whose channels and films come first. Under All accounts an account that is out (expired, disabled, countdown over; ADR-0020 §1.5) carries "Left out of All accounts" in tertiary text; it can still be chosen.
- **Choosing an account** shows it alone and makes it the account in use: the switch above (playback stops first, "Switching…" on the row, then that account's Home). Choosing the account in use while the view is All accounts only changes the view: nothing stops.
- **Choosing All accounts** changes the view at once. The account in use and anything playing stay; the list closes, the screen behind re-forms (Home's rows, the Live TV, Movies and Series rails; the focus goes to the screen's first item, §5.5) and a toast says "Showing all accounts."
- **Initial focus:** with one account chosen, **All accounts**; under All accounts, **the account in use**. Both ways are Up, Up, OK, OK from a screen's first row; another account is one Down per row further (§5.9).
- **"Comes back with one tap" (OD-15 item 2)** is read here as one tap, or one OK, in the open list: from one account, All accounts is 2 taps on touch (the button, then the first row) and 4 presses on TV. Whether that is what the owner meant is [ADR-0020](adr/0020-several-accounts-together.md) open question 5; a single tap from any screen would need a control this section doesn't design.
- **Kept on the device:** the view survives a reload and is the same on every screen (US-69 AC4). The Accounts manager's **Use this account** changes the account in use and keeps the view.
- **One saved account:** none of this shows; the chip and the list are as in the switcher rules.

| Where | English | Français |
|---|---|---|
| The control (view), where it has words | All accounts · ‹nickname› | Tous les comptes · ‹nickname› |
| The same on the laptop, without the room | All | Tous |
| Its accessible name (with one saved account: Account: ‹nickname›) | All accounts · Showing: ‹nickname› (today's TV header: Showing: All accounts) | Tous les comptes · Affichage : ‹nickname› |
| The first row | All accounts / Every saved account together | Tous les comptes / Tous les comptes enregistrés ensemble |
| The account in use | In use | Utilisé |
| An account that is out (under All accounts) | Left out of All accounts | Exclu de Tous les comptes |
| Toasts | Showing all accounts. · Now using “‹nickname›”. | Affichage de tous les comptes. · Compte utilisé : « ‹nickname› ». |
| The mark, at the end of that name | …, “‹nickname›” ends in ‹3 d 4 h› | …, « ‹nickname› » se termine dans ‹3 j 4 h› |
| The time left, in its last minute | less than a minute | moins d’une minute |

**Manager rules**
- One row per account, in the user's order: nickname, partly hidden host, status chip, countdown or "No expiry", and "In use" on the active one (US-06 AC1).
- OK on a row (TV) or tapping it (phone) opens the **account menu**: **Use this account** · **Replace details…** · **Status** · **Rename** · **Delete**. With the companion (round 14), the phone, tablet and desktop menu adds **Send to TV** after Status: S05 opens with that account ticked (§4.3.2). (amended 2026-12-21, OD-16: the TV's menu gets no "Receive replacement from phone"; **Receive from my phone** covers it, with its offer to replace an account that is out.) **Use this account** makes it the account in use and keeps the chooser's view: under All accounts its channels and films then come first (ADR-0020 §9.3).
- Delete asks for confirmation, with **Cancel** focused: "Delete “Backup” from this device? Favourites and progress for its server are kept." (US-06 AC3).
- Top action: **Add account**. With the companion (round 14), TV mode adds **Receive from my phone** before it, and the phone, the tablet and the desktop add **Send to TV** after it (on touch it is on the page, over the rows, since Add account is in the slot). In the Android app a phone and a tablet have **Receive from another device** there too, before Send to TV (`AND-03e`). Without the companion only **Add account** is there.
- Statuses refresh on opening, at most once every 30 s per account (US-06 AC4). A row being refreshed keeps its old values and shows "Checking…" in tertiary text.

```text
┌─ TV · Account switcher (popover from the header) ────────────────────────────────────────────────┐
│ Salon                                            21:40   ◷ 23 h 41 min  ╔ ● Trial Monday ▾ ╗     │
│ ┃Home   Live TV   Movies   Series                             ┌───────────────────────────────┐  │
│                                                               │ ✓ Trial Monday   ◷ 23 h 41 min│  │
│ Continue watching                                             │   In use                      │  │
│ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐   │╔═════════════════════════════╗│  │
│ │       │ │       │ │       │ │       │ │       │ │       │   │║ Backup         ◷ 3 d 4 h    ║│  │
│ │       │ │       │ │       │ │       │ │       │ │       │   │╚═════════════════════════════╝│  │
│ └───────┘ └───────┘ └───────┘ └───────┘ └───────┘ └───────┘   │  Old trial      (x) Expired   │  │
│                                                               │ ───────────────────────────── │  │
│                                                               │  Manage accounts…             │  │
│                                                               └───────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Account sheet ──────────────┐
│ ┌──────────────────────────────────┐ │
│ │              ─────               │ │
│ │ Accounts                         │ │
│ │ ✓ Trial Monday       ◷ 23 h 41 m │ │
│ │   In use                         │ │
│ │   Backup             ◷ 3 d 4 h   │ │
│ │   Old trial          (x) Expired │ │
│ │ ──────────────────────────────── │ │
│ │   Manage accounts             ›  │ │
│ │   Settings                    ›  │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

```text
┌─ TV · Account chooser (two or more accounts; view: All accounts) ────────────────────────────────┐
│ Salon                                     21:40   ◷ 23 h 41 min   ╔ ◫ All accounts ▾ ╗           │
│ ┃Home   Live TV   Movies   Series                                        ⚙ Settings              │
│                                                            ┌───────────────────────────────────┐ │
│ Continue watching                                          │ Accounts                          │ │
│ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───     │ ✓ ◫ All accounts                  │ │
│ │       │ │       │ │       │ │       │ │       │ │        │     Every saved account together  │ │
│ │       │ │       │ │       │ │       │ │       │ │        │╔═════════════════════════════════╗│ │
│ │▓▓▓░░░░│ │▓░░░░░░│ │▓▓░░░░░│ │▓░░░░░░│ │▓▓▓▓░░░│ │        │║ Trial Monday     ◷ 23 h 41 min  ║│ │
│ └───────┘ └───────┘ └───────┘ └───────┘ └───────┘ └───     │║ In use                          ║│ │
│ Film Ti…  Series…   Film Ti…  Film Ti…  Series…            │╚═════════════════════════════════╝│ │
│                                                            │  Backup           ◷ 3 d 4 h       │ │
│ Favourite channels                                         │  Old trial        (x) Expired     │ │
│ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐                │  Left out of All accounts         │ │
│ │ {logo} │ │ {logo} │ │ {logo} │ │ {logo} │                │ ───────────────────────────────── │ │
│ └────────┘ └────────┘ └────────┘ └────────┘                │  Add account                      │ │
│                                                            │  Manage accounts…                 │ │
│                                                            └───────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Account chooser (sheet) ────┐
│ ┌──────────────────────────────────┐ │
│ │              ─────               │ │
│ │ Accounts                         │ │
│ │ ✓ ◫ All accounts                 │ │
│ │     Every saved account together │ │
│ │   Trial Monday       ◷ 23 h 41 m │ │
│ │   In use                         │ │
│ │   Backup             ◷ 3 d 4 h   │ │
│ │   Old trial          (x) Expired │ │
│ │   Left out of All accounts       │ │
│ │ ──────────────────────────────── │ │
│ │   Add account                 +  │ │
│ │   Manage accounts             ›  │ │
│ │   Settings                    ›  │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · Account chooser (the Fold 4 unfolded; sheet over Home) ────┐
│ ┃⌂     Home                     ◷ 23 h 41 min  ◫ All accounts ▾  ⚙   │
│ Home                                                                 │
│        Continue watching   ┌──────────────────────────────────────┐  │
│  ▶     ┌──────┐ ┌──────┐ ┌─│              ─────                   │  │
│ Live   │      │ │      │ │ │ Accounts                             │  │
│        │▓▓▓░░░│ │▓░░░░░│ │ │ ✓ ◫ All accounts                     │  │
│  ▦     └──────┘ └──────┘ └─│     Every saved account together     │  │
│Movies  Up next             │   Trial Monday           ◷ 23 h 41 m │  │
│        ┌──────┐ ┌──────┐ ┌─│   In use                             │  │
│  ▤     │      │ │      │ │ │   Backup                 ◷ 3 d 4 h   │  │
│Series  └──────┘ └──────┘ └─│   Old trial              (x) Expired │  │
│                            │   Left out of All accounts           │  │
│                            │ ──────────────────────────────────── │  │
│                            │   Add account                     +  │  │
│                            │   Manage accounts                 ›  │  │
│                            │   Settings                        ›  │  │
│                            └──────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

**Tablet** (600–1023 wide, the Fold 4 unfolded): the phone's sheet, 480 px wide, from the inline-end edge (§2.16); rows 56 px tall.


### 4.5 Home (S09)
**Purpose:** get back to what you were watching in one press (US-16).

**The look** (OD-22): **one thing on the wall, one row on the table.**
- **TV.** The wall: the name of what the remote is on (`type-wall-1`, two lines), one line of facts ("Season 2, episode 4, ends at 21:32"), its picture in the window. The table (678): the heading "Continue", at the other end "Tonight" with a down arrow, and one row of cards 400 × 225, the first focused. No words under the cards.
  - **OK** resumes, with no question; "From the start" is on the title's page and in the player's More. **Left, Right** walk the row; the focus stays in the first visible slot while the row slides (§5.3). **Down** brings the evening (J2): the table rises to 376 (one translation, 150 ms), the wall takes `type-wall-2` and the small window with the channel's logo, and the evening grid (§2.17) stands on the table, focused on the first channel's programme on now. **Down** past the last channel: Favourite films, then Favourite series, a row of posters each. **Up** goes back row by row; from the first row it reaches the expiry line if there is one, then the top line. **Back** as §5.2.
- **Fold open.** Page one: the window (402 × 424) with the latest thing begun, its title and its ⋯, then its thread and its end on one line inside. Page two: "Continue", the next four as cards of two by two. Across both: the evening grid, five rows. Under it, by scrolling, the favourites. The table: tabs, then **Resume**, which plays the window's film, and the last channel's plate.
- **Phone.** The greeting and the accounts button (§4.4); the window (372 × 338) with its title and its ⋯, then its thread and its end on one line inside; "Continue", cards of 172 × 98 with their name, their ⋯ and one line under it (§2.16); "On now", the favourite channels as pieces of 262 × 66 (plate, programme, its end); then the favourites. The slot: **Resume** and the last channel's plate (a channel without a logo shows its name there, not its initials: nothing else on the screen names it). Held sideways there is no window (§2.14). **The ⋯ at the end of a card's name, and in the window, opens its sheet** (Resume, From the start, **See the series** for an episode, Remove from Continue; a next episode: Play, See the series); a long press on the card is the shortcut to it. The same on the Fold.
- **Laptop.** The TV's wall at desktop sizes with the page scrolling: the window at the end (560 × 410), then the rows one under the other on the table, which grows with them. Nothing is focused with a mouse, so the wall names the latest film or episode and has two keys of its own, **Resume** (its thread above it) and ⋯; "Continue" starts with the last channel and doesn't repeat that film; every card has its name under it, and its ⋯ on hover and on keyboard focus.

**What changes in the content:**
1. **"Continue" is one row, in one order: by date, the last thing first** (J1). It holds the films and episodes begun, **the next episode** of each series whose last one is finished, and, on the TV and the laptop, the channel watched last. 20 cards at most.
   - **A next episode takes the date its series was last watched.** So the evening after an episode was finished, the one after it is the first card, or the second after the channel: one OK, or Right and OK. It has no thread and says "S1 E3". Home waits for it 300 ms at most, as today; one that is known later stands just after the card the remote is on (on touch, after the first card) for this visit, so that nothing moves under the remote; with the remote on the first card and the channel second, after the channel's card.
   - **The channel's card,** one at most, is never further than the second place, so the usual channel and last night's film are always the first two cards. It is its plate in 16:9, with the thread of the programme on now when that is known; with the remote on it the wall says that programme, the channel and its end. **It is the last channel that played for a minute** (as a film counts as begun after one, US-40), so a zap doesn't change it. The device keeps one, whatever the account: when its server isn't among those shown (one account chosen, US-69), or its category is hidden, there is no channel card. Clear watch progress takes it away (`CORE-11e`).
   - **On the phone and the Fold the last channel isn't in the row:** it stands in the slot at the foot, always in sight, as drawn.
   - **Resumed, it changes like any other channel** (2027-01-02, the owner's remark of that day: it couldn't be changed, and its list showed the provider's categories). The device keeps the list it was watched from, and it goes back to that one: a category of Salon's, a category of the providers', or the favourites. **That list wins over the favourites,** which came first until then. When it is gone, or none was kept: the favourites when it is one of two or more, then the category where Live TV would show it, then its provider's. The picture starts at once and the list is read behind it (§4.11.3).
   - US-16 AC2 and US-34 AC2 are amended for it.
2. **The favourite channels are the evening grid** on the TV and the Fold, and "On now" on the phone. The grid is headed "On now" until 18:00 and "Tonight" from then on. Without any programme from the provider they are one row of plates, "Favourite channels".
3. **The browse tiles show only while Home has no row at all** (US-16 AC1; J1): nothing begun, no next episode, no favourite, no evening. Then the wall says the greeting and "What you start watching will wait for you here"; the ornament stands in the window, always the same (way 2, `uDu`: there is no title to compute it from); and the table holds five tiles: Live TV, Movies, Series, Accounts and Settings, without a heading. They are controls of words: filled with linen under the remote, not larger; the icon over its word, centred, so that the fifth, cut by the TV's edge, shows no half icon. On the phone and the Fold the window keeps its place with the ornament and that line in it, and the tiles are Live TV on the full width, then the others two by two: under the window on the phone; on the Fold on the second page, from the height of the window's top. As soon as any row exists, a single favourite channel included, they are gone, since the sections are always in sight.
4. **The expiry banner is one line,** a pill with its icon: "“‹nickname›” ends in 5 h 12 min". **It shows under 6 h and once expired, on every device;** before that the phone and the Fold have the mark on the accounts button alone (§4.4). On the TV it stands between the top line and the title (y 128), with the first row only, focusable (y 156, on the table, while the TV's Home still stands on the plain stage: until `UI-14`'s TV half): `surface-1`, 64 high, its icon in `warning` (`danger` under 1 h and once expired), never filled at rest; while the remote is on it the wall keeps the last card's words. On the laptop, the same pill at y 78, 34 high. On the phone and the Fold, under the greeting, 48 high, 14/20, with a chevron; a long nickname is shortened first. OK or a tap opens a sheet with what the banner's buttons did: **Replace**, **Receive from my phone**, **Switch account**, **Not now** (hides it for that account until the next start, or until the 1 h mark, US-09 AC4). The words and the actions are those of today's banner, one press or tap further, and the row under it doesn't move (§11). One line at a time, the most urgent; the next one takes its place. Whose expiry shows is decided by the rules below.
5. **"Update available"** uses the same line, after any expiry. Its sheet has **Reload now** and **Not now**.

**Without a picture:** §2.14's order. An episode uses its series' backdrop; the ornament never stands on Home if a poster exists.

| English | Français |
|---|---|
| Continue | Continuer |
| On now · Tonight | En ce moment · Ce soir |
| Season 2, episode 4, ends at 21:32 | Saison 2, épisode 4, fin à 21:32 |
| What you start watching will wait for you here | Ce que vous commencez vous attendra ici |
| “‹nickname›” ends in ‹5 h 12 min› | « ‹nickname› » se termine dans ‹5 h 12 min› |
| Not now | Pas maintenant |

```text
┌─ TV · Home ──────────────────────────────────────────────────────────────────────────────────────┐
│ ∩  Home   Live TV   Movies   Series   Settings   ⚇               .-─────────────────-.   21:14   │
│ .   ●                                                         .-´                      `-.       │
│                                                              /                            \      │
│  Series                                                     │                              │     │
│  Title                                                      │      {backdrop, arch}        │     │
│  Season 2, episode 4, ends at 21:32                         │                              │     │
│                                                             │                              │     │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  Continue                                                                            Tonight ⌄   │
│  ╔══════════════════╗  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌────   │
│  ║                  ║  │                  │  │                  │  │                  │  │       │
│  ║ ▓▓▓▓▓▓▓▓●░░░░░░  ║  │ ▓▓▓▓▓▓●░░░░░░░░  │  │ ▓▓▓●░░░░░░░░░░░  │  │                  │  │       │
│  ╚══════════════════╝  └──────────────────┘  └──────────────────┘  └──────────────────┘  └────   │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · Home, one Down later: the evening ─────────────────────────────────────────────────────────┐
│ ∩  Home   Live TV   Movies   Series   Settings   ⚇                                .-────-.       │
│ .   ●                                                                            /        \      │
│  The Match, live                                                                │  {logo}  │     │
│  Football, ends at 22:00                                                        │          │     │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  Tonight        21:14          21:30                    22:00                     22:30          │
│                   ●                                                                              │
│  {logo}  │ The evening news  ┃        │  21:30  The interview                                    │
│  {logo}  ║ The Match, live   ┃                         ║  22:00  After the match                 │
│  {logo}  │ A film title      ┃                                                                   │
│  {logo}  │ Studio Show       ┃                 │  21:45  Late Edition                            │
│  {logo}    Channel E                     (no programme: its name, and OK plays it)               │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Rules**
- Rows draw only from saved library details (name, poster, duration), so Home needs no category request (US-16 AC4). With one saved account, or one account chosen (§4.4), only items from that account's provider host appear; under **All accounts**, every taking-part account's (below). Only items from categories that are shown appear (US-63 AC8): untick a category and its items leave Home; tick it again and they come back.
- Cards carry language chips at the top-start corner, all of them, because Home mixes categories (§4.18).
- Card labels (touch and desktop): the name, and one fact, "ends at 21:32" for something begun, "S2 E5" for the next episode. On TV the wall says them. The accessible name says it all: on TV "The Long Film Title, 32 minutes left", elsewhere the name and what stands under it, an episode's place included.
- OK on a Continue watching card **resumes playback directly** (US-40). OK on an Up next card plays the episode from the series' main-button rule (US-34). OK on a favourite film or series opens its detail page.
- **TV:** one row at a time stands on the table; the focus stays in the row's first visible slot while the row scrolls (anchored scrolling, §5.3).
- Removing an item from Continue watching (US-40 AC4): the card's ⋯ on touch and on the desktop, with the long press as the shortcut on touch; on the TV the item's detail page (**More**), or OK held on its card (§6.3).
- **See the series** (`US-34b`), on every card of an episode, begun or next: the series' page, on the season and the episode watched last (§4.9).
- **A row of a smart category** (`US-64`, a proposal of its design, not built; `UI-14` leaves it the place): at the foot, after the favourites, one by default (recent films in the household's first language), two at most. It is asked of the home server once Home can be used, never waited for, and isn't there without an answer: nothing moves under the focus, and the first start keeps its tiles. Its name says the kind: "Top-rated films" (« Films les mieux notés »), "Top-rated series" (« Séries les mieux notées »), "Films dubbed into Arabic" (« Films doublés en arabe »), "Series dubbed into Arabic" (« Séries doublées en arabe »).

**Under All accounts** (two or more saved accounts, two or more taking part; US-69, [ADR-0020](adr/0020-several-accounts-together.md) §10)
- **The same rows, from every taking-part library:** Continue (one list by date, 20 cards at most in all), the favourite channels' evening, Favourite films, Favourite series. Two accounts on one server share one library, so their records show once. **With `US-71`** (OD-24, §4.7) a film, a series and an episode show once whichever accounts have them, from the newest record (the next episode is the one after the episode played last, in its account), and the two points below about them (a second card, removing from one server's library only) end: the star and the removal are the title's. A favourite opens the copy that its card opens in the grid.
- **Favourite channels** merge like grouped Live TV's Favourites entry (§4.6): one tile per channel, even when two accounts have it; OK plays its first source. **Favourite films and series** don't merge before `US-71`: two servers' records of one film are two cards. When one row shows the same title from two accounts (a film, a series, an episode's series, or a channel whose sources didn't merge), each of those cards names its account on the line under its title ("Backup"), so the two can be told apart; two cards of one account don't.
- **Every card's accessible name ends with its account** ("…, from Backup"), and its detail page names it in the meta line (§4.8). A card opens or plays from the account in use when the record's server is its own; else from the first taking-part account, in the saved order, on that server.
- **Watched ticks, bars and removal** stay per server: removing a card from Continue watching removes it from that server's library only.
- **When the view, the account in use or who takes part changes,** the rows change in place: the cards of an account that expired leave and the focus goes to the next card, never to nothing; an account that comes back brings its cards back. A row being read keeps the cards on screen until the new ones are in. **With one account left and the account in use expired** (`CMP-08`) Home is the one's that is left: its rows, and a card plays and keeps its minute there. What the expired one holds stays stored, and comes back with it.
- **The expiry line** (one at a time, most urgent first): the account in use's when it **has expired** (US-07 AC3), and the **soonest-expiring taking-part account under 6 h**. Each names its account and offers **Replace** for it; no **Switch account**, because the other accounts already show. An account that has expired and isn't the account in use simply leaves All accounts; the chooser marks it (§4.4).
- **Nothing to wait for:** Home warms each taking-part account's live categories in the background, so grouped Live TV opens on cached data. Nothing on Home shows it.
- **One account chosen:** Home exactly as above (that account's library and banners).

| Where | English | Français |
|---|---|---|
| The expiry line's sheet, under 6 h (All accounts) | “‹nickname›” expires in ‹5 h 12 min›. | « ‹nickname› » expire dans ‹5 h 12 min›. |
| The same, the account in use has expired (All accounts) | “‹nickname›” has expired. Its channels and films are left out until you replace its details. | « ‹nickname› » a expiré. Ses chaînes et ses films sont exclus jusqu'à ce que vous remplaciez ses identifiants. |
| Its first key | Replace | Remplacer |
| A card's accessible name, end | …, from ‹nickname› | …, depuis ‹nickname› |

### 4.6 Live TV (S10)
**Purpose:** find a channel fast and start it with one press (US-19, US-25).

**The look** (OD-22)
- **TV.** The wall: what is on the focused channel (`type-wall-2`), one line ("Football, ends at 22:00. Next, After the match"), the channel's plate in the small window. The table (376): the categories at the start, the channels beside them; the open category has its dot. **The third column is gone: the wall says what it said.** Without a programme the wall shows the channel's name and its category. The number of channels stands after the category's name on the wall while the category list has the focus; while a category loads the wall's line says so in its place, after half a second, and the window keeps the last plate.
  - **OK** on a channel plays it. **Left** goes to the categories, which select on focus after 350 ms. **Right** opens the channel's side sheet (J6), headed by its plate and its name alone, since what is on is the evening's first line: **Add to favourites** (focused, so a favourite is still 2 presses, US-25; **Remove from favourites** when it is one); the channel's evening (§2.17), which takes no focus, so Down goes on to the sources; **Sources**, when there are two or more: a heading over one row per account, the first "‹nickname› (plays first)". OK on a row plays the channel from that account. With a third source the sheet scrolls. On the TV the star in a row is a mark, not a control any more (on touch it still is one). **Back** as §5.2; it closes the sheet first.
- **Fold open.** The title's line across both pages, with the accounts button and ⋯ (§4.4). Two pages: the categories as a list on the first (the open one is a key), the channels on the second, in the phone's rows with their star. The table: tabs, then **Resume** and the last channel's plate, as on Home. (`UI-17`: nothing stands there yet; the two pieces are Home's, `UI-14`.)
- **Phone.** The title's line: the category's name, the accounts button (§4.4), ⋯ (the category's sheet). Then the channels' rows of §2.16; the slot holds the category chips, and at their end the key that opens the full list with its filter field (v2's sheet, for providers with hundreds of categories). A tap plays; **a tap on the star at the row's end adds or removes the favourite.** A long press opens the channel's sheet, the same as the player's ⋯: the favourite, **Sources** as one row that names them and opens their list, then the evening, last because its length isn't known.
- **Laptop.** The TV's two columns; the star and ⋯ show on hover and on keyboard focus, and are buttons there. The channel's sheet comes from the window's inline-end edge when it has an evening; without a guide it is short and opens beside its row (§2.16). The wall also follows the mouse once it rests on a row for 150 ms. While a category loads the wall's line says so, in place of the count. Under 800 px wide the categories are one button over the list, which opens the phone's full list.

```text
┌─ TV · Live TV (the look) ────────────────────────────────────────────────────────────────────────┐
│ ∩  Home   Live TV   Movies   Series   Settings   ⚇                                .-────-.       │
│ .           ●                                                                    /        \      │
│  The Match, live                                                                │  {logo}  │     │
│  Football, ends at 22:00. Next, After the match                                 │          │     │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│    Favourites     {logo}  10  Channel A        The evening news                ★   ends 21:30    │
│  ● Sports       ╔═════════════════════════════════════════════════════════════════════════════╗  │
│    News         ║ {logo}  11  Channel B        The Match, live               ★   ends 22:00 › ║  │
│    Kids         ╚═════════════════════════════════════════════════════════════════════════════╝  │
│    Films          {logo}  12  Channel C        Studio Show                         ends 21:55    │
│    Music          {logo}  14  Channel D                                                          │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**The categories:** Favourites first when not empty, then the provider's order minus the categories that aren't shown (US-63) and adult ones (US-49).

**Salon's own categories** (US-72, [ADR-0024](adr/0024-salon-categories.md), OD-30) are what the rail shows first, with two or more saved accounts, on every device. Favourites, then "Arabic · General", "Arabic · Sport" and so on, the household's languages in its own order, then the others, and the adult entry last when it may show. The very first opening lands on the first one, not on Favourites. **Under the Arabic entry that is open, its countries are rows set in** ("Egypt"), each a filter: over the channels it is said whole, "Arabic · General · Egypt". **The last row, "Provider’s categories", opens the provider's list, whose first row, "Salon’s categories", leads back;** in the rail, and on the phone's chips, that last row says **"From the provider"** ("Du fournisseur"), because its whole name has no room there: the wall and a screen reader say it whole. Both open on OK or a tap, never on focus alone, the focus goes into the new list's channels, and each list keeps its place while the app is open. What has come is shown at once: entries that come later take their places without moving the channels or the chips on the screen, and the rail scrolls so that the open entry stays where it was, a short one with room at its foot. "5,200 channels and more" stands while part of an entry isn't there, and one line each at the foot says how many lists are read, who didn't answer, whose list is too big and who isn't all here yet, naming two accounts and counting the others. **Nobody is stuck in a rail without rows:** one that failed, is empty or has been silent for 8 s ("No answer yet. Salon keeps asking.", with **Try again**) has the way to the other list under its words. **Under the mouse or a finger the rail adds no row:** late entries come once it has left, or with the entry that opens; the focus holds them too, until every account has had its time. **On the TV** the countries come when the open entry opens and leave when another does, and the remote stays on the entry it is on; Right on "Provider’s categories" goes into the channels that are there, and the wall says that OK opens it. **Hide this category** on one of these entries takes it off the list and nothing else: "Arabic · Sport is off the list. Its channels stay in the search and in the provider’s categories. Settings → Content brings it back." A country, the row to the other list and the last entry left have no Hide.

**The rail says each language once** (US-72, PR 7): small, with a line after it, over the name of its first entry and inside that entry's own row; the rows then say the theme alone ("Sport"). So a heading is never a stop, and nothing between two rows can move. A line alone stands where the languages end. A screen reader still hears "Arabic · Sport", and so say the phone's chips, the page's title and the search in the sheet of categories, whose rows have no neighbour. Movies and Series have the same headings. **With a finger or the mouse the heading is a key** (a small chevron beside it): it opens the same languages, in the rail's place or in the phone's sheet of categories, where a language is gone to and nothing opens yet. It is no stop for the keys, which have Left. **A number at the row's end** says how many channels an entry has, only once the entry has been read whole on this device in this visit of the app: it costs no request, stands in the row's own room and goes when the entry's lists change. **Left on the rail, on the TV and with the laptop's keys, puts the languages in its place** (from two on), in Live TV, Movies and Series alike: Down chooses, Right or OK opens the same theme in that language, else its first entry; Back, or Up from the first one, closes it. A held Left stops at the rail. **"Others"** has its lists under it, set in, by the provider's own names, from two on; each opens that list alone. A list that names a country is in that country's row and not there again. Eight stand there at most, then one row, **Show all (31)**, on OK or a tap: the rest comes in its place, asks nobody anything, and folds again once another entry opens.

**Smart categories** (`US-64`, a proposal of its design, not built; `UI-15` leaves them the place): between Favourites and the provider's categories, those that are there without a setting first, then the household's own. A small sign stands before the name ("Smart category" in the accessible name); the row, the grid and the focus are a category's. The very first opening still lands on the provider's first category. The wall says the filter in words; there is no Sort and no From, the title added last comes first. ⋯ has **Hide**, **Show on Home**, and off the TV **Change** and **Delete**. "New smart category" ends the list on the phone, the tablet and the laptop, never on the TV. At the foot of the grid, one line names an account that can't answer yet (§4.10's sentences). Without the companion there are none. Reasons: [`smart/DESIGN.md`](../packages/core/src/app/smart/DESIGN.md) §6, §7, §9.

| Name | English | Français |
|---|---|---|
| Films, 8 and more | Top rated | Les mieux notés |
| Films in the household's first language, 7 and more, last 3 years | Recent films in French / in Arabic / in English | Films récents en français / en arabe / en anglais |
| Films dubbed into Arabic | Dubbed into Arabic | Doublés en arabe |
| Series, 8 and more | Top rated | Les mieux notées |
| Series dubbed into Arabic | Dubbed into Arabic | Doublées en arabe |
| The filter in words | In French, 7 and more, since 2023 | En français, 7 et plus, depuis 2023 |
| The accessible name | ‹name›, smart category | ‹name›, catégorie intelligente |
| The last entry (not on the TV) | New smart category | Nouvelle catégorie intelligente |

**Rules**
- **The focus starts in the channel list**, on the remembered channel or the first channel of the selected category. People come here to watch, not to pick a category.
- The rail selects on focus after a 350 ms pause (UX-7); on the TV once the key is up, at the remote's own pace (§5.3 rule 5). Cached categories appear at once and refresh in the background (US-19 AC1).
- Channel row: §2.16; the programme and its end when `EPG-01` works. OK on the row plays the channel. **Right on a row opens its side sheet, favourite first** (2 presses, US-25 AC1).
- **No language chips on channels:** in live TV the category already says the language (§4.18).
- **The wall is not focusable.** It mirrors the focused row: what is on and its end, what follows (when EPG data exists), the logo. No video preview (UX-11).
- EPG requests only for the visible rows and at most 2 at a time (US-23 AC4). When there's no EPG, the programme lines are simply absent (US-23 AC3).
- Phone: the categories are chips in the slot; the key at their end opens a full-height sheet with the category list and a filter field, because providers can have hundreds of categories. Tapping a channel opens the live player (§4.11.4).

**Grouped Live TV** (US-67, [ADR-0020](adr/0020-several-accounts-together.md) §4). It shows when the view is **All accounts** (§4.4), **Live TV from every account** is on (§4.12, the default) and two or more accounts take part. The layout stays the one above; what changes:
- **The rail:** one entry per category across the accounts, by the category key of [ADR-0020](adr/0020-several-accounts-together.md) §2.1 (the same language tags and the same topic words): "FR | Sports", "fr - SPORTS" and "French Sports" become one entry; "Sports" and "Sports HD" stay apart, and so do "Sports" and "FR | Sports" (an untagged category matches only an untagged one). The entry's name is its first member's, the account in use's when it has one. Order: **★ Favourites** (every taking-part account's favourite channels), then the entries the account in use has, in its order, then the others, account by account in the saved order. No account names on the rail.
- **The count** adds how many accounts the entry spans, when more than one: "Sports · 124 channels · 2 accounts" (on the wall while the categories have the focus; under the title on the phone).
- **Rows:** one row per channel, even when two accounts have it. A row shows its first source's number, logo and name (the account in use's first); a row with more than one source shows the `sources` icon with "2" before its star, and its accessible name ends "…, also on Backup".
- **The channel's side sheet** lists **Sources**, in the order they play: the first marked "(plays first)". Now/next comes from the first source's account. **A favourite's sheet** (Live TV's Favourites, Home's evening, the player's list) starts with the accounts where it is one and looks for the channel in the others once it opens, as a failed channel does (ADR-0020 §2.4): the heading says "Sources · looking in your other accounts…", what is found joins at the end, and with nothing found it says so. Nothing is asked before, and closing the sheet stops it. A copy in a list of another name isn't found.
- **OK plays the first source;** CH± walks the entry's rows, whichever account they come from, and the player's source line names the account playing (§4.11.3). If the row fails, its other sources are the offers at once (§4.11.7), with no search.
- **Add to favourites** (Right, then OK) adds the first source's favourite; on a favourite row it clears the favourite on every source.
- **An account that didn't answer** or whose category is too big is left out of the entry; a quiet line at the list's foot says so, one per account, and the other accounts' channels show.
- **⋯ Category options → Hide this category** hides it on every account that has it. Showing it again is in Settings → Content languages, which gains an account chooser (§4.17).
- **Not grouped under All accounts** (the setting off, or only one account taking part): the account in use's Live TV as today, with **From “‹nickname›”** at the end of the wall's line so nobody wonders where the other channels went. When the account in use has expired and one other is left, it is that one's Live TV, whatever the setting (`CMP-08`). **One account chosen:** that account's Live TV, exactly as above, with no line.

| Where | English | Français |
|---|---|---|
| The count, an entry across accounts | Sports · 124 channels · 2 accounts | Sports · 124 chaînes · 2 comptes |
| The same on the phone (short; the accessible name stays the long one) | 124 channels · 2 acc. | 124 chaînes · 2 cptes |
| A row with more than one source | 2 sources | 2 sources |
| A row's accessible name, end | …, also on ‹nickname› | …, aussi sur ‹nickname› |
| The channel's sheet | Sources · ‹nickname› (plays first) · ‹nickname› | Sources · ‹nickname› (lue en premier) · ‹nickname› |
| A favourite's sheet, over its sources | Sources · looking in your other accounts… / Source · not found in your other accounts | Sources · recherche dans vos autres comptes… / Source · introuvable dans vos autres comptes |
| The channel's evening, its heading: from 18:00 · before | Tonight · Today | Ce soir · Aujourd’hui |
| List foot, while an account is awaited | Loading the other accounts… | Chargement des autres comptes… |
| The same after ten seconds, in Movies and Series (`US-71`, §4.7) | Still waiting for: ‹nickname› (two named at most, then “and 3 others”) | Toujours en attente : ‹nickname› (deux au plus, puis « et 3 autres ») |
| List foot, an account that failed | “‹nickname›” didn't answer. | « ‹nickname› » n'a pas répondu. |
| List foot, a category too big | “‹nickname›”: this category is too big for this device. | « ‹nickname› » : cette catégorie est trop volumineuse pour cet appareil. |
| Not grouped (All accounts, the setting off) | From “‹nickname›” | Depuis « ‹nickname› » |

### 4.7 Movies and Series browse (S11)
**Purpose:** browse 71,000 films and 8,500 series one category at a time without freezing (US-26, US-32, US-55, US-56). Movies and Series share one template.

**The look** (OD-22)
- **TV.** The wall is short: the focused title (`type-wall-2`, one line), then on the same line its year, its length and rating **when the list has them**, and its language chips. The table (270): the categories, and the grid of six posters without words under them; the next row shows its top at the foot of the screen. No window: the grid is the picture.
  - **OK** opens the page. **Left** from the first column goes to the categories. **There is no toolbar:** From, Sort and Hide are in the accounts' side sheet, second group (§4.4; J3), so **Up** from the first row reaches the sections. The number of films is in the position pill ("412 of 640 and more" while an entry of Salon's own isn't whole), and on the wall when the remote is on the categories or the sections; **on the phone and the Fold it heads the ⋯ sheet** ("Action, 1,240 films"), and on the laptop it stands beside the title.
  - **A category remembers its place** and Movies its category, also when Salon was closed (J10): one arrives in the grid.
  - While a key is held the position pill shows, and the wall's words follow only when the key is released.
- **Fold open.** The title's line as in Live TV; the grid in 4 to 6 columns across both pages (posters may lie on the gutter), title and year under each; the table: tabs, then the open category's name as a key that opens the list of categories.
- **Phone.** The title's line: the category's name, the accounts button (§4.4), ⋯ (From, Sort, Hide this category); three posters a row, **each with its title and its year under it,** in two lines (§2.16); the chips in the slot, as Live TV.
- **Laptop.** The TV's two columns with the table at 168: the category and its number of films beside it, then **From: ‹nickname› ▾**, **Sort: Recently added ▾** and ⋯ as keys at the end of that line; title and year under the posters, on one line.

```text
┌─ TV · Movies (the look) ─────────────────────────────────────────────────────────────────────────┐
│ ∩  Home   Live TV   Movies   Series   Settings   ⚇                                       21:14   │
│ .                     ●                                                                          │
│  The Long Film Title   2019  [FR] [Sub]                                                          │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│    Favourites     ┌────────┐ ┌────────┐ ╔════════╗ ┌────────┐ ┌────────┐ ┌────────┐              │
│    New            │        │ │        │ ║        ║ │        │ │        │ │        │              │
│  ● Action         │{poster}│ │{poster}│ ║{poster}║ │{poster}│ │{orn.}  │ │{poster}│              │
│    Comedy         │        │ │ ▓▓●░░  │ ║        ║ │        │ │ A title│ │      ✓ │              │
│    Drama          └────────┘ └────────┘ ╚════════╝ └────────┘ └────────┘ └────────┘              │
│    Family         ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐              │
│    Documentary    │        │ │        │ │        │ │        │ │        │ │        │              │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**The categories:** Favourites first when not empty, then the provider's order minus the categories that aren't shown (US-63) and adult ones (US-49).

*(Once the home server knows where each title was made, §4.7.1's rail takes the place of the next block's.)*

**Salon's own categories** (US-72, [ADR-0024](adr/0024-salon-categories.md)) are what the rail shows first here too, with two or more saved accounts, on every device, by Live TV's rules (§4.6): the way to the provider's list and back, the countries set in under the open Arabic entry, the rail without rows, what waits under a finger, and **Hide this category**. What is their own:
- **Films begin with the last three years** ("Films 2026", "Films 2025", "Films 2024") and "Top rated", then a language's entries ("Arabic · Action"). Series have no years.
- **The genres stand under a year** while it, or one of them, is open, set in as the countries are: "Action", "Comedy". They are those that the home server finds in that year, from two on, and come a moment after the year's first films: or later, when the home server is slow: the films never wait for them. Only the rows below the open one move, and the focus stays. They wait while a finger or the mouse is on the rail (but in the first second) and while the focus is on another row. Over the films the name is whole: "Films 2026 · Action". Each is a question to the home server alone, so without it there are none, and one that is open says what is missing. One without a film says "Nothing here for now."
- **One card for each title,** whichever accounts have it; it opens the page of the account in use when that one has it. There is no From.
- **The cards come as one goes down,** at the end: none that is there moves. Until the entry is whole the count is "240 films and more" and there is **no Sort**, which would put a part in order and move the cards with each list. Then Sort is there, first in "Salon’s order"; it holds for the entry that is open.
- **An entry without a film says so:** "No films from 2024 yet.", "Nothing here for now." While something may still come it loads.
- **An entry that only the home server can make** says what is missing when it doesn't answer: "Couldn’t load Top rated. Your home server doesn’t answer, and it alone can make this list. The others still work." with **Try again**. The others work without it.
- **The lines under the grid** are Live TV's ("Lists read: 2 of 9", who didn't answer). On the TV they stand over the lowest posters.

**Rules**
- **The focus starts in the grid,** at the place it was left, in the category opened last, kept after Salon was closed (J10, §5.5). The very first time it is the first category's grid. It starts on the rail only when that grid has nothing to focus (empty, failed).
- The rail selects on focus after a 350 ms pause; on the TV once the key is up: 300 ms after a lone press, one and a half times the remote's own pace while it steps on, 1 s at most (§5.3 rule 5). Right or OK moves into the grid.
- **Toolbar** (the laptop only; its keys are the second group of the accounts' side sheet on the TV, and the rows of ⋯ on touch): "Action · 1,240 films" · **Sort ▾** (Provider order, Recently added, A–Z, Rating; remembered per device, US-26 AC3) · **⋯ Category options** (Hide this category). No **Filter ▾** (`MOV-03`): filters are the smart categories above; §4.7.1's rail has its own.
- **The wall is the focus info line (TV):** the focused poster's full clean title, year, rating, **all its language chips** and badge, so long and right-to-left titles are always readable in full somewhere (US-26 AC2). On the TV there is no title and no year under the posters; everywhere else both are (§2.16).
- Card overlays: **language chips at the top-start corner** (at most two; chips the whole category shares are left off, §4.18), watched tick or thread at the bottom, playability badge at the top end ("MKV" with "Plays in VLC" on the iPhone, US-28). Nothing else on the art.
- **Back from deep in the grid** jumps to the first row; a second Back leaves (US-12 AC5, v0.1).
- **Fast scrolling** (`NAV-06` lite, **v0.2**): while Up or Down is held on the TV, the focus speeds up, and the **position pill** at the grid's top end says where it is ("1,240 of 5,000", §5.3 rule 5).
- Category loading: cached → instant; not cached → skeleton grid at once, "Loading Action…" after 500 ms (off the TV over the skeletons, so it takes no room and the posters come in their place; on the laptop beside the title, where the count goes), and an error panel inside the grid area if it fails (§4.14). The rail stays usable the whole time.
- Phone: a 3-column grid with two lines for the title and its year; categories in the slot, Sort and the rest in ⋯.

**Under All accounts** (US-69, [ADR-0020](adr/0020-several-accounts-together.md) §11): **one rail across the accounts, one account's grid at a time.**
- **The rail** is grouped as grouped Live TV's (§4.6): one entry per category across the taking-part accounts; ★ Favourites first (every account's favourite films or series, not merged: two servers' records of one film are two cards); then the entries the account in use has, in its order; then the others, account by account in the saved order.
- **The grid shows one account's category:** the source the person chose, else the account in use's when it has the category, else the first account that does. The toolbar's count is that category's.
- **The source switch** ("From: ‹nickname› ▾") sits in the toolbar between the count and **Sort ▾** (on the phone: the first line of the ⋯ sheet) when the entry has **two or more sources**: two accounts have the category, or one account has it twice. A category hidden on its server is no source. OK opens a sheet listing the sources, the one shown checked and focused; a row reads "‹nickname›", or "‹nickname› · ‹category›" when one account has two categories whose names fold the same ("Action" and "ACTION"; "Action HD" is another entry, [ADR-0020](adr/0020-several-accounts-together.md) §2.1). Choosing another drops the grid and loads that one category, skeleton first (§4.15), through the same size guard: one account's category in memory at a time, as with one account. The focus stays on the switch. **In the look** the switch is the row **From** of the accounts' side sheet on the TV (J3) and of the ⋯ sheet on touch, and stays a key on the laptop, where Down enters the new grid and Up from the grid's first row reaches it.
- **On the laptop, when the line runs short,** only the category's and the account's names are cut, sharing what is left (a short name leaves its room to the other); the count, **Sort ▾** and **⋯** stay whole. A window under 1,280 px wide has two lines, for every category, so the grid stays in place along the rail: the title and its count, then the three keys; Up from the grid's first row reaches the first of them. Under 800 px there is no room for two columns: the open category is a key over the grid, which opens the list.
- **With one source,** there is no switch. **Where the grid comes from is said on the screen itself only when it isn't the account in use, or when the source fails:** "From: ‹nickname›" in secondary words, not focusable, at the end of the wall's line on the TV (after the title's facts, or after the number of films), on one line under the title on touch, in the toolbar on the laptop. It comes and goes only together with the grid: with the posters, or with the failure that takes their place. So it never moves a grid that is already on screen.
- **Accounts still being read, or left out:** as in grouped Live TV (§4.6): the categories of the accounts that answered show after a second at most, the others join the end of the rail, and the grid's foot has the same quiet lines ("Loading the other accounts…", "“Backup” didn't answer."). Nothing on screen moves: the source shown stays the source shown, even when the account in use answers later (the entry's next visit has that one), unless it failed.
- **A source that fails:** the panel's title names it ("Couldn't load Action from “Backup”"), except where the error has a title of its own (§4.14.2: "Login refused"); the line above names it too, the panel's **Replace details** and **Check account** are that account's, and the switch stays usable. When no account's categories came, the panel is about the first one, with "From “‹nickname›”" above it (§4.6).
- **Cards open their account:** the detail page, the series page and the player read the account of the category shown; ticks and bars come from that account's library.
- **Remembered:** the source chosen, per entry, for the session (§5.5), until the view leaves All accounts. It stays chosen when the account in use changes meanwhile (**Use this account**, §4.4). The route names the one shown (`?acc=`, 03 §3.6), so Back comes back to it, and a reload does once a page load reads these routes (today every load opens Home, 03 §3.6).
- **Only one account taking part under All accounts** (the others have expired, or are out): Movies and Series are that one's, with **From “‹nickname›”** as Live TV has it (§4.6), and no source switch. *(Corrected 2027-01-02, `CMP-08`: it said "the account in use's".)* The one that is left isn't always the account in use, which is only the one chosen or added last: **when the account in use is the one that has expired, it is left out like any other.** §4.7.1's rail, the place of the remote and the filters stay when it expires, and when it comes back.
- **One account chosen:** Movies and Series exactly as above, with no source switch and no such line.

| Where | English | Français |
|---|---|---|
| The source switch | From: ‹nickname› ▾ | Depuis : ‹nickname› ▾ |
| The sort key (laptop) | Sort: Recently added ▾ | Tri : Ajouts récents ▾ |
| The source switch's accessible name | Source: ‹nickname›. ‹2› sources for this category. | Source : ‹nickname›. ‹2› sources pour cette catégorie. |
| Its list's title | Show this category from | Afficher cette catégorie depuis |
| A row, two categories whose names fold the same | ‹nickname› · ‹category› | ‹nickname› · ‹category› |
| Loading an account's category | Loading Action from “‹nickname›”… | Chargement de Action depuis « ‹nickname› »… |
| The same on the TV's wall, beside the category's name | Loading… · Loading from “‹nickname›”… | Chargement… · Chargement depuis « ‹nickname› »… |
| It failed | Couldn't load Action from “‹nickname›” | Impossible de charger Action depuis « ‹nickname› » |
| One source, another account's | From: ‹nickname› | Depuis : ‹nickname› |

**One card per film and per series** (`US-71`, OD-24 and the owner's five choices of OD-25, v0.2; built for the grids, on every device: [brief](briefs/US-71.md). The block above still stands for an account that couldn't be joined). Every account's films of a category are in one grid, each film once, whichever accounts have it; so for series. The rules: [`cards/DESIGN.md`](../packages/core/src/app/sources/cards/DESIGN.md).
- **The poster** is the account in use's when it has the film, else the first account's that does, and it stays: another account's copy that joins later changes no picture and no title. The chips are the languages of all the copies, two at most on the poster, all of them on the wall. The tick, the thread and the star are the title's, from any copy. No account is named, on the wall either.
- **The grid grows.** The account in use's films show first, the others join, and the count and the position pill follow; "Loading the other accounts…" stays at the grid's foot meanwhile. **Nothing on screen moves.** Provider order adds at the end. In another order, a film whose place is above what is on screen waits until the grid is back at its first row, or the focus has left it. Nothing says that films wait. **An account still awaited after ten seconds** (a server that takes the call and never answers) is named there, "Still waiting for: Backup", and **From** has it, so its own list can be tried; when its films come they join as usual and both go.
- **From** goes, on every device. It comes back only when an account couldn't be joined (too many films to hold, its list failed, or it is still awaited after ten seconds): its first row is the accounts that are together, then one row per account that isn't, whose own grid opens. The foot says why.
- **OK** opens the copy last begun, one chosen in Sources included, else one in the household's first language, else the account in use's, whatever its language, else one in the household's next languages. When one account has it twice in one language, the one named 4K is tried first (OD-26); if it doesn't start, the other follows (§4.11.7). Its page names the account, as today, and **Sources** has the others (§4.8).
- **Favourites** in the rail shows a title once.
- **Hide this category** and what it hides don't change.

| Where | English | Français |
|---|---|---|
| From's first row, the accounts together | Together: ‹nickname›, ‹nickname› | Ensemble : ‹nickname›, ‹nickname› |
| Grid foot, an account with too many films | “‹nickname›” has too many films here to show with the others. Choose it in From. | « ‹nickname› » a trop de films ici pour les montrer avec les autres. Choisissez-le dans Depuis. |
| The same, series | “‹nickname›” has too many series here to show with the others. Choose it in From. | « ‹nickname› » a trop de séries ici pour les montrer avec les autres. Choisissez-le dans Depuis. |

#### 4.7.1 Films and series by language and by year
*(new 2027-01-01, `UI-22`; US-74, OD-34 point 4, [ADR-0024](adr/0024-salon-categories.md) §1.1 to §1.3, §2, §6.1. Built in three parts: the TV's rail, its filters, then touch and the laptop, 2027-01-02.)*

**When.** This rail takes the place of US-72's in Movies and in Series once the home server says `features.titleOrigins` and the index of one account is sorted. **With a single saved account too,** where US-72's rail needs two: a film's language doesn't depend on how many accounts there are. Live TV keeps its own (§4.6). The grid, the wall, the cards and the sheets are those of §4.7.

**The idea: three questions, three places.** *Which language?* is **Left.** *Which year?* is **Up and Down.** *Comedy, well rated, in French?* is **one sheet.** Nothing stands between the grid and the sections, so J3 and US-07's four presses hold.

Pictures: [the years, two filters on](design/tv-films-years.webp) · [the languages](design/tv-films-languages.webp) · [the filters](design/tv-films-filters.webp) · on the phone [the years](design/phone-films-years.webp) and [the filters](design/phone-films-filters.webp).

```text
1. The TV, the years: the remote on the open one, two filters on (▼ is the sign of the filters)
│  Arabic · 2026   Comedy, rated 7+ · 38 films                                                     │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│    Favourites     ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐              │
│    Top 500        │        │ │        │ │        │ │        │ │        │ │        │              │
│  ▼ Comedy +1      │{poster}│ │{poster}│ │{poster}│ │{poster}│ │{orn.}  │ │{poster}│              │
│  Arabic ───────   │        │ │        │ │        │ │        │ │        │ │        │              │
│    All years      └────────┘ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘              │
│    Best rated     ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐              │
│    2027           │        │ │        │ │        │ │        │ │        │ │        │              │
│ ╔═══════════════╗ │{poster}│ │{poster}│ │{poster}│ │{poster}│ │{poster}│ │{poster}│              │
│ ║● 2026         ║ │        │ │        │ │        │ │        │ │        │ │        │              │
│ ║  Comedy +1    ║ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘              │
│ ╚═══════════════╝ below: 2025 … 2020, 2010–2019, 2000–2009, … Before 1950, Year not known,       │
│    2025           then Ramadan, Collections, 4K, …, and last From the provider                   │

2. Left: the languages, in the rail's place           3. OK on Filters: the sheet
│    All languages      │                             │ Filters                                    │
│  ● Arabic           ⌄ │  the open language:         │ Clear the filters       only when one is on│
│   ╔═════════════════╗ │  OK unfolds its countries   │ Rating                          7 and more │
│   ║ Egypt           ║ │                             │ Available in                           All │
│   ╚═════════════════╝ │                             │ Genre                                      │
│     Tunisia           │                             │   All genres                               │
│     Gulf (Khaliji)    │                             │   Action                                   │
│     Syria and Lebanon │                             │ ╔════════════════════════════════════════╗ │
│    French             │                             │ ║ Comedy                               ✓ ║ │
│    English            │                             │ ╚════════════════════════════════════════╝ │
│    Turkish            │                             │   Drama                                    │
│    Asia               │                             │   Crime                                    │
│    below: India, Spanish, Other languages,          │   Horror                                   │
│    Subtitled, Dubbed into Arabic, Language not said │   Science fiction … Children, Documentaries│
```

**The rail,** from top to bottom:

| Row | What it holds |
|---|---|
| **Favourites** | As today, when there are some |
| **Top 500** | The best of all languages; the household's own filters (US-64) come after it |
| **Filters** | OK opens the sheet; never by focus alone. Its sign (`filter`) stands where the others have their dot |
| The language's heading | As today: small, inside the next row, no stop. In a country: "Arabic · Egypt" |
| **All years** | Everything in this language, the last added first: what is new. In the very first opening, the household's first language opens here |
| **Best rated** | The same order as the Top 500, in this language. "All languages" doesn't have it: the Top 500 is it |
| **2027 … 2020** | One row a year, from this year to 2020. A series is in the year it began |
| **2010–2019, 2000–2009 …** | One row a decade, down to 1950–1959; then **Before 1950** and **Year not known** |
| Ramadan, Platforms, Collections, 4K, Concerts, Sport, TV programmes | What no year and no genre says: the open language's lists of that name (US-72), under the names that those themes have on today's rail. Not in a country, and not while a filter is on, because a list's name is all that is known of them. Adult after them, when the household shows it |
| **From the provider** | Last, as today: the provider's categories. The rail has no room for their name in French, so it says this; the wall and a screen reader say the name |

- **A row without a title isn't there,** filters included. What the server sorts meanwhile changes the rail at its next opening.
- **The remote opens an entry by resting on it** (300 ms), Right or OK goes to the posters: §4.7's rules. Held Down runs through the years; the whole rail is 30 rows at most.
- **The wall,** while the remote is on the rail: the language, the country and the entry ("Arabic · Egypt · 1990–1999"), a part that says "all" left out; then the filters in words and the number of films.
- **When a number of films is shown,** here, in the pill and on the sheet's key, with one account as with several: it is always **the number of cards on this device, each title once,** never a number of the home server's. The server counts copies, account by account (ADR-0024 §6.1), and those are never added up nor shown. So "38 films" stands only when the entry is whole: every page of every account read and joined. Until then the wall says "120 films and more", the cards there so far, and nothing before the first ones; the key says "See the films". A year, a language or a filter never has a number beside it.
- No Hide on these rows. Sort stays in the accounts' sheet, for an entry that is whole; the Top 500 and Best rated have none.

**The languages** (Left on the rail; the remote comes on the open one):
- **Order:** All languages; Arabic, French and English in the household's order; Turkish, Asia, India, Spanish, Other languages; then Subtitled, Dubbed into Arabic, Language not said. One without a title isn't there.
- **Right or OK opens the language** and brings the remote back to the rail, **on the same year** when it has it, else on All years. Back, or Up from the first row, closes the list.
- **The countries stand in this list, under Arabic.** On the language that is open, Right goes back to the rail, as always; **OK, which has nothing else to do there, unfolds its countries** and puts the remote on the first. The chevron at the row's end and the wall say so ("OK: Egypt, Tunisia, Gulf, Syria, Lebanon": with "and" the line is too long). Right or OK opens one; Left folds them. While a country is open the list opens unfolded, on it, and Arabic is a row like the others.
- **A country has a rail of its own:** its years, its decades, its Best rated. So region, year and filters combine.
- In Subtitled and in Dubbed into Arabic the years are asked for when one opens it. The sheet has no "Available in" there: the entry takes its place, and one that was on comes back with the next language. Over the Top 500, which is of every language, it rules there too, and the row and the sheet say it.

**The filters:**
- **One sheet for three.** Rating (All, 7 and more, 8 and more) and Available in (All, then Arabic and French in the household's order) change on the spot with OK (J12), and the sheet stays; a language in which no title at all is left isn't offered. Genre is a list, eight, always the same and in the same order; choosing one closes the sheet. The remote arrives on the genre in use. Back closes too. On the TV, one genre at a time.
- **Closing puts the remote on the open entry,** whose films are the filtered ones, from the first. Closed without a choice, nothing has moved. From Favourites, which they don't rule, a choice opens the entry that was behind them.
- **One sees that a filter is on** in three places: the row Filters says it in place of its name ("Comedy", "Comedy +1"), lit and semibold; the open entry has it as a second line, inside the height that the row already has; the wall says all of them ("Comedy, rated 7+ · 38 films"), or, where the number of titles would be cut, what the row says ("Comedy +2 · 38 films"). With the remote on a poster the first two stay. The first row of a language has its two lines already: there the filter stands beside the language ("Arabic · Comedy +1"), or beside the country alone ("Egypt · Comedy +1"). No name of a filter is ever cut there: when it has no room, a number is said ("Arabic · 3 filters"), and a long name of a language gives way to it. Away from the sheet a rating is said "Rated 7+" ("7 and more" could be a number of films), and Available in "In Arabic"; a rating and a language without a genre are "2 filters" in the rail. With the remote on the row Filters, the wall says the open entry, which is what they rule.
- **Taking it off:** the same row, then **Clear the filters,** the sheet's first row, there when it opens with one on (it neither comes nor goes while the sheet is open: the rows would move under the remote). A held Up reaches it. An entry in which they leave nothing has the same key in the grid's place; both put the remote on the open entry.
- **They stay** when the year, the country or the language changes, and rule the Top 500 and all that stands under them; not Favourites, not Provider's categories. Movies and Series have their own. Leaving for a film, a channel or another section and coming back keeps them. They are forgotten when Salon is closed, and only then: nobody should find half a catalogue the next day and not know why.
- **When they change,** the rail is asked for once more. Until the answer it keeps its rows; then those without a title leave, and the row with the remote keeps its place on the screen.
- A long OK on a year opens that year, then the sheet: a shortcut (J13). UNVERIFIED, like every long OK.

**The Top 500.** At most 500 cards, each title once. **No number on the posters:** nothing but the chips, the thread and the tick stands on the art (§4.7), and a film's rank changes with the filters and the accounts. The wall says it, before the facts: "No. 12 · 1994, 1 h 50, 8.6" (the rating is the provider's, as today); the position pill says "12 of 500", or "12 of 200 and more" until the list is whole. Off the TV it stands before the title, under the poster: "12. The Long Film Title 1994"; a film without a poster has it on its plate, before its title; where the title is cut the place stays whole. It is the place in the list one sees. No score of the film database's is shown, only its order (ADR-0024 §9).

**What one sees when something is missing:**

| When | One sees |
|---|---|
| No account is sorted yet (the first pass takes a day), no home server, no key, an older one | The rail of today (US-72; with one account, the provider's categories), complete, without the row Filters. If this device had the years last time and the server doesn't answer, one line at the foot says so |
| One account is sorted, another isn't yet | This rail at once. The other's films stand where the names of their lists say; on **Year not known** and **Language not said** the wall adds, after the number of films, that the server still sorts. Its line has no room for more: the whole sentence stands in the grid's place, when nothing is there yet |
| An account without an index, or silent for 3 s | It joins by the names of its lists; the foot names it, as today |
| The server stops answering while the rail is open | The rail stays. An entry that isn't loaded says what is missing, with **Try again**. Favourites and Provider's categories work |
| The open entry has nothing with the filters just chosen | It stays until one leaves it, and says so, with the key **Clear the filters**, which has the focus when one goes Right |
| All years is longer than the grid can hold (2,000 cards) | The last line says that the rest is under each year |

**Off the TV, the same three questions:**
- **Phone.** The title is the language, or the country, and a key with a chevron: it opens the languages as a full-height sheet, the countries set in under Arabic and always visible, Provider's categories at its foot. Favourites and the Top 500 are of no language: the title then says them, and is still the key. A title too long for its line, beside the keys ("Autres langues"), takes two. **The slot is the time:** the filters' key, round, stays at the start; beside it the chips scroll in the rail's order, the open one in view; the key at the end opens the whole rail as a list, as today. **A filter that is on is a chip under the title,** with a cross: one tap takes it off. Over Favourites, which no filter rules, none is said, here and on the wider screens, and the sheet's key gives no number. The sheet has all the choices in sight, as chips, **several genres at once,** Clear in its title's line while one is on, and a key at its foot that closes it ("See the films", and "See the 38 films" once the entry is whole). The films change behind it. Where the choices go on under that key, held sideways, they fade into it until the last one is in sight.
- **Phone held sideways, Fold opened, tablet.** The title's key, then the filters' key on the same line, with its word ("Comedy +1"); the table's key names the open year and opens the rail as the 480 px sheet.
- **Laptop.** The rail of the TV, without the row Filters; its heading is the key to the languages, and so is Left; the countries are always visible there too, because a mouse has no second press for them. **Filters ▾** ("Comedy +1 ▾") stands before Sort and ⋯ at the end of the title's line; the same sheet, 420 px, with several genres.
- **Search, the favourites and Provider's categories** keep their places on every device.

```text
4. The phone: the years                       5. The phone: the filters
┌──────────────────────────────────────┐      ┌──────────────────────────────────────┐
│ Arabic ▾                     ⚇   ⋯   │      │ Filters                    Clear  ✕  │
│ ( Comedy ✕ ) ( Rated 7+ ✕ )          │      │ Rating                               │
│ ┌────────┐  ┌────────┐  ┌────────┐   │      │ ( All ) [✓ 7 and more] ( 8 and more )│
│ │{poster}│  │{poster}│  │{orn.}  │   │      │ Available in                         │
│ └────────┘  └────────┘  └────────┘   │      │ [✓ All] ( Arabic ) ( French )        │
│ Title 2026  Title 2026               │      │ Genre                                │
│╭────────────────────────────────────╮│      │ [✓ Comedy] ( Drama ) ( Action ) …    │
│ (▼)  2027  [ 2026 ]  2025  2024  20… │      │                                      │
│  Home    Live TV    Movies    Series │      │ [          See the 38 films        ] │
└──────────────────────────────────────┘      └──────────────────────────────────────┘
```

| Where | English | Français |
|---|---|---|
| The rail | Top 500 · Filters · All years · Best rated · Before 1950 · Year not known · From the provider | Top 500 · Filtres · Toutes les années · Les mieux notés (séries : Les mieux notées) · Avant 1950 · Année inconnue · Du fournisseur |
| The languages | All languages · Arabic · French · English · Turkish · Asia · India · Spanish · Other languages | Toutes les langues · Arabe · Français · Anglais · Turc · Asie · Inde · Espagnol · Autres langues |
| The last three | Subtitled · Dubbed into Arabic · Language not said | Sous-titré · Doublés en arabe (séries : Doublées en arabe) · Langue non indiquée |
| The countries | Egypt · Tunisia · Gulf (Khaliji) · Syria and Lebanon | Égypte · Tunisie · Golfe (khaliji) · Syrie et Liban |
| The wall, on the open language · on a country | OK: Egypt, Tunisia, Gulf, Syria, Lebanon · OK opens its years | OK : Égypte, Tunisie, Golfe, Syrie, Liban · OK ouvre ses années |
| The sheet | Filters · Clear the filters (phone: Clear) · Rating · Available in · Genre | Filtres · Effacer les filtres (téléphone : Effacer) · Note · Disponible en · Genre |
| Its values | All · 7 and more · 8 and more · Arabic · French · All genres | Toutes · 7 et plus · 8 et plus · Arabe · Français · Tous les genres |
| The genres | Action · Comedy · Drama · Crime · Horror · Science fiction · Children · Documentaries | Action · Comédie · Drame · Policier · Horreur · Science-fiction · Enfants · Documentaires |
| Filters that are on: the row · the wall · where a name has no room | Comedy +1 · Comedy, rated 7+, in Arabic · 1 filter, 3 filters | Comédie +1 · Comédie, note 7+, en arabe · 1 filtre, 3 filtres |
| The accessible name of the row and of the key · of the phone's chip · of the title's key | Filters: comedy, rated 7+ · Remove the filter comedy · Arabic · Languages | Filtres : comédie, note 7+ · Retirer le filtre comédie · Arabe · Langues |
| The sheet's key on touch, until the entry is whole · once it is | See the films · See the 38 films | Voir les films · Voir les 38 films |
| The number on the wall, the same two | 120 films and more · 38 films | 120 films et plus · 38 films |
| A place in the Top 500 | No. 12 | N° 12 |
| Still sorting: the wall | 7 films · still sorting | 7 films · tri en cours |
| Still sorting, nothing there yet: in the grid's place | Your home server is still sorting. These films will find their place in the coming days. | Le serveur de la maison trie encore. Ces films trouveront leur place dans les prochains jours. |
| The same, series | Your home server is still sorting. These series will find their place in the coming days. | Le serveur de la maison trie encore. Ces séries trouveront leur place dans les prochains jours. |
| The server is away, the rail of today (the foot) | Your home server doesn’t answer. The years come back with it. | Le serveur de la maison ne répond pas. Les années reviendront avec lui. |
| The server went away, an entry that isn't loaded | Couldn’t load Arabic · 2024. Your home server doesn’t answer, and it alone can make this list. | Impossible de charger Arabe · 2024. Le serveur de la maison ne répond pas, et lui seul peut faire cette liste. |
| Nothing with these filters | Nothing in Arabic · 2026 with these filters. | Rien dans Arabe · 2026 avec ces filtres. |
| The end of All years | The older ones are under their years. | Les plus anciens sont rangés par année (séries : Les plus anciennes sont rangées par année). |

**Why the years are on the rail.** Three ways were compared, and their presses counted: **A,** one line of years across the top of the wall (Left and Right), the languages on the rail; **B,** the years on the rail; **C,** a short rail of three years with "Earlier years" that opens. From the first poster, Arabic · 2027 open (Series for the third), to the first poster wanted; a held key counts for each row it passes:

| Wish | US-72's rail | A | **B** | C |
|---|---|---|---|---|
| A recent Arabic film | 0, with foreign films among them | 0 | **0** | 0 |
| An Egyptian film of the 1990s | not possible (the Egyptian lists, no year: 3) | 15 | **15** | 16 |
| A Turkish series of 2024 | not possible | 14 | **10** | 11 |
| The best French films | not possible (the best of all languages: 3) | 10 | **6** | 6 |
| A comedy from last year available in Arabic | not possible (in any language: 7) | 14 | **15** | 15 |
| From 2027 to 2010–2019 | not possible | 10 | **10** | 11 |
| The year before, from the tenth row of posters | 5 | 12 | **5** | 5 |
| Another account (US-07: 4 at most) | 4 | **5** | **4** | 4 |

- **B's keys:** *Egyptian, 1990s:* Left, Left, OK, OK, Down × 10, Right; with Down held, six gestures. *Turkish, 2024:* Left, Left, Down × 3, Right, Down × 3, Right. *Best French:* Left, Left, Down, Right, Up, Right. *Comedy:* Left, Left, Up, Right (all languages), Up × 2, OK (the sheet), Up, OK (Arabic), Down × 3, OK (Comedy), Down, Right. The next year with the same filters: Left, Down, Right.
- **A and B cost the same for a year, but A is one row more between the posters and the sections:** it breaks US-07, is far from the tenth row, and takes 88 TV px from the posters. **C** saves no press for this year and costs one more for the years it folds.
- **The countries under each year** (the sketch of ADR-0024 §2 before) put four rows between 2026 and 2025; always unfolded in the languages, four between Arabic and French; in the filters, they cost about seven presses more.
- Counted on paper. UNVERIFIED on the TV.

**Later,** once the key test (US-52b) has said which keys of the remote reach the app: ≡ for the filters from anywhere, P+ and P− for a screen of the rail at a time. Nothing above needs them.

### 4.8 Movie details (S12)
**Purpose:** decide and play (US-27, US-28, US-29, US-39, US-40).

**The look** (OD-22)
- **TV.** One level down: no sections, only the clock. The wall: the title (`type-wall-1`, two lines), one line of facts ("2019, 1 h 48, drama, rated 7.4", then the account when there are two or more), the language chips and the badge, **the plot's line**: the plot cut after three lines (28 / 38, 720 TV px wide); the backdrop in the big window. The table (768): the thread with "52 min left, ends at 22:06" when it has been begun, then one row of keys 104 high.
  - **OK** on the first key plays. **Left, Right** walk the keys. **Down** goes to "In the same category", a row of posters for which the table rises to 376 (to the actors first, when there are any: §4.9.1). **Up** goes to the plot's line, which fills with linen; **OK** there opens **About this film** (below). **Back** returns to the poster.
  - The keys, in order: **Resume** (or Play, or Open in ‹player›) · **Favourite** · **From the start** (only when begun) · **More** (first in it, with two or more accounts: **Sources**, a heading over one row per account, §4.11.7; then About this film). The table of situations below decides which.
- **Fold open.** Page one: the window (402 × 600) with the title under it. Page two: the facts, the chips, the plot's three lines (a tap opens About this film), the small keys. The slot: the main key.
- **Phone.** The window (372 × 450), ‹ Back and ⋯ in circles over its corners; the title, the facts, the chips, the plot's three lines (a tap opens About this film); the table without tabs: the main key with "ends at 22:06" at its end and the thread along its foot, then **From the start**, **Favourite** and **Sources** as icons over their words.
- **Laptop.** The TV's wall; under the plot the thread with its words, when the film has been begun, then the keys; the page scrolls to the same category.

**About this film** (on a series' page: **About this series**). **One sheet with the same content on every device,** so that the page keeps one main thing and nothing the provider sends is lost. It opens from the plot's line (OK, a tap, a click) and from More. In this order, each part left out when it is missing (US-27 AC3):
1. the title, and the plot, whole;
2. **Director** and **Cast**;
3. **Languages**, in words ("French, Arabic subtitles"), and the **version tags** taken out of the name, as small chips (`4K`, `MULTI`; US-29 AC3);
4. the **provider's own name** for it when it differs from the clean one, in secondary words (US-27 AC4);
5. the **account** it comes from, with two or more saved accounts.

On the TV it is a side sheet; its text is one block that has the focus, Up and Down scroll it by three lines, Back closes. On the phone a bottom sheet, on the Fold and the laptop a side sheet (§2.16). Without a plot the page's line reads "About this film".

| English | Français |
|---|---|
| About this film · About this series | À propos du film · À propos de la série |
| Director · Cast | Réalisation · Distribution |
| Languages · Version | Langues · Version |
| Name at the provider | Nom chez le fournisseur |
| Account | Compte |

"In the same category" needs no request beyond the category the person came from; opened from elsewhere, the row isn't there (OD-17's order, §4.11.8).

```text
┌─ TV · Movie details (the look) ──────────────────────────────────────────────────────────────────┐
│                                                                  .-─────────────-.       21:14   │
│  The Long                                                     .-´                 `-.            │
│  Film Title                                                  /                       \           │
│  2019, 1 h 48, drama, rated 7.4, Backup                     │                         │          │
│  [FR] [Sub]                                                 │    {backdrop, arch}     │          │
│  A retired detective is pulled back for one last case,      │                         │          │
│  and finds the city has changed more than he has. …         │                         │          │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓●░░░░░░░░░░░░░   52 min left, ends at 22:06              In the same category ⌄    │
│  ╔═══════════╗  ┌─────────────┐  ┌──────────────────┐  ┌────────┐                                │
│  ║ ▶ Resume  ║  │ ☆ Favourite │  │ ↺ From the start │  │ ⋯ More │                                │
│  ╚═══════════╝  └─────────────┘  └──────────────────┘  └────────┘                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Content:** poster (from the list, shown at once), clean title, meta line (year · duration · rating · genre; with two or more saved accounts it ends with the account the page reads, "· Backup", ADR-0020 §12), **language chips** (FR, AR, EN, Sub, Dub AR; US-29 AC2, §4.18), playability badge, **action row**, the plot's line. The rest is in the sheet above: the whole plot, the people, the other tags removed from the raw name, the raw provider name. The backdrop comes into the window when `get_vod_info` returns one (§2.14); until then the poster stands there.

**Action row order** (so Favourite is always 2 presses away, US-39 AC1):

| Situation | Buttons, in order (first is focused) |
|---|---|
| No resume point | **▶ Play** · ☆ Favourite · ⋯ More |
| Resume point (60 s to 95 %) | **▶ Resume** (its place and end are on the thread beside it) · ☆ Favourite · ↺ From the start · ⋯ More |
| Container won't play here (iPhone MKV/AVI) | **Open in VLC** · ☆ Favourite · Try here anyway · ⋯ More |

**With `US-71`** (OD-24, §4.7): **Sources** has every copy of the card as soon as the page opens, the one that is open first, then account by account; an account with several copies has a row for each, with its quality and its language. It is there from two copies on, also when both are one account's. Only an account that isn't on the card is still looked in, when the list opens; what it has says "Year unknown" or "Other language version", as in §4.11.7. The star and the minute are the title's, whichever copy is open. A copy chosen there is the one the card opens the next time. (As built: the open copy has the tick and the focus starts on the next one. A row is the account's name; the copy's own name stands under it where its account has several, or with its label when it isn't a sure match. Back from a copy that was begun shows that copy's page.)

**A version that this device is known not to play** (`US-71`, OD-26): the page's details name its codecs and a rule says no. Play doesn't try it. With **Switch automatically** (§4.11.7), Play or Resume starts the same account's other version, and the page shows no badge for the one it leaves out. With **Ask me**, **Play another version** stands first, before another app and Try here anyway. With **Do nothing**, or without another version, the row is the table's above. (As built: From the start goes with the first key. **A copy that has played here wins over the rule:** Play and Resume take it, and nothing stands before it; until the app is closed its page has no badge either. **OK on the ticked row of Sources plays the page's own copy,** from the title's minute, whatever the setting: so one can always try it. Another app and the link stay those of the version on the page; while Play another version leads, they are in ⋯ More: the TV's row has no room for both. There From the start is in ⋯ More too, whenever something stands before Play.)

**⋯ More** holds Sources, About this film and what's rare: Open in another app (CHiQ) or Copy stream link (desktop), Remove from Continue watching, Hide this category.

**Rules**
- Fields that are missing are left out. Never "undefined", "null" or a rating of 0 (US-27 AC3). The layout doesn't jump when details arrive: the plot's line keeps its three lines of skeleton until then.
- The thread has "52 min left, ends at 22:06" beside it for an item in progress. The Resume key's accessible name says "Resume from 42:10"; the thread itself is only drawn.
- The playability badge names the problem in words when the codec is known ("Likely no sound: AC-3").
- **As built on the TV** (`UI-16` a): the facts are one line, so a length is "1 h 48" and the genres are the first two, or one beside an account's name; when the line is still too long the rating gives way, then the genre, never the account's name (US-69); a part goes whole, no letter or two of it left; **About** has them all, under **Genre**, after the plot. **Sources** in More waits: today only the player looks for a film in the other accounts (§4.11.7), and the page reads the account its route names. If the details fail, the keys stay and the error lies under them, on the table at 376.
- **As built on touch and the laptop** (`UI-16` b): the slot's small keys are **From the start** and **Favourite** (and **Sources** on the phone since `US-71`; the Fold has it in ⋯ More); a lone one stands beside the main key; on the Fold and a phone held sideways they stand on the page. The line at the top says the title only once the page's own has gone up under it. On the laptop the focus arrives on the wall's first key, **More** is its icon alone, **From the start** too under 1366 so that the keys keep to one line, and a small ‹ closes the row for the mouse. **Another app** that leads takes the slot, and Play joins the small keys.
- **"Subtitles may not show on this device"** (US-44 AC9): a notice under the keys for an item with a **Sub** chip whose container's subtitles this device can't show (§4.18).


### 4.9 Series details (S13)
**Purpose:** continue a series in one press; pick any episode (US-33, US-34).

**The look** (OD-22)
- **TV.** The wall, from the top: the series' title (on one line in `type-wall-1` or `-2`; `type-display` when it needs two); **the language chips on a line of their own**; year, genre, rating (its star not lit) and, with two or more accounts, the account; one line about the episode the remote is on ("Episode 4, The Fourth Episode, ends at 21:32"); **the plot's line**, two lines of the series' plot, which open **About this series** (§4.8); two keys (**Favourite**, **More**). The backdrop in the window. The table (660): **the episodes as one row of cards** 400 × 225 with "E4" on them, their thread or their check; under it the seasons in one line, the open one with its dot.
  - On arrival the focus is on **the next episode to watch** (J8): OK plays it, as v2's main button did (US-34 AC1), so that button is gone on the TV. **Left, Right** walk the episodes, **Down** goes to the seasons (which select on focus), and from them to the actors (§4.9.1), **Up** to Favourite, **Up** again to the plot's line. More holds what v2's ⋯ held, **About this episode** (its plot) and **About this series**.
  - A long season is virtualised in the row as it was in the list (US-33 AC4).
- **Fold open.** Page one: the window (402 × 600), the title, its line, the plot's two lines (a tap opens About this series). Page two: the seasons as chips, the episodes as rows. The slot, as on the phone.
- **Phone.** The window (372 × 300); the title; its line; the plot's two lines (a tap opens About this series); the season chips; the episodes as rows (card, title, length, two lines of plot). The slot: **Resume S2 E4** with "ends at 21:32" on a second line inside the key, and **Favourite**.
- **Laptop.** As the Fold, the episode rows on the table.

```text
┌─ TV · Series details (the look) ─────────────────────────────────────────────────────────────────┐
│                                                                  .-─────────────-.       21:14   │
│  Series Title                                                 .-´                 `-.            │
│  [FR] [Sub]                                                  /                       \           │
│  2016, drama, rated 8.1, Backup                             │                         │          │
│  Episode 4, The Fourth Episode, ends at 21:32               │    {backdrop, arch}     │          │
│  Two friends open a small restaurant in a city that does    │                         │          │
│  not want it, and learn that the kitchen is the easy…       │                         │          │
│  [ ☆ Favourite ]  [ ⋯ More ]                                │                         │          │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  ┌──────────────────┐  ╔══════════════════╗  ┌──────────────────┐  ┌──────────────────┐  ┌────   │
│  │                  │  ║                  ║  │                  │  │                  │  │       │
│  │ E3             ✓ │  ║ E4               ║  │ E5               │  │ E6               │  │ E7    │
│  └──────────────────┘  ║ ▓▓▓▓▓▓▓▓▓▓●░░░░  ║  └──────────────────┘  └──────────────────┘  └────   │
│                        ╚══════════════════╝                                                      │
│    Season 1    ● Season 2    Season 3                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Content:** header (backdrop or poster, title, meta (with two or more saved accounts it ends with the account the page reads, as §4.8), language chips (§4.18), ☆ Favourite, ⋯ More, the plot's line), the **main button** (on TV: the focused episode, J8), the **episodes** and the **seasons**.

**Rules**
- The main button follows US-34 AC1: **Resume S2 E4 at 12:30** (in the slot, the hour it ends instead of the place), **Play S2 E5**, **Watch again from S1 E1** or **Play S1 E1**. **An episode's short name is the same everywhere:** "S2 E5", in French "S2 É5"; in a sentence, "Season 2, episode 5".
- Seasons come from the keys of `episodes`, sorted by number (US-33 AC1). The selected season on arrival is the season of the next episode to watch (US-33 AC3).
- **TV:** moving through the seasons switches the episodes at once (the data is already loaded) and lands on that season's next episode to watch, else its first.
- Episode: still (16:9), else the series' backdrop, else the ornament; "E4" and its title ("Episode 4" when there's no title), duration, thread or watched tick (US-33 AC2, US-31 AC2), and on touch and desktop two lines of plot. OK plays it (resuming if started).
- A season with more than 200 episodes is virtualised (US-33 AC4).
- Phone: the seasons are chips above the episodes; past six seasons, one key "Season 2 ▾" opens a sheet with them.
- **As built on the TV** (`UI-16` a): the provider's answer for a series has no genre that Salon reads, so its line is the year, the rating and the account. In the episode's line the name shortens, never the hour. Until the details are there nothing has the focus; if a key goes to the wall meanwhile, the focus stays there when they arrive. **From the start** is in More for a started episode.
- **As built on touch and the laptop** (`UI-16` b): rows are 112 apart with a picture of 172 × 97; a season of up to 40 episodes lies in the page, a longer one scrolls in a box of its own and then hands the gesture over. A lone season is its name, not a key; how many episodes it has is said to a screen reader only. On the Fold page one stays in sight while the episodes go by. On the laptop the wall has the second line of the TV's for the main key's episode; the page arrives on that key, which plays it (J8), **Down** goes to the episode itself, **Up** from there to the seasons. The page opens at its top: only a key, or Back, scrolls it to a row. If there is nothing to play, the panel under the wall has the focus.
- **With `US-71`** (OD-24, §4.7): the page shows the seasons of the copy it opened, one account's, never two lists mixed; **Sources** in More has the other accounts'; an episode played from one of them makes it the one the series goes on from. So does the same account's other version of the series, when an episode of the first one doesn't start (§4.11.7). When the account that the series plays from (not always the one in use) has no next episode, the end screen offers the next one from an account that has it, with its name: "Next: S2 E5, on “‹nickname›”", in French "Suivant : S2 É5, sur « ‹nickname› »". It waits for OK; autoplay stays for the episodes of the account that plays.


#### 4.9.1 The actors (S21, `UI-23`)
(new 2027-01-02, US-75; the third feature of OD-33; the owner's answers: OD-36. The facts, where they come from and what a device may have of them: [ADR-0024](adr/0024-salon-categories.md) §9.2.)

**Purpose:** see who plays in a film or a series, and open what the household's accounts have with one of them.

Pictures: [TV, a film](design/tv-film-actors.webp) · [TV, a series](design/tv-series-actors.webp) · [TV, an actor](design/tv-actor.webp) · [phone, a film](design/phone-film-actors.webp) · [phone, an actor](design/phone-actor.webp). Flat shapes stand for the photos.

**The row, "Cast".** Twenty people at most, in the film database's order, which is that of the credits. Each is a photo in a small arch, the name, and the role under it.

| | Where it stands | A person |
|---|---|---|
| **TV, a film** | Under the keys, **before "In the same category"**. Down from the keys: the table rises to 376, as today for the category. The table holds one row under the keys at a time: a second Down puts the category in the same place. What lies under is said at the end of the line above: "Cast ⌄" on the thread's line, "In the same category ⌄" on the row's heading | Arch 150 × 188, 240 from one to the next, so seven and the start of an eighth; name 26 / 35 in 600, role 24 / 32, one line each, 216 wide |
| **TV, a series** | Under the seasons. **The table stays at 660:** the episodes and the seasons leave, the row takes their place (heading at 676, photos at 742). "Cast ⌄" stands at the end of the seasons' line, which then ends 264 before the margin and scrolls there as it does today. The notice "Subtitles may not show on this device" has that place first: "Cast ⌄" isn't said then, and Down goes to the actors all the same | The same |
| **Phone** | A film: under the plot; the page scrolls and the slot stays. A series: **the seasons and the episodes keep their place.** "Cast" is the last chip of the seasons' line and puts the people where the episodes are, three in a line; a season's chip brings the episodes back (so a lone season is a key then). **Past six seasons** there are two keys, "Season 2 ▾" and "Cast": while the people are shown, the first one brings the episodes back, and opens its sheet only when they are there | Arch 96 × 120, 126 apart; name 15 / 20 and role 14 / 19, two lines each, since nothing else says them whole |
| **Fold open** | Page two: a film, under the plot; a series, by the same chip | As the phone |
| **Laptop** | A film: the last row, **under** "In the same category", so that it can come late without moving it. A series: by the same key after the seasons | Arch 120 × 150 |

- **The wall** keeps the film's or the series' title; its line says the one the remote is on, whole: "Théo Marchelin plays Le capitaine Brenn". The window keeps its picture.
- **Names are in the writing the film database gives,** never changed: an Arabic name stands beside a Latin one in the same row, each in its own direction, at the start of its box (§7.8). The app's language changes nothing in names or roles. Two things are worded by Salon: a role that is the person ("Self", "Himself", "Herself") is **in person**, and "(voice)" is translated; "(uncredited)" goes. Someone with several roles in a series has the one of the most episodes.
- **No photo:** the plate of a channel without a logo (§2.11), in the arch, with two initials; Arabic ones stand apart, so that they don't join. The same while a photo comes, without the letters. Photos come for the people in sight and the next four, none while a key is held.
- **OK, a tap, a click:** the actor's page. A long OK does nothing more.
- **It comes late and moves nothing.** The page opens as today; the row is asked for when the page has stood for half a second. On the TV it lies out of sight until Down; a focus that has gone to the category already stays there, and the row is above it. On touch and on the laptop it is the last thing of a film's page; on a series' page it is one chip more at the end of the line.
- **It is still there on the way back.** The people and the photos of the 30 titles and actors seen last stay in the app's memory, as the focus does (§5.5), until the app is closed; a page that has them draws them at once, and Back finds the person. Never in a store (ADR-0024 §9.2).
- **About this film** (§4.8) keeps the provider's Director and Cast as they are: for a film without a row, they are all there is.

**The actor's page.**
- **TV.** One level down: the clock, no sections. The photo in the window, 340 × 424, its end at 1670; the name in `type-wall-1`, two lines at most; one line for the card the remote is on: its title, its year, and its account when two cards have one title. The table (470): two rows as in Search (§4.10), **Films** and **Series** with their number at the start, cards of 162 × 243 from 330, at 506 and 784. **One kind alone:** one row of 206 × 309 at 716, the table at 606, the window 440 × 560.
- **Phone.** The arch (128 × 160) and the name beside it; the grid of Movies, three cards wide, with the year; the slot has **Films 14 · Series 3**, and isn't there for one kind alone. **Fold open:** page one the photo in the window (402 × 503) and the name, page two the grid. **Laptop:** the TV's wall, then the two kinds as grids; the page scrolls.
- **What is in it:** the films and series of every account in the view (OD-15, US-69), one card a title, with a single account too, as in the Top 500 (US-71 AC12), without what the household hides, **newest first by year,** those without a year last. The film one came from is there too. OK opens the page of the film or the series.
- **The focus arrives** on the first card of the kind one came from. **Back** goes one page back: to the card on the actor's page, to the person in the row, to the poster the film was opened from.
- **A long list** is one row (TV) or one grid, drawn and asked for a part at a time as the Top 500 is (§4.7.1). Its number is there when every account has answered and been read to the end, and is the number of cards, never a sum.

**What is missing**

| | What one sees |
|---|---|
| The film database doesn't know the film, or nobody is sure which one it is (today about one film in four, one in two of those with an Arabic name) | No row, no word, and the line under the keys names the category as today |
| It has the film without actors | The same |
| The home server is off, hasn't sorted this account yet, or has no key; the film database doesn't answer | The same. The row is there at the next opening |
| One account of several doesn't answer on an actor's page | The others' films after 1.5 s; its own come after them, at the end of the row, and move nothing |
| The film database stops answering between the row and OK | The name and the photo of the row stay; at the first such answer no other account is asked; on the table §4.14's panel: "Couldn’t load the films with ‹name›. The film database doesn’t answer.", with **Try again** |
| The home server stops answering | The same panel: "… Your home server doesn’t answer." |
| An account has no index, or its index hasn't met the film database yet | The others' films, and **still sorting** in place of the number. Nobody has anything yet: "Nothing with ‹name› for now. Your home server is still sorting." |
| An account's index can't be made (its build was refused or failed) | The others' films, without a number and **without the word:** nothing is being sorted. Nobody has anything: "Nothing with ‹name› for now." alone |
| Every account has answered, and nobody here has anything (an address opened by hand) | "None of your accounts has a film or a series with ‹name›." and **Back** |
| The actor can't be found: the address is nobody's, or the film database has them no more | "None of your accounts has a film or a series with this person." (« Aucun de vos comptes n’a de film ni de série avec cette personne. ») and **Back.** No account is asked |

One account or twenty: the same page. Each index is asked once for films and once for series.

**What it takes with the remote** (TV)

| From | To | Keys |
|---|---|---|
| A film's first key | The first actor · the third | Down · Down, Right, Right |
| A film's first key | The category (it was one key) | Down, Down |
| An actor | Their newest film · its page | OK · OK, OK |
| An actor's films | Their series | Down |
| An episode | The first actor | Down, Down (one Down when the series has one season) |
| A film opened from an actor | The actor in the first film's row | Back, Back |

| English | Français |
|---|---|
| Cast | Distribution |
| ‹name› plays ‹role› · ‹name›, in person | ‹name› joue ‹role› · ‹name›, en personne |
| (voice) | (voix) |
| Films · Series | Films · Séries |
| Couldn’t load the films with ‹name›. The film database doesn’t answer. · … Your home server doesn’t answer. | Impossible de charger les films avec ‹name›. La base de films ne répond pas. · … Le serveur de la maison ne répond pas. |
| still sorting | tri en cours |
| Nothing with ‹name› for now. Your home server is still sorting. | Rien avec ‹name› pour l’instant. Le serveur de la maison trie encore. |
| None of your accounts has a film or a series with ‹name›. | Aucun de vos comptes n’a de film ni de série avec ‹name›. |
| this person, in place of ‹name› | cette personne |

**Without the name.** A page opened from the browser's history or after a reload has only the address. While the film database is silent nobody can say who it is: the wall then has no name and the window no letters, and each sentence above says **this person** where the name stands: "Couldn’t load the films with this person. The film database doesn’t answer."

**Left out, and why.** Biographies, awards, and films that nobody here has: not asked for, and a remote can do nothing with them. "23 others that your accounts don't have" would often be wrong: a film that is here and that the film database didn't recognise would count among them. Directors' pages, an actor's name in the search, similar films: later (07 §6.2).

### 4.10 Search (S14), v0.2
**Release: v0.2** (`SRCH-01`, `SRCH-02`, `SRCH-10`, using the companion's index). **v0.1 has no Search tab, no Search tile and no `#/search` route**; people find things through the category lists, Favourites and Continue watching.

**Purpose:** find any channel, film or series in a 71,000-title catalogue, even on the LG (US-37, US-38).

**Later** (OD-22's drawing for the TV): two more ways to give the words, **Speak** (UNVERIFIED in a WebView; not shown where it can't work) and **With my phone** (its keyboard writes on the TV; needs the home server). `UI-10` built typing.

**As built on the TV (`UI-10`, 2026-12-26), in TV px.** The TV's own keyboard, never tried on the real TV: how high it is, whether it writes as one types and what it does with Back are UNVERIFIED (`UV-4`).
- **The wall** (edge 270) has the field, 96 → 856, y 146 → 226, and beside it, 904 → 1824, what the remote is on: a result's title, its year, its account when two cards have one title; on the field, the status line, or "Press OK to type" while it is empty.
- **The table** has one row a kind, its name and number at the start (96 → 296), its cards from 330: channels 288 × 162 with their name at the foot, because the channels found share their first letters and often their logo; films and series 162 × 243, no words under them. The first row ends at 535, above the middle of the screen; the three together end above the safe area, so nothing scrolls down.
- **The keys.** OK opens the keyboard. Its OK or Enter closes it and goes to the first result; when the answer isn't there yet, the focus goes as it comes, within 2 s and only if nothing was pressed meanwhile. Back closes it and stays on the field. Down, the first row; Back from a result, the field, then Home.
- **A keyboard that closes itself with Back** tells the page nothing: the page sees the screen grow back, and the field is no longer edited. Where the screen's size says nothing either, Up and Down still leave the field, and one Back more leads out.

**As built (`US-37`): the phone, the Fold and the laptop.**
- **Touch:** a fifth tab; the field under the title's line; the filter in the table's slot, always there, and beside the field on a phone held sideways. **The laptop:** the magnifier before Home, icon alone; the field at the end of the title's line, which takes the first focus, so that one types at once; the filter at the head of the table.
- **All** has, on a phone held upright, the first 6 channels as rows and a rail of the first 6 films and of the first 6 series. The Fold opened and a phone on its side have rails of 6 for the three; the laptop's rails hold them all, so it has no "Show all". A filter has the whole list: rows of channels on a phone held upright, plates elsewhere, posters as in Movies.
- **Under a finger, the focus or the pointer** nothing moves, the page's own things either: a group that comes late goes under the others, a group of rows doesn't grow, and the status line keeps its words, or its room once it has nothing to say. The field, or another text, lets go.
- **Back** finds the text, the filter, the card and the place in the list as they were. By keys: the results, then the field, then Home; a filter goes back to All first. The text isn't kept past the screen, and never in the address.
- **The keyboard** closes with its Search key, **Cancel** (which empties the field too), or a scroll of the results.
- **Not there:** the star on a result and its watched mark (§4.18's chips are): a card stands for several accounts, whose libraries are not all read for a search.

**Rules**
- **One field.** Results come 300 ms after typing stops, grouped as **Channels**, **Films**, **Series**, at most 50 each (US-37 AC1, AC2). Matching is forgiving (US-38): the design never asks for exact spelling.
- **Every account at once** (OD-14, OD-15; `CORE-16`). Under **All accounts** a search covers each account that takes part; with one account chosen, that one. The same title in several accounts is **one card**: a channel as in grouped Live TV (§4.6), a film or a series when its title and year agree, whatever the language and the quality, one account's copies too, as in Movies and Series (§4.7; OD-25 item 1). Without a year, only across accounts and in the same language. The card carries the languages of all its copies, and opens the copy that fits best what was typed, then the account in use's; the other copies are in the page's and the player's **Sources**. Two cards that still show the same title name their accounts on the line under it, as on Home (§4.5). With one saved account no account is named.
- **Status line** under the field, in `type-secondary` with the info icon, only when it applies: **one line for all the accounts**, never a list of them. It says where the search is incomplete, and whether waiting helps; it doesn't say why (the accounts' page does). An account left out of All accounts isn't mentioned.

  | The accounts searched | English | Français |
  |---|---|---|
  | None is indexed yet, one index is being built (US-37 AC3) | Full search will be ready in about a minute. For now, only categories you've opened are searched. | La recherche complète sera prête dans une minute environ. Pour l'instant, elle ne porte que sur les catégories déjà ouvertes. |
  | The same, several indexes to build, or one that rests because a film stopped it | Full search will be ready in a few minutes. For now, only categories you've opened are searched. | La recherche complète sera prête dans quelques minutes. Pour l'instant, elle ne porte que sur les catégories déjà ouvertes. |
  | The same, two minutes later | Full search is taking longer than usual (reading the films). For now, only categories you've opened are searched. | La recherche complète prend plus de temps que d'habitude (lecture des films). Pour l'instant, elle ne porte que sur les catégories déjà ouvertes. |
  | … what the build is doing | reading the categories · reading the channels · reading the films · reading the series · almost ready | lecture des catégories · lecture des chaînes · lecture des films · lecture des séries · presque prête |
  | None can be: no home server, or it doesn't answer for now, or the provider refused (US-37 AC5) | Search is limited right now. Only categories you've opened are searched. | La recherche est limitée en ce moment. Elle ne porte que sur les catégories déjà ouvertes. |
  | One account isn't indexed yet, the others are | In “‹nickname›”, only categories you've opened are searched for now. | Dans « ‹nickname› », la recherche ne porte pour l'instant que sur les catégories déjà ouvertes. |
  | Several aren't yet, the others are | In 2 of your accounts, only categories you've opened are searched for now. | Dans 2 de vos comptes, la recherche ne porte pour l'instant que sur les catégories déjà ouvertes. |
  | One can't be, or several can't, the others are | In “‹nickname›”, only categories you've opened are searched. · In 2 of your accounts, only… | Dans « ‹nickname› », la recherche ne porte que sur les catégories déjà ouvertes. · Dans 2 de vos comptes, … |

- **The Android app without a home server** says what one would add, before anything is typed and when nothing is found: "With a home server, everything your accounts have is searched." with **Type the server’s address** (§4.12.5).
- **Results don't move under the person.** The accounts show together, or after 400 ms those that have answered; the others join. As long as the focus is in the field the best result comes first, however late. Once the focus, a finger or the pointer is among the results, every card up to the last one on screen keeps its place, and what comes later goes after them.
- **TV (system keyboard):** the focus arrives on the field; OK opens the system keyboard. The field and the **first result row** sit in the top half of the screen, so results can be seen above the keyboard while typing. After the keyboard closes with OK the focus is on the first result; after Back, Down moves into the rows (channel plates, then posters).
- **TV reach:** Search is the first tab: from Home's first row it's Up, Left (2 presses, US-37 AC1).
- **Phone:** the field stays at the top, with **Cancel** while it is edited; the filter **All · Channels · Films · Series** is in the table's slot. "All" shows the first 6 of each group with **Show all 50** (the group's own number), which selects that filter. The native keyboard's Search key closes the keyboard.
- **French and Arabic queries** (`SRCH-10`, US-38 AC5–AC9): matching ignores accents, case, Arabic diacritics and tatweel; treats أ إ آ ٱ as ا, ة as ه and ى as ي; and finds a word with or without the article ال. Both halves of a bilingual name are searchable, and a query may mix scripts. The field has `dir="auto"`. Transliteration (Latin letters for Arabic words) is out of scope.
- Results carry their language chips (§4.18).
- **No results:** "No matches for “‹query›”. Check the spelling, or try fewer words." While the status line says a part isn't searched whole: "No matches for “‹query›” so far.", in French "Aucun résultat pour « ‹query› » pour l'instant." Under a filter that has none while another has some: "No film matches “‹query›”." The query sits in `<bdi>`, so an Arabic query displays correctly. Categories that aren't shown (US-63 AC8) and adult categories are never searched (US-37 AC6).
- Choosing a result opens the same detail page or player as browsing (US-37 AC7).
- **Later (`SRCH-05`):** an in-app on-screen keyboard (§8, `OnScreenKeyboard`) replaces the system keyboard on TV, with results updating to the right of it. It comes forward into v0.2 only if G0a shows the TV keyboards are unusable for search (they hide every result, or don't send keystrokes until Done).

```text
┌─ TV · Search ────────────────────────────────────────────────────────────────────────────────────┐
│ Salon  ┃⌕┃  Home   Live TV   Movies   Series   Settings   ◎                               21:40   │
│ ╭──────────────────────────────────────╮   Amélie                                                │
│ │ ⌕  amel                              │   2001                                                  │
│ ╰──────────────────────────────────────╯                                                         │
│ ════════════════════════════════════════════════════════════════════════════════════ 270 ═══════ │
│ Films      ╔═══════╗ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐ ┌───            │
│ 12         ║{poster║ │       │ │       │ │       │ │       │ │       │ │       │ │               │
│            ╚═══════╝ └───────┘ └───────┘ └───────┘ └───────┘ └───────┘ └───────┘ └───            │
│ - - - - - - - - - - - - (top of the system keyboard, roughly; UNVERIFIED) - - - - - - - - - -    │
│ Series     ┌───────┐ ┌───────┐ ┌───────┐                                                         │
│ 3          │       │ │       │ │       │                                                         │
│ (No channel matches, so the Channels row, normally first, isn't there.)                          │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Search (v0.2) ──────────────┐
│ ┌───────────────────────────┐        │
│ │ ⌕ amel                  ✕ │ Cancel │
│ └───────────────────────────┘        │
│ ┃All┃  Channels   Films   Series     │
│ Channels · 2                         │
│ ┌──────────────────────────────────┐ │
│ │ 21 {lg} Channel Amel…          ☆ │ │
│ └──────────────────────────────────┘ │
│ Films · 12                Show all › │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌───      │
│ │poster│ │      │ │      │ │         │
│ │      │ │      │ │      │ │         │
│ └──────┘ └──────┘ └──────┘ └───      │
│ Amélie   Amelia   Amel…              │
│ Series · 3                Show all › │
│ ┌──────┐ ┌──────┐ ┌──────┐           │
│ │      │ │      │ │      │           │
└──────────────────────────────────────┘
```

### 4.11 Player (S15 films and episodes, S16 live)
One player is reused for every play (US-42 AC6). Overlays live inside the safe area; the video is full-bleed.

**The look** (OD-22)
- **The picture is free; the words lie on the table.** Nothing is drawn over the picture but the table, which rises from the foot (150 ms on TV, 200 ms on touch) and goes away. The wall isn't painted here and the page is transparent behind the controls (§3.7); it comes back when the stream is released, for a failure or the end of a film, and the lamp's light with it (§2.12).
- **TV.** Live: the table at 716. Film and episode: the table at 744. One more choice (sound and subtitles, options, sources) is a side sheet from the inline-end edge, 640 to 780 TV px wide, over a veil of 40 %; the channel list is one from the inline-start edge, 860 wide, with no veil, so the match goes on beside it.
- **Fold, phone, laptop:** §4.11.4.
- Every rule, key and time of v2 below holds unless this block, or the one of the sub-section, says otherwise.

#### 4.11.1 Films and episodes (TV)
**The look, TV:** the table holds four lines: the title (`type-display`), with "Season 2, episode 4" and, with two or more accounts, the account after it in secondary words, and **"ends at 21:32"** at the end in the same size as the title; the thread, 10 thick, its dot 30: this is the seek bar; the time reached at its start and "18 min left" at its end; the keys, 88 high. **An episode: Next episode · Episodes · Audio** French **· Subtitles** off **· More** (the last episode has no Next episode, and begins with Episodes). **A film: Audio** French **· Subtitles** off **· Next film** (when the list has one after it, §4.11.8) **· More.** Audio and Subtitles are there only when there is a choice, and Subtitles also where a file can be loaded (below, never on a TV); the first focus is the first key there is. In More (J7): Favourite first, then for a film Previous film, then the rest. The clock isn't shown: the hour it ends says what one wants to know, and the clock comes with the paused state.
- **The seek bar keeps the focus on arrival** (UX-8): its dot grows to 44 with the linen frame around it, and the time label stands above it on a plate of the table's matter. **OK** pauses, **Left, Right** seek, **Down** goes to the keys, **Up** back, **Back** hides the table, then leaves. **From the bare picture** OK, Left and Right act at once and bring the table with the focus on the bar; **Down brings it with the focus on the first key** (J7: the next episode is 2 presses, the next film 4, the subtitles 5 in a film and 7 in an episode), Up with the focus on the bar. Once a key of the row was used, Down comes back to that one.
- **−10, play, +10** aren't on the TV's row any more: the arrows and OK do them on the bar. They show as three keys before the others **in pointer mode only** (LG), where every action needs a target (§5.6). Favourite and Previous film move into More (J7); **Next film stays a key in sight,** as the owner asked for it by name (OD-17).
- **Episodes** (`US-34b`) opens the side sheet of the seasons and the episodes, **on the episode that plays**, which has the focus, the play mark and "Playing". A row (112) has the number and the title, then the length, with the thread of one begun or the check of one watched. With two seasons or more, they stand in one line over the rows; **Left and Right on a row open the season before and after**, the focus staying in the rows, so that another season costs one press. **OK plays that episode at once,** from where it was left, as Next episode does: the stream that plays is let go first. OK on the one that plays closes the sheet. The picture and the sound go on under it; Back closes it, or 10 s without a press. It is there while an episode plays, starts or has failed (that one then has the mark of the choice without "Playing").
  - **The list is that of the account that plays,** also when another account's copy stands in for the episode chosen (§4.11.7); when that one's can't be read, the list of the account chosen. **When neither can be read, the key isn't there:** it never opens an empty sheet.
- **Audio and Subtitles** open one sheet, "Audio and subtitles", with two groups; each key opens it on the choice in use in its own group. A choice applies at once **and the sheet stays** (J18), so that one can listen or try the next one; Back, or a tap outside, closes it. The same on every device. (Later: a track that turns out not to play here goes back by itself to the one before. Nothing tells the app today that a track doesn't play.)
- **A subtitle file of one's own** (`PLY-07a`, OD-09 item 2), on films and episodes, where the device has a file picker: the phone, the tablet and the laptop, never the TVs. There the Subtitles key is always shown, and the group of subtitles ends, after Off and the tracks, with **Load a subtitle file…**. While the file's subtitles are on, one row stands under it: **Timing**, −0.5 s, the value, +0.5 s, with the line "Subtitles too early: +0.5 s. Too late: −0.5 s." (two lines where it is narrow). The sheet stays open, so one sets the timing while watching. The file's rules, its messages and its words are today's:

  | English | Français |
  |---|---|
  | Audio and subtitles (the sheet's title) | Audio et sous-titres |
  | Load a subtitle file… | Charger un fichier de sous-titres… |
  | Timing · −0.5 s · +0.5 s | Décalage · −0,5 s · +0,5 s |
  | Subtitles too early: +0.5 s. Too late: −0.5 s. | Sous-titres en avance : +0,5 s. En retard : −0,5 s. |
  | Part of Salon didn’t load. Check this device’s connection to the home server, then choose the file again. (a message for 8 s, when what reads the file didn’t load; the film plays on, `CHORE-SIZE-17`) | Une partie de Salon ne s’est pas chargée. Vérifiez la connexion de cet appareil au serveur de la maison, puis choisissez de nouveau le fichier. |

- **Subtitles the app draws** stand 34 TV px above whatever covers the foot of the picture, and centre in the width a side sheet leaves (that second part: with a later protocol of the Android app, `AND-05b`). Everywhere they are light words (`color-text-primary`) on a band of `color-veil-mid`, without an edge. In the Android app their letters are 5.33 % of the height of a 16:9 picture in the same place (58 TV px), whatever the film's own shape, and never under 16 px: an upright phone's picture is small.

```text
┌─ TV · Player: film or episode (controls shown, focus on the seek bar) ───────────────────────────┐
│                                                                                                  │
│                                          (video, untouched)                                      │
│                                                                                                  │
│                                                         ┌───────┐                                │
│╭────────────────────────────────────────────────────────│ 35:12 │───────────────────────────────╮│
│  Series Title  Season 2, episode 4 · Backup             └───────┘               ends at 21:32    │
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓((●))░░░░░░░░░░░░░░░░░░░░░░░░░░░░░    │
│  35:12                                                                          18 min left      │
│  [ Next episode ›| ]  [ ≡ Episodes ]  [ Audio French ]  [ Subtitles off ]  [ ⋯ More ]            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Focus model (UX-8)**
- **Controls hidden:** OK, Play/Pause → play or pause and show the controls. Left/Right → seek −10/+10 s and show the controls with the focus on the seek bar. FF/RW → ±30 s. Any other key shows the controls.
- **Controls shown, focus on the seek bar** (the default): Left/Right move the seek head by 10 s (held: 30 s steps after 1 s, 60 s steps after 3 s, US-42 AC2). The time label above the head updates within 100 ms; **the actual seek happens 500 ms after the last press**. OK plays or pauses. Down moves to the button row.
- **Button row** (its order and its conditions; −10, play and +10 in pointer mode only, Favourite and Previous film in More, above): «10 · ▶/❚❚ · 10» · **Audio ▾** (when the engine exposes more than one audio track) and **Subtitles ▾** (when it exposes at least one text track, or a file can be loaded; both hidden otherwise, US-44 AC1–AC3) · ☆ Favourite · **Next episode ›** and **Episodes** (episodes) or **|‹ Previous** and **Next ›|** (films, §4.11.8) · ⋯ More (Open in another app, Copy link, where offered; **Sources** with two or more saved accounts, §4.11.7). Up returns to the seek bar.
- **The source line** (two or more saved accounts; US-65, ADR-0020 §3.6): the top bar names the account playing after the title, in secondary text: "‹ The Long Film Title (2019) · Backup". It changes when a copy from another account plays (§4.11.7). With one saved account the top bar is as below.
- **Automatic sound and subtitles** (`PLY-06`): applied once the tracks are known, with a passive 4 s line such as "Subtitles: العربية · automatic"; the menus mark the automatic choice. Details and a frame in §4.18.
- **Auto-hide** after 5 s without input (US-42 AC2). Any key brings the controls back (PRD §5.7).
- **Back:** first Back hides the controls; second Back saves the position, stops the stream and leaves (US-12 AC2, US-47 AC3).
- **Pointer (LG):** moving the pointer shows the controls; every action has a visible button, including ‹ Back at the top-start.

#### 4.11.2 At the end: next episode, next film and "Still watching?"
**An episode still has its picture, so what comes next is a card over it. A film's stream is released at the end, so the wall and the table come back and say it** (§4.11). **Only an episode starts by itself.** (OD-17, round 14; the look, 2026-12-23)

**Episodes** (US-35)
- In the last 15 s (when the duration is known) or at the end, a card appears: "Next: S2 E5 · ‹title›" and "Starts in 10 s" counting down in text. **On the TV** it stands over the picture, 760 wide, 96 from the end, 54 from the foot, `radius-lg`. **On an upright phone** it stands between the picture and the table (388 × 120), so nothing covers the credits; there **Play now** is painted as the main key. **Play now** is focused; **Cancel** and Back stay on the finished episode (US-35 AC1). The card takes the focus only if the controls are hidden; it never interrupts a seek in progress.
- **Autoplay next episode off** (Settings → Playback, US-35 AC2): no card and no countdown. Once the episode has ended, the screen of a film's end (below) offers it: "This episode has ended", "Next: S2 E5 · ‹title›", **Next episode** and **Back**.
- The next episode starts through the same lease as every play: the ended stream is released first, and its URL is asked for at zero, not before (US-35 AC4). A press of any other key while the card shows keeps the countdown; seeking back out of the last 15 s takes the card away.
- **The next one is on another account** (`US-71` AC10; OD-25 item 5): once the last episode of the account that plays has ended, the end screen offers the one that another account has: "Next: S2 E5, on “‹nickname›”", "This episode has ended. The stream was let go for other devices.", then **Next episode** (focused), **Play again** and **Back**. No card and no countdown, whatever Autoplay says: it waits for OK. It plays from that account, at the minute that account's library has, and the series goes on there. When the answer takes longer than a second, the screen is already the one of a last episode, with the focus on **Back**: the offer then comes after **Play again**, and the focus stays. When the account that plays has a next episode after all (its list was just read again), that one takes the offer's place, and the focus with it. Back leaves the player. A long nickname wraps, in its own direction; the keys keep their row, or go under one another on a phone. (As built: on the end screen of `UI-18` on the phone, the Fold and the laptop; on the TV on today's panel, with "S02E05", until `UI-18`'s half for it. It shows since `US-71` b notes the cards.)
- After 3 autoplays in a row with no input, the card is replaced by the dialog **"Still watching?"** with **Continue** (focused) and **Stop**, and the line "Playback stops in 60 s to free the account for other devices." (US-35 AC3). The same dialog appears after 4 h of live TV without input (US-47 AC2). On the phone it stands at the foot (§2.16, no close key), **Stop** first, then **Continue** last, under the thumb.

**Films** (US-70 AC6)
- **At the very end only,** never over the credits: the stream is let go and the wall comes back. **The wall:** "This film has ended" (`type-title-2`, 400), "Next film: ‹title›" (`type-display`), then its year, its length and "Resume from 12:30", each when known; the next film's picture in the window. **The table (768):** "The stream was let go for other devices.", then the keys, 104 high. On touch the same words stand where the picture was, as the frames below, without a window. The lamp is `full` on the TV and `low` on touch, where the words lie closer to it (§2.12).
- **No countdown: it never starts by itself.** **Play next film** is focused, then **Play again** and **Back**.
- With no next film (the last one, or no list): "This film has ended" is the title, over the film that ended; **Play again** and **Back**.

| Where | English | Français |
|---|---|---|
| The episode card | Next: ‹S2 E5› · ‹title› · Starts in ‹8› s | Suivant : ‹S2 É5› · ‹title› · Démarre dans ‹8› s |
| Its buttons | Play now · Cancel | Lire maintenant · Annuler |
| The next one on another account | Next: ‹S2 E5›, on “‹nickname›” | Suivant : ‹S2 É5›, sur « ‹nickname› » |
| … its keys | Next episode · Play again · Back | Épisode suivant · Relancer · Retour |
| "Still watching?" | Still watching? · Continue · Stop | Vous regardez toujours ? · Continuer · Arrêter |
| The end of a film | This film has ended · Next film: ‹title› · ‹2021› · ‹1 h 47 min› | Ce film est terminé · Film suivant : ‹title› · ‹2021› · ‹1 h 47 min› |
| … started before | Resume from ‹12:30› | Reprendre à ‹12:30› |
| … on the table | The stream was let go for other devices. | Le flux a été libéré pour les autres appareils. |
| Its buttons | Play next film · Play again · Back | Lire le film suivant · Relancer · Retour |

```text
┌─ TV · Next episode card ─────────────────────────────────────────────────────────────────────────┐
│                                      (video, end credits)                                        │
│                                                                                                  │
│                                                                                                  │
│                                                    ╭───────────────────────────────────────╮     │
│                                                    │ Next: S2 E5 · The Fifth Episode       │     │
│                                                    │ Starts in 8 s                         │     │
│                                                    │ ╔════════════╗                        │     │
│                                                    │ ║  Play now  ║  [ Cancel ]            │     │
│                                                    │ ╚════════════╝                        │     │
│                                                    ╰───────────────────────────────────────╯     │
│                                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · End of a film: the next film, no countdown ────────────────────────────────────────────────┐
│                                                                  .-─────────────-.         21:40 │
│  This film has ended                                          .-´                 `-.            │
│  Next film:                                                  /     ┌───────────┐     \           │
│  The Second Film                                            │      │           │      │          │
│  2021 · 1 h 47 min · Resume from 12:30                      │      │ {poster}  │      │          │
│                                                             │      │           │      │          │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  The stream was let go for other devices.                                                        │
│  ╔══════════════════╗  ┌────────────┐  ┌──────┐                                                  │
│  ║  Play next film  ║  │ Play again │  │ Back │                                                  │
│  ╚══════════════════╝  └────────────┘  └──────┘                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · End of a film, portrait ────┐
│ ┌──────────────────────────────────┐ │
│ │ ⌄                                │ │
│ │       This film has ended        │ │
│ │ Next film: The Second Film       │ │
│ │ 2021 · 1 h 47 min                │ │
│ │ [ Play next film ]               │ │
│ │ [ Play again ]          [ Back ] │ │
│ └──────────────────────────────────┘ │
│ The Long Film Title                  │
│ 2019 · 1 h 52 min · ★ 7.2            │
└──────────────────────────────────────┘
```

```text
┌─ Phone · Next episode, upright ──────┐
│ (‹)                  (snd)(sub)(⋯)   │
│┌────────────────────────────────────┐│
││        (video, end credits)        ││
│└────────────────────────────────────┘│
│ ╭──────────────────────────────────╮ │
│ │ Next: S2 E5 · The Fifth Episode  │ │
│ │ Starts in 8 s                    │ │
│ │ [ ▶ Play now ]        [ Cancel ] │ │
│ ╰──────────────────────────────────╯ │
│╭────────────────────────────────────╮│
│  Series Title                        │
│  Season 2, episode 4                 │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · End of a film (the Fold 4 unfolded, landscape) ────────────┐
│ ‹   The Long Film Title                                              │
│                                                                      │
│                                                                      │
│                   ┌──────────────────────────────────────────────┐   │
│                   │ This film has ended                          │   │
│                   │ Next film: The Second Film                   │   │
│                   │ 2021 · 1 h 47 min                            │   │
│                   │                                              │   │
│                   │ [ Play next film ]  [ Play again ]  [ Back ] │   │
│                   └──────────────────────────────────────────────┘   │
│                                                                      │
│ The stream was let go for other devices.                             │
└──────────────────────────────────────────────────────────────────────┘
```

#### 4.11.3 Live (TV)
**The look, TV:** the table shows the keys by where things stand. In the middle, the channel one is on: its plate, its number and name, what is on; above it "⌃ 12 Channel C, Studio Show", below it "⌄ 10 Channel A, The evening news", so Up and Down show where they lead; at the start "‹" and the plate of the last channel, where Left goes; at the end "ends at 22:00", the clock, the thread, and "Next, After the match". The chevron on the middle block says that Right gives more.
- **It is v2's passive banner and info panel in one.** It comes with each zap, within 100 ms, for 4 s, and takes no focus: OK still opens the channel list and the arrows still zap, as in the table of keys below. Since it shows its own keys, v2's one-line key hint on the first 10 zaps is gone.
- **Right** opens the options sheet (J6) instead of a row of buttons, the same as the channel's in Live TV (§4.6) with the tracks in it: **Favourite** (focused, 2 presses) · **Audio and subtitles** · **Sources**, a heading over one row per account, as there · More (only where it has something: another app, Copy link); then the channel's evening, a list that takes no focus (§2.17), last here so that the rows stay together. It closes with Back or after 10 s without a press.
- **The table says when the programme ends, not when it began:** both hours are in the channel's evening (US-23 AC2, §2.17).
- **The keys do the same with the table shown or not:** no press is spent on showing it.
- **One height, always.** The three lines of the middle block and the end's three lines keep their room while the programme isn't known: the name of the channel stays in its place, the programme's line is empty, then fills (on touch and the laptop it says "Live" once the channel plays without one). **This ends the jump of today's banner, 202 → 74 → 202 px at each channel change** (`UI-18` proves it: the table's box doesn't change during 20 zaps on slow data).
- "Starting…" and "Reconnecting… (2 of 3)" take the place of the programme's line in the middle block.

```text
┌─ TV · Live: after a zap (passive, no focus) ─────────────────────────────────────────────────────┐
│                                                                                                  │
│                                          (video, untouched)                                      │
│                                                                                                  │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│               ⌃  12  Channel C   Studio Show                                                     │
│     {logo}   ┌───────────────────────────────────────────────┐   ends at 22:00           21:14   │
│  ‹  Channel  │ {logo}  11 Channel B · Backup               › │   ▓▓▓▓▓▓▓▓▓▓▓▓▓●░░░░░░░░░         │
│     D        │         The Match, live                       │   Next, After the match           │
│              └───────────────────────────────────────────────┘                                   │
│               ⌄  10  Channel A   The evening news                                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Focus model (UX-9).** With nothing open:

| Key | Action |
|---|---|
| Up / Down (and CH+/CH−, PageUp/PageDown, where delivered) | Next / previous channel in the list you started from; wraps at both ends (US-20 AC1), and passes over a heading that the provider sells as a channel (`##### SPORT #####`, `CHORE-NAMES-20`) |
| OK | Open the channel list over the video (US-21) |
| Left | Previous channel (US-22) |
| Right (and Info, where delivered) | Open the options sheet |
| Back | Stop the stream, leave the player, land on the channel in Live TV |
| Stop | Same as Back |
| Play/Pause | No pause on live (`LIVE-20` is Later): shows the banner |

**A resumed channel** (Home's card, the slot, "When Salon opens"; 2027-01-02) plays before its list is there: the list is looked for once the picture shows, or at the first press that needs it. Until then **no key is dead:** Up, Down, CH±, the swipe and OK wait for the list and are done when it comes, the last one pressed only; after 1 s a toast says "Looking for the other channels…". When none comes: "The other channels didn't load. Press again to try again.", and the next press asks again; OK then opens the categories. The channel keeps its place in the list, so Up then Down comes back to it. In one of Salon's categories the channel's own list stands first there, because beside a picture each server gives one list, so the order may differ from Live TV's. Salon waits 8 s in all for the lists across the accounts, then takes the provider's category.

**The passive banner** appears within 100 ms of each zap, before the video starts, for 4 s: number, logo, name, clock, and now/next with a progress bar when EPG data exists (US-23). With two or more saved accounts the name is followed by the account playing, the **source line** ("Channel C · Backup", §4.11.1), so a grouped list's CH± (§4.6) always says where the channel comes from (on the phone and the tablet it is never cut for the name, §4.11.4). It never takes the focus, so a second Up zaps again.

**Zap rhythm:** the banner updates on every press; only the last channel is requested, 400 ms after the last press (US-20 AC3). "Starting…" appears in the banner after 500 ms; "Reconnecting… (2 of 3)" during recovery (US-24).

**The look of the list:** a side sheet from the inline-start edge, 860 TV px wide: the category's name with "‹" (Left opens the categories), then rows of 116 with the plate, the number, the channel's name and, under it, what is on. The one playing has the play mark; the focused one is filled and has its chevron. **Right opens the options sheet of that channel** (Favourite focused), as in Live TV (§4.6), instead of focusing a star.

**Channel list over the video (OK).** A side panel on the inline-start side shows the current list with the **playing channel focused** and marked ▶. Up/Down browse without changing channel; OK switches and closes; Right on a row opens the channel's options sheet; **Left opens the category panel** next to it (US-21 AC3); Back closes one panel at a time. It closes after 10 s without input (US-21 AC4). The video keeps playing. A grouped entry (§4.6) doesn't wait for a slow account: the channels already in show after about a second, with §4.6's line at the list's foot, and the rows on screen stay where they are when the rest arrives. (`CHORE-LIVE-15`) An account left out is asked again each time the list opens, behind the rows. When none of an entry's accounts answers, the panel is about the first one asked, and **Replace details** opens that account's. (`CHORE-PLAYER-15`)

**The options sheet (Right; v2: the info panel).** It takes the focus, with the rows of the look above, in that order; **Audio and subtitles** only when tracks exist, **Sources** with two or more saved accounts (its rows are §4.11.7's; OK plays from that account). The channel list and the previous channel aren't in it: OK and Left do them; in pointer mode the table shows both as keys. While it's open, Up and Down move between the options and don't zap (CH+ and CH− still do); Back closes it. It closes after 10 s without input, like the list.

#### 4.11.4 Phone, Fold and laptop player
**The look** (OD-22)
- **Phone upright, live.** At the top four round keys of 48 px: Back at the start; sound, subtitles and ⋯ at the end (sound and subtitles when there is a choice; subtitles always on a film or an episode, where a file can be loaded, §4.11.1). The picture, 16:9 and as wide as the screen, stands still at the same place in every state. The table under it (356 px): the plate with what is on (`type-title-1`), the thread, the channel with its account under it and "ends at 22:00" at the end; then **Back to ‹the last channel›** with its plate (the name on a second line), **List**, **Full screen**, and at the end **the rocker**, one tall linen key of 104 × 142: up, "Channel", down. **The channel list isn't under the picture any more (J15):** **List** opens it as a bottom sheet over the table, the picture staying in sight and in its place. (The app of today opens it under the picture and moves the picture up for it. The rocker and the last channel do what it was mostly used for.)
- **Phone upright, film or episode.** The picture at the same place, the table lower (308 px): the title, the thread as seek bar with its dot under the thumb (48 px target), the time reached and "ends at 22:06"; −10, play or pause and +10 as three round keys of 64 px in the middle of the table; **Next episode** and **Episodes**, or the two film keys; Full screen.
- **Phone sideways.** The picture has the whole height. On a screen wider than 16:9 it leaves a dark band at each side, and **the round keys stand there:** Back at the start; sound, subtitles and ⋯ one under another at the end. Without bands the same keys lie on the picture, on their dark plates. The table is low (112 px plus the inset), its words and keys as wide as the picture: the title, the account and "ends at 22:06" on one line, the thread, one line of keys (live: the rocker lying down, List, Back to ‹the last channel›; a film: the time reached, its two film keys; Full screen last). −10, play and +10 stay in the middle of the picture on round dark plates. Panels are side sheets at the inline-end, rows of 48: 360 px, as the kit's, and the channel list 40 % of the screen from 360 to 480 px; the table hides while the list is open, which has no veil.
- **Fold open (J17).** The picture across the top in 16:9, still. It loses nothing: on a screen that is nearly square a 16:9 picture has this size in any case, between two black bands; the table and the list stand where the bands were. The round keys have a strip of 64 px above the picture. Under it two pages: the table's content on the first, without a List key; on the second, **always there while the Fold is upright**:
  - live: the channel list; its heading, the category's name, opens the categories;
  - an episode: the episodes, with the seasons in one line over them when there are two or more (`US-34b`; the same rows as the sheet of §4.11.1). So it has no Episodes key; turned wider than tall, where there is no second page, the key is there;
  - a film: "In the same category", the films of the list it was opened from (§4.11.8), and a tap plays one as Next film does. Without such a list: the film's own words, those of About this film (§4.8).
  - **They don't go away by themselves,** since they never cover the picture. After **8 s without a touch, while something plays,** the table and the list **dim to three quarters** (opacity 0.75, one fade; every word keeps 4.7:1 at least), so that the picture is the brightest thing in the room. **The next touch, anywhere, lights them again and does nothing else;** only a swipe on the picture acts at once, as before (§5.8). They stay lit while the picture is paused, starting or failing, and while a sheet is open. (A page can't tell that a screen reader is on; its focus lights them. UNVERIFIED.)
  - **For the picture alone: Full screen,** which gives it the whole screen; there the controls come and go as on a phone held sideways.
  - **Turned so that it is wider than tall,** the Fold has only about 250 px left under the picture: the table's words and keys stand there, and **List** opens the list as a side sheet, as on a phone held sideways. UNVERIFIED on the device.
- **Laptop.** As the TV, with −10, play and +10 always in the row, volume and full screen at its end; the table goes away after 5 s without the mouse moving (PRD US-42 AC2). Live, as built (`UI-18` a): §4.11.3's drawing with **List** and Full screen under Next; no −10, +10 or volume key.
- **The controls' states keep one height,** as on TV: the table's box is the same while a channel starts, plays, reconnects or fails. One thing makes it taller: the offers of a failure (§4.11.7). They come above the keys, so that nothing moves under the thumb; what Salon still looks for, or couldn't look at, stands on a line of its own under them, whose room is kept, so an offer that arrives moves none of the others. Each offer keeps its share of the room, and its account can always be read: why it isn't sure stands under it, smaller, and on a phone held sideways, where a share is small, the key says the account's name alone ("Play from …" is its accessible name).

```text
┌─ Phone · Player: live, upright ──────┐
│ (‹)                  (snd)(sub)(⋯)   │
│                                      │
│┌────────────────────────────────────┐│
││                                    ││
││           (live video)             ││
││                                    ││
│└────────────────────────────────────┘│
│                                      │
│╭────────────────────────────────────╮│
│  {logo}  The Match, live             │
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓●░░░░░░░░░░          │
│  Channel B · Backup   ends at 22:00  │
│  [ {logo} Back to Channel D ] ┌────┐ │
│                               │ ⌃  │ │
│  [ List ]    [ Full screen ]  │ Ch.│ │
│                               │ ⌄  │ │
│                               └────┘ │
└──────────────────────────────────────┘
```

**The rules of v2 that hold,** under the look above:
- **Portrait:** the video is in 16:9 (PRD §5.3); title, meta and controls stand in the table under it. Favourite and Open in VLC are in ⋯; the seasons and the episodes in **Episodes**.
- **Landscape:** the video fills the viewport with **our** overlay (UX-12). A tap shows or hides the controls (US-42 AC3). Controls: ‹ (close) and the keys beside the picture; −10 s, play/pause, +10 s in the centre; the title, the seek bar, the time, **Next episode** and **Episodes**, **Previous film** and **Next film** (films, two icon buttons, §4.11.8) or **List** (live) at the bottom. Live adds ▲ ▼ keys for next/previous channel (the rocker) and a **List** key that opens a side sheet.
- **The live keys stay whole on every width** (BUG-PLY-14): the rocker, **List**, **Back to ‹channel›** once there is a last channel, and Full screen, each at least 48×48. The last channel is its plate and its name, on a second line on an upright phone; a name too long is cut, its plate never is.
- **A film's and an episode's keys stay whole on every width too** (`UI-18` b): **Next episode** and **Episodes**, or **Previous film** and **Next film**, and Full screen, each at least 48×48. On an upright phone they share one line; when a film has both keys they say **Previous** and **Next** and Full screen is its icon alone, all named in full for screen readers. An episode's two keys keep their words, without their icons, and Full screen is its icon alone there too (`US-34b`).
- **Episodes** (`US-34b`) opens the sheet of §4.11.1: a bottom sheet on an upright phone, as high as its longest season needs, at most the sheet's height; a side sheet on a phone held sideways and on the laptop. A tap on a season shows its episodes, a tap on an episode plays it.
- **The live banner on a phone upright keeps one height and its clock while a channel starts** (`CHORE-PLAYER-15`): "Starting…" has a line of its own under the name, kept while it is empty; with two or more saved accounts it stands before the clock, on the account's line across the card. Only now and next, when they arrive, add their lines.
- **System full screen** (`webkitEnterFullscreen`) stays available from ⋯ (it hides our overlay).
- All touch targets are at least 48×48 (the PRD asks for 44); the centre buttons are 64.
- Video starts with sound after the user's tap on Play, which counts as the gesture iOS requires; `playsinline` is always set (research §3.3).
- **Touch gestures on the picture** (v0.1 since OD-14 item 2, `NAV-08` lite, US-42c; §5.8): a **double-tap on the left or right third** seeks −10 / +10 s, and each further tap within 0.7 s seeks 10 s more on that side (a tap in the middle third shows or hides the controls, as a single tap anywhere does); a **vertical swipe that starts on the right half** sets the volume where the browser lets the page set it (not on the iPhone, where the hardware buttons do); on **live**, a **sideways swipe** zaps: left for the next channel, right for the previous one; on a **film**, once the controls are gone, a longer one (a quarter of the picture) opens the next or the previous film (round 14, OD-17, §4.11.8; amended 2027-01-02), and a sideways drag over the table moves the time. A swipe that starts within 24 px of the left or right edge belongs to the system (Android's back gesture); a second finger ends the gesture. **Swipe down to close** and pinch stay Later.
- **With two or more saved accounts:** the source line follows the title ("The Long Film Title · Backup", in the table), and ⋯ has **Sources** (§4.11.7). The account is never cut to make room for the title: the title gives way, with an ellipsis. Only a nickname longer than half the line (the whole line on a phone upright) is cut. On a phone upright the account has a line of its own under the title, without the dot (BUG-PLY-14); in the banner it shares that line with the clock, and while a channel starts with "Starting…".

```text
┌─ Phone · Player: film, held sideways ────────────────────────────────────────────────────────────┐
│ (‹)     │                                                                              │   (snd) │
│         │                                                                              │         │
│         │                    («10)          (❚❚)          (10»)                        │   (sub) │
│         │                                                                              │         │
│         │                           (the whole picture)                                │   (⋯)   │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│         The Long Film Title   Backup                                      ends at 22:06          │
│         ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓●░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░          │
│         42:10                            [ |‹ Previous film ]  [ Next film ›| ]  (⤢)             │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

| English | Français |
|---|---|
| Back to ‹channel› | Revenir à ‹channel› |
| List · Channel · Full screen | Liste · Chaîne · Plein écran |
| Episodes (the key and its sheet) · Playing | Épisodes · En lecture |
| In the same category | Dans la même catégorie |

#### 4.11.5 Channel number entry (Later, designed now)
- **Where digit keys arrive** (CHiQ if G0a confirms, desktop): typing shows a box at the top end with the digits and the matching channel's name ("12_ · Channel C"); the switch happens 1.5 s after the last digit, or at once on OK. An unknown number shows "No channel 412" for 2 s.
- **On LG** (no digit keys): a **123** button in the channel list header opens an on-screen number pad (3×4 grid: digits, ⌫ delete, OK). Focus starts on 1.
- Zapping by number stays within the full channel numbering, not the current category.

```text
┌─ TV · Later: number entry: digits box (left), LG on-screen number pad (right) ───────────────────┐
│                                                    ┌────────────────┐   ┌──────────────────┐     │
│                                                    │ 12_            │   │ ╔═══╗            │     │
│                                                    │ Channel C      │   │ ║ 1 ║  2    3    │     │
│                                                    └────────────────┘   │ ╚═══╝            │     │
│                                                                         │   4    5    6    │     │
│                                                                         │   7    8    9    │     │
│                                                                         │   ⌫    0    OK   │     │
│                                                                         └──────────────────┘     │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### 4.11.6 Player states
| State | What shows | Focus |
|---|---|---|
| Starting | Banner (live) or title (VOD) at once; "Starting…" spinner after 500 ms; **Cancel** with Back | Stays where it was |
| Playing | Video; controls on demand | Seek bar (VOD) or none (live) |
| Paused (VOD) | Controls stay visible, no auto-hide | Seek bar |
| Reconnecting | Small "Reconnecting… (2 of 3)" chip at the top end; video frame frozen. Play or Pause stays, alone, and says how the stream will open (§5.8) | Unchanged; zap or Back cancels (US-24 AC3) |
| A panel pressed before its part of the app is there (`CHORE-SIZE-18`: the first seconds, on a slow network) | Small "Loading…" chip at the top end; the picture plays on. The panel opens by itself, once; the last press wins. A part that doesn't come: "Part of Salon didn't load. Check this device's connection to the home server, then try again." for 8 s, and the next press asks again | Unchanged; Back takes the press back |
| Failed | What happened, where the picture was; the player's keys stay (§4.14; OD-14 item 3, US-51c) | **Choose the source** when other accounts are asked (§4.14); else **Try again**, or the condition's own first action (§4.14.2) |
| Ended | An episode: the next episode's card, then it starts. A film: the wall says it has ended and names the next one, which waits; the keys are on the table (§4.11.2) | **Play now** · **Play next film** |
| Looking (failed, "Ask me", two or more saved accounts) | The table's first line: "Looking in your other accounts… Back to stop.", then where copies are, or "Not in your other accounts" (§4.11.7) | Unchanged |
| Trying ("Switch automatically") | "‹nickname› takes over" on the wall, the accounts as stops on the table; a copy that plays brings the picture and the notice (§4.11.7) | Unchanged; a zap, Back or Stop cancels the run |
| No source left | "‹Channel B› doesn't answer", the accounts tried and why each failed; the same keys (§4.14) | **Try again**, unless the remote was used since the failure |
| Stopped (a channel, the player still open: another app, a copied link, the page hidden, "Still watching?") | "Playback stopped" in the place of the failure's words, **Play again** in the place of Try again; the same keys; CH+/CH−, a swipe and the last channel zap from that channel (`BUG-PLY-13`) | Play again |
| Released (page hidden) | Nothing plays; on return, the detail page or Live list shows, with **Resume** focused | — |


#### 4.11.7 Sources (two or more saved accounts)
**Purpose:** when a film, an episode or a channel fails on one account, play it from another saved account, with the household seeing which (US-65, OD-14 item 1, [ADR-0020](adr/0020-several-accounts-together.md) §3). Settings → Playback → **When a stream fails** chooses how (§4.12): **Switch automatically** (the default, J9; a household that has chosen keeps its choice), **Ask me** or **Do nothing**. Nothing here shows with one saved account, or for another app (VLC, Copy link).

**Rules**
- **It starts after the same-account tries** (US-24's three, US-46's), on the failures another account can help with: the stream failed, the title was removed, the account is busy (in use elsewhere), expired, disabled or refused, the provider is down or unreachable, the format can't play here. Never when this device is offline.
- **The failure's screen** is §4.14's: the words where the picture was, the player's keys on the table, with **Choose the source** first when other accounts are asked. The table's first line says what is done about the source. It is never focusable, and it is empty with "Do nothing".
- **Ask me:** nothing plays by itself. The first line says "Looking in your other accounts… Back to stop.", then where a copy is ("Also in “Backup” and “Spare”") or "Not in your other accounts". That last one is said only when every other account was looked at whole; when one was not, or was left out (in use elsewhere, not reachable, expired, disabled, login missing), "Not found. Some accounts couldn't be searched entirely." (`CORE-21`). For a channel it is always the second, because only the categories of the same name are read (until `CORE-21c`). **Choose the source** (focused) opens the list below on the surest copy, so playing it is OK, OK, as many presses as today's offer. **For a finger or a mouse the offers stand as keys over the others, as today:** up to 3, "Play from “‹nickname›”", the ones that aren't sure labelled ("Year unknown", "Language not stated", "Other language version"); one tap plays. **Each shows as soon as it is found, and no key of the panel moves while it is there** (`CORE-21b`): the panel has the room of its offers from the start, the line that says that Salon is looking stands in the first place that is free, and the next offer comes under the ones there. Try again, Back, Details and Other sources… stay where they are, whatever comes. On an upright phone or tablet Other sources… stands over the offers, because the panel may be longer than a phone's screen: what is in sight is what there is. The third place waits for a sure match until every account has answered; then the places left go to the best of the others. With three offers the look is over. When all are there at once, they stand with the sure matches first. The TV has no such line of keys because Up and Down change channel there. A copy that fails brings the others back without it; the screen keeps the first failure's words.
- **Switch automatically:** the wall says "‹nickname› takes over" while copies are tried one after another (sure matches only, at most 3; not a film's or an episode's copy that failed since the player was opened), and the table's first line shows the accounts as stops (§4.14). The accounts on a server that has just failed come after the others (`CORE-21`). The first try starts 2 s after the first sure match was found, so that a better one may come (another server, then a copy named 4K), or at once when every account has answered (`CORE-21b`). A copy that plays brings the picture back with the **notice**, "Now playing from “‹nickname›”", for 4 s at the top, passive; the source line changes. When only copies that aren't sure are found, none is tried, and the line says where they are: "Perhaps in another account: see Other sources" (with §4.14's screen, "see Choose the source"). None plays: §4.14, no source left.
- **Do nothing:** the failure's words and the keys, **Try again** first, without Choose the source; no lookup, no offer.
- **Try again** always plays the first source again, from its own account.
- **With `US-71`, the same account's other version comes first** (OD-26, §4.7). A card opens the version named 4K, and this device may not play it. When a film or an episode doesn't start, or stops, and its account has another version of it in the same language, that one is next, before any other account. Nothing has to be looked for: it is there at once. (As built, `CORE-20`'s PR 4: the player does it for a film, on today's failure panel; PR 5: and for an episode, whose version is there once the list of its series is read; a card reaches it with `US-71`.)
  - *Switch automatically:* the wall says "Another version takes over"; the account keeps its one stop, which is "starting" again. The picture comes back at the same minute, with the notice "Now playing another version"; the source line stays, because the account does. If that version doesn't start either, the other accounts follow, with two tries left; the failure's words and **Try again** are then that version's. When the first version had already shown its picture, now or another day, they stay the first one's: the title keeps to the version that played.
  - *Ask me:* the first line says "Another version in “Trial Monday”", and the other accounts are added to it as they are found. "Play another version" is the first of the three offers; when only one of the two versions says its language, it adds "Language not stated" (Switch automatically leaves that one out). On the TV, Choose the source opens the list on it: OK, OK, as for any offer.
  - *Do nothing:* nothing follows.
  - **In the list** the other versions of the first account are rows right under its own ("Playing" or "Try again"), as those of the other accounts are under theirs.
  - **Never when the account itself is the cause** (in use elsewhere, expired, disabled, refused, not reachable): it would refuse the other version too, so the other accounts come at once.
- **One list, one name: Sources.** First the source playing ("Playing") or the one that failed ("Try again"), then every other saved account in the user's order, **one row per account,** with its state in a word at the end when it has one ("Looking…", "Not found", "Not looked at entirely", "Too big for this device", "Didn't answer", "Expired", "Disabled", "Login missing", "In use elsewhere"). OK on a row plays from that account. Where an account has several copies, or one that isn't a sure match, they are the rows, under its name: each with the copy's own name (so "HD" or "VOSTFR" shows) and its label. "In use elsewhere" (another screen refused it a few minutes ago) can still be chosen: try first. The foot line says how copies are found. Results fill in as they come; an account that doesn't answer keeps nobody else waiting (`CORE-21b`).
- **Where it stands.** On the TV, the laptop and the Fold **in the side sheet itself, under the heading Sources:** the player's options on a channel, its More on a film or an episode, More on a film's page, the channel's sheet in Live TV (§4.6). On the phone those have **one row, Sources,** which opens the list as a bottom sheet (on a film's page it is a key of the table). (As built by `UI-18` a, a channel's options have that one row on the laptop and the Fold too: no account is asked for a copy before the list is opened.) While something starts, plays or has failed, so under **Do nothing** too. After a failure **Choose the source** opens the list alone, in a sheet headed "Sources" with the title under it, on the first copy not tried yet.
- **The other accounts are searched** when the remote reaches the list, or, with a finger or a mouse, when the sheet that shows it opens: Favourite, in the same sheet, asks nobody anything.
- **Choosing a copy** plays it, as an offer does: the playing or failed stream stops first (one stream per screen), and the notice and the source line follow. Choosing the first source's row is Try again.
- **On a grouped Live TV row** (§4.6), the list has the row's sources at once, with no search.
- **Resume, Favourites and Continue watching** follow the title chosen first: a copy's position is saved for the first source, so Home resumes it as before. With `US-71` the other accounts' libraries that have the title get the same place when it is left (§4.7), and **a version of the same card that the person chooses is the title chosen from then on:** once it plays, its position is its own, the card opens it the next time, and Try again, Back and the next episode are its account's. The same holds for the same account's other version, once it plays in the place of one that didn't start. A copy of another account that Switch automatically plays, one that isn't on the card ("Year unknown") and, with one account chosen, any copy stay as before.

**Focus (TV)**
- The focus is given once, when the failure shows, and nothing that arrives later moves it (the one exception: no source left, §4.14). Left and Right walk the keys, Up and Down change channel.
- Choose the source opens the list with the focus on the first copy not tried yet, else the first account row; Up and Down walk the rows, OK plays, Back closes the sheet and returns the focus to what opened it.
- The notice never takes the focus.

| Where | English | Français |
|---|---|---|
| The key | Choose the source | Choisir la source |
| The table's first line, while looking (copies already found stand with it) | Looking in your other accounts… Back to stop. | Recherche dans vos autres comptes… Retour pour arrêter. |
| … when a copy is found | Also in “‹nickname›” and “‹nickname›” | Aussi dans « ‹nickname› » et « ‹nickname› » |
| … when the same account has another version (`US-71`) | Another version in “‹nickname›” · Another version in “‹nickname›”, also in “‹nickname›” | Une autre version dans « ‹nickname› » · Une autre version dans « ‹nickname› », aussi dans « ‹nickname› » |
| An offer | Play from “‹nickname›” | Lire depuis « ‹nickname› » |
| An offer, the same account's other version (`US-71`; on the film's page too, §4.8) | Play another version | Lire une autre version |
| An offer, not a sure match | Play from “‹nickname›” · Year unknown | Lire depuis « ‹nickname› » · Année inconnue |
| The labels | Year unknown · Language not stated · Other language version | Année inconnue · Langue non précisée · Autre version linguistique |
| … when nothing is found | Not in your other accounts | Introuvable dans vos autres comptes |
| … and an account couldn't be searched whole, or at all | Not found. Some accounts couldn't be searched entirely. | Introuvable. Certains comptes n'ont pas pu être parcourus en entier. |
| … when only copies that aren't sure are, switching automatically | Perhaps in another account: see Other sources | Peut-être dans un autre compte : voir Autres sources |
| Switching automatically | ‹nickname› takes over / ‹Channel B› doesn't answer on ‹nickname› | ‹nickname› prend le relais / ‹Channel B› ne répond pas chez ‹nickname› |
| The same, to the same account's other version (`US-71`) | Another version takes over / The first one doesn't start on ‹nickname› · The first one stopped on ‹nickname› | Une autre version prend le relais / La première ne démarre pas chez ‹nickname› · La première s'est arrêtée chez ‹nickname› |
| A stop's state | doesn't answer · starting · in reserve · in use on another screen · not found there | ne répond pas · démarre · en réserve · déjà pris sur un autre écran · introuvable |
| Under it, a film or an episode that had been begun | Your place is kept, at ‹56 min› | Votre place est gardée, à ‹56 min› |
| No source left | ‹Channel B› doesn't answer / Salon tried ‹nickname›, ‹nickname› and ‹nickname› | ‹Channel B› ne répond pas / Salon a essayé ‹nickname›, ‹nickname› et ‹nickname› |
| The same, a film or an episode (there ‹title› is the series' name, and the sentence starts with "Season 2, episode 4") | ‹title› doesn't start / Salon tried ‹nickname›, ‹nickname› and ‹nickname› | ‹title› ne démarre pas / Salon a essayé ‹nickname›, ‹nickname› et ‹nickname› |
| The notice | Now playing from “‹nickname›” | Lecture depuis « ‹nickname› » |
| The notice, the same account's other version (`US-71`) | Now playing another version | Lecture d'une autre version |
| The source line | ‹title› · ‹nickname› | ‹title› · ‹nickname› |
| The list's heading, the phone's row, the title of its sheet | Sources | Sources |
| The list, the source playing / failed | Playing · Try again | En lecture · Réessayer |
| The list, an account's state | Looking… · Not found · Not looked at entirely · Too big for this device · Didn't answer · Expired · Disabled · Login missing · In use elsewhere | Recherche… · Introuvable · Pas parcouru en entier · Trop volumineuse pour cet appareil · Pas de réponse · Expiré · Désactivé · Identifiants manquants · Utilisé ailleurs |
| The list's foot line | Salon finds copies by their name. A copy may differ slightly. | Salon trouve les copies par leur nom. Une copie peut différer un peu. |

```text
┌─ TV · A channel fails, "Ask me": the words on the wall, the player's keys on the table ──────────┐
│  Channel B                                                                  .-────-.       21:14 │
│  doesn't answer                                                           /        \             │
│  We tried 3 times. The channel may be down at the provider.              │  {logo}  │  (veiled)  │
│                                                                          │          │            │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│                                                                                                  │
│  Also in “Backup” and “Spare”                                                                    │
│                                                                                                  │
│  ╔═══════════════════╗ ┌───────────┐           ┌──────┐ ┌─────────────┐ ┌──────────┐ ┌────────┐  │
│  ║ Choose the source ║ │ Try again │           │ List │ │ ⌄ Channel ⌃ │ │ ⇄ {last} │ │ ⋯ More │  │
│  ╚═══════════════════╝ └───────────┘           └──────┘ └─────────────┘ └──────────┘ └────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · A channel fails, "Switch automatically": the next account takes over ──────────────────────┐
│  Backup                                                                     .-────-.       21:14 │
│  takes over                                                               /        \             │
│  Channel B doesn't answer on Trial Monday                                │  {logo}  │  (veiled)  │
│                                                                          │          │            │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  (x)───────────────────────────(●)───────────────────────────( )                                 │
│  Trial Monday                  Backup                        Spare                               │
│  doesn't answer                starting                      in reserve                          │
│                                                                                                  │
│  ╔═══════════════════╗ ┌───────────┐           ┌──────┐ ┌─────────────┐ ┌──────────┐ ┌────────┐  │
│  ║ Choose the source ║ │ Try again │           │ List │ │ ⌄ Channel ⌃ │ │ ⇄ {last} │ │ ⋯ More │  │
│  ╚═══════════════════╝ └───────────┘           └──────┘ └─────────────┘ └──────────┘ └────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · No source left: the same keys, in the same places ─────────────────────────────────────────┐
│  Channel B                                                                  .-────-.       21:14 │
│  doesn't answer                                                           /        \             │
│  Salon tried Trial Monday, Backup and Spare                              │  {logo}  │  (veiled)  │
│                                                                          │          │            │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  (x)───────────────────────────(x)───────────────────────────(x)                                 │
│  Trial Monday                  Backup                        Spare                               │
│  doesn't answer                in use on another screen      doesn't answer                      │
│                                                                                                  │
│  ┌───────────────────┐ ╔═══════════╗           ┌──────┐ ┌─────────────┐ ┌──────────┐ ┌────────┐  │
│  │ Choose the source │ ║ Try again ║           │ List │ │ ⌄ Channel ⌃ │ │ ⇄ {last} │ │ ⋯ More │  │
│  └───────────────────┘ ╚═══════════╝           └──────┘ └─────────────┘ └──────────┘ └────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · Choose the source (a film; Trial Monday failed) ───────────────────────────────────────────┐
│                                                    ┌────────────────────────────────────────────┐│
│                     (the failure's words)          │ Sources                                    ││
│                                                    │ The Long Film Title (2019)                 ││
│                                                    │                                            ││
│                                                    │ Trial Monday                   Try again   ││
│                                                    │ ────────────────────────────────────────── ││
│                                                    │ Backup                                     ││
│                                                    │╔══════════════════════════════════════════╗││
│                                                    │║ The Long Film Title (2019) HD            ║││
│                                                    │╚══════════════════════════════════════════╝││
│                                                    │  The Long Film Title VOSTFR                ││
│                                                    │  Other language version                    ││
│                                                    │ Spare                                      ││
│                                                    │  The Long Film Title                       ││
│                                                    │  Year unknown                              ││
│                                                    │ Old trial                       Expired    ││
│                                                    │ Fourth                          Looking…   ││
│                                                    │ Salon finds copies by their name.          ││
│                                                    │ A copy may differ slightly.                ││
│                                                    └────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · A copy plays: the notice (Switch automatically, or an offer chosen) ───────────────────────┐
│ ‹ The Long Film Title (2019) · Backup                                                    21:40   │
│                          ┌──────────────────────────────────────────┐                            │
│                          │ ⓘ Now playing from “Backup”              │                            │
│                          └──────────────────────────────────────────┘                            │
│                                       (video plays)                                              │
│                                                                                                  │
│ (4 s, passive, never focused; the top bar keeps the source line)                                 │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Live failed, "Ask me" ──────┐
│  (‹)                           (⋯)   │
│┌────────────────────────────────────┐│
││  Channel B doesn't answer          ││
││  We tried 3 times. The channel may ││
││  be down at the provider.          ││
│└────────────────────────────────────┘│
│                                      │
│╭────────────────────────────────────╮│
│  Also in your other accounts         │
│  [ Play from “Backup”             ]  │
│  [ Play from “Spare”              ]  │
│    Language not stated               │
│  [ Choose the source ] [ Try again ] │
│  [ {last} Back to Channel D ] ┌────┐ │
│                               │ ⌃  │ │
│  [ List ]    [ Full screen ]  │ Ch.│ │
│                               │ ⌄  │ │
│                               └────┘ │
└──────────────────────────────────────┘
```

```text
┌─ Phone · Sources ────────────────────┐
│ ┌──────────────────────────────────┐ │
│ │ Sources                      (✕) │ │
│ │ The Long Film Title (2019)       │ │
│ │ Backup                  Playing  │ │
│ │ ──────────────────────────────── │ │
│ │ Trial Monday                     │ │
│ │ Spare                            │ │
│ │   The Long Film Title            │ │
│ │   Year unknown                   │ │
│ │ Fourth          In use elsewhere │ │
│ │ Old trial               Expired  │ │
│ │ Salon finds copies by their      │ │
│ │ name. A copy may differ slightly.│ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · Choose the source (live; the Fold 4 unfolded) ─────────────┐
│                         ┌──────────────────────────────────────────┐ │
│                         │ Sources                                  │ │
│                         │ Channel B                                │ │
│    (the player,         │ Trial Monday                  Try again  │ │
│    under the veil)      │ ──────────────────────────────────────── │ │
│                         │ Backup                                   │ │
│                         │ Spare                                    │ │
│                         │   Channel B                              │ │
│                         │   Language not stated                    │ │
│                         │ Fourth                     Didn't answer │ │
│                         │ Salon finds copies by their name.        │ │
│                         │ A copy may differ slightly.              │ │
│                         └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

#### 4.11.8 Previous and next film (US-70, OD-17, round 14)
**Purpose:** move to the next film of the category from the player, as on live TV, without going back to the grid.

**Rules**
- **The list** is the one the person came from: the grid with its category, its sort and its filters, as it stood when the film was opened. A film opened from anywhere else (Home, Continue watching, a favourite, search, a reload) uses **its own category, in the provider's order**, read once the film is playing and **filtered as the Movies grid is**: a film Movies hides (marked adult while **Show adult categories** is off, US-49 AC1) isn't in it, so no button, key or swipe opens one. Under All accounts it's the category of the account the film comes from (§4.7); with `US-71` it's the category's cards.
- **Controls**

  | Device | Next film | Previous film |
  |---|---|---|
  | Phone, tablet | **›\|** in the bottom bar, before Full screen; or, once the controls are gone, a long swipe to the left on the picture (§5.8) | **\|‹**, just before it; or a swipe to the right |
  | TV remote with channel keys (CHiQ) | CH+, or the button | CH−, or the button |
  | TV remote without them (LG) | The key **Next film** | In More, after Favourite (J7) |
  | A pointer (LG) | The key **Next film** | A key too, before it: every action needs a target (§5.6) |
  | Desktop | **Next ›\|** in the button row, or PageUp | **\|‹ Previous**, or PageDown |

- **One press, one film.** The new title shows at once (top bar, and "Starting…" after 500 ms). Presses in a row move through the list, and **only the film showing 400 ms after the last press is opened**, as in a zap (§4.11.3). The film playing goes on until then; then it stops, its position is saved, and the next one starts (one stream, the same lease).
- **Each film opens where it was left,** as from its page: from its resume point, else from the start. A film swiped away by mistake is one swipe back, at the same place.
- **The ends don't wrap** (a film list is a shelf, not a dial). At the first film there's no Previous button, at the last one no Next; the key or the swipe says "This is the last film in this category", 2 s, and nothing stops.
- **When there's no list:** one film alone, a category too big for this device, one that didn't load, or a film playing that Movies itself hides (after a reload). Then neither button shows and the keys and the swipe do nothing.
- **A failure keeps them** (§4.14): on the TV **Next film** is a key and Previous film is in More, everywhere else both are keys. So a film this device can't play can be passed with one press.
- **Back** leaves the player for the page of **the film now playing**, and from there the grid, with the focus on that film (§5.5).
- **Episodes** keep **Next episode**, **Episodes** and their card (§4.11.2). CH± and the sideways swipe stay unused there.

| Where | English | Français |
|---|---|---|
| The TV's key | Next film | Film suivant |
| The buttons on the desktop | Previous · Next | Précédent · Suivant |
| Their names (screen readers, tooltips, the icon buttons) | Previous film · Next film | Film précédent · Film suivant |
| … with the title | Next film: ‹title› · Previous film: ‹title› | Film suivant : ‹title› · Film précédent : ‹title› |
| At the ends | This is the last film in this category · This is the first film in this category | C’est le dernier film de cette catégorie · C’est le premier film de cette catégorie |

**On the TV Next film is a key in sight** (J7), after Audio and Subtitles and before More: Down, Right, Right, OK. **Previous film is in More,** after Favourite. CH+ and CH− stay the shortcuts of both. The focus stays on Next film after a press, so OK, OK moves two films on; at the last film the key goes away and the focus moves to More. If the row doesn't fit, Next film keeps its icon and loses its word; its name stays for screen readers. With CH± the controls show for 5 s with the focus on the seek bar, as after any key.

**On the laptop** the button row keeps both: **|‹ Previous** and **Next ›|** sit after Favourite and before ⋯. If the row doesn't fit (French, with both menus), these two keep their icons and lose their words. After a press the keyboard's focus stays on the button pressed; if that button goes away (the end of the list), it moves to the other one.

```text
┌─ Laptop · A film opened with Next (the button, or PageUp) ───────────────────────────────────────┐
│ ‹ The Second Film (2021)                                                                21:40    │
│                                                                                                  │
│                                                                                                  │
│                                         Starting…                                                │
│                                                                                                  │
│                                                                                                  │
│   ╔══════════════════════════════════════════════════════════════════════════════════╗           │
│   ║ ▶   ▓▓▓▓▓▓●░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  −1:34:30          ║           │
│   ╚══════════════════════════════════════════════════════════════════════════════════╝           │
│ [ «10 ] [ ▶ ] [ 10» ] [ Audio ▾ ] [ Subtitles ▾ ] [ ☆ ] [ |‹ Previous ] [ Next ›| ] [ ⋯ ]        │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Player: a sideways swipe ───┐
│ ┌──────────────────────────────────┐ │
│ │ ⌄                             ⋯  │ │
│ │                                  │ │
│ │        ◄──────  (finger)         │ │
│ │                                  │ │
│ │       The Second Film (2021)     │ │
│ │            Starting…             │ │
│ │                                  │ │
│ │ 12:30 ▓●░░░░░ −1:34:30  |‹ ›|  ⤢ │ │
│ └──────────────────────────────────┘ │
│ The Second Film                      │
│ 2021 · 1 h 47 min                    │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · Player: film (the Fold 4 unfolded, landscape) ─────────────┐
│ ‹   The Long Film Title                          Audio  Subtitles  ⋯ │
│                                                                      │
│                                                                      │
│              «10              ❚❚              10»                    │
│                                                                      │
│                                                                      │
│ 42:10  ▓▓▓▓▓▓▓▓▓▓▓●░░░░░░░░░░░░░░░░░  −1:09:50   [ |‹ ]  [ ›| ]   ⤢  │
└──────────────────────────────────────────────────────────────────────┘
```

### 4.12 Settings (S17) and About (S19)
**Purpose:** few, plain settings with sensible defaults (research §1.5: avoid settings-first apps).

**The look** (OD-22)
- **TV:** the wall names the focused setting (`type-wall-2`) and says in one line what it does or what it is set to: the explanations of v2's Notes that people need are there, so the rows carry a name and a value only. The table (376): the sections at the start, the rows (96) beside them, the value at the end. **OK** on a switch turns it; on a choice of two or three it takes the next one on the spot (J12); from four on it opens a side sheet with the options, a tick on the one in use. The dot marks the open section only. One arrives on the sections, on the one open last (**Accounts** the first time); **Down** and **Up** open them, **Right** or OK goes into the rows, **Left** or **Back** back to the sections, then Home.
- **Fold open:** sections on the first page, rows on the second. **Phone:** one list of sections; each opens its own page with ‹ Back. Settings opens from the last row of the accounts' sheet (§4.4; J16), so its pages have no tabs in the table and no slot.
- **Laptop:** as the TV, and the wall also speaks of the row under the mouse; a choice opens its sheet. A window under 720 px has the phone's pages.
- **The wall's words** (`UI-19`): on a section, its name and its first rows' names, three at most; on a row, its name and its line. With the focus in the top line, or on something that has no words of its own, the last ones stay. On touch the line is under its row.
- **Addresses:** `#/settings` is the panes, or the phone's list; `#/settings/:section` is one section. A section that is one page only (Accounts alone, Diagnostics, About) opens that page from the phone's list.

**Sections and rows (v0.1)**

| Section | Rows | Notes |
|---|---|---|
| Accounts | Opens the Accounts manager (S07). With two or more saved accounts the pane also has **Live TV from every account** (switch, on). In the Android app, last: **Home server** ›, with its address or "None" | US-66, US-67, §4.12.4. The switch acts under All accounts only (§4.4, §4.6). Home server: §4.12.5 |
| Playback | **When Salon opens** (Home · the last channel; Home by default; J14) · **Autoplay next episode** (switch, on) · **When a stream fails** (two or more saved accounts: **Switch automatically**, the default, J9 · Ask me · Do nothing) · **Audio and subtitles** › | `SER-04`. When a stream fails: §4.12.4, US-66 (amended 2026-12-20, DOC-0020). The sound and subtitle preferences are in §4.12.2 (`PLY-05`, `PLY-06`, US-44 AC8) |
| Content | **Content languages** ›, with a summary ("Français, العربية, English, Subtitled · 214 of 351 shown") · **Hidden from Salon’s categories** ›, with how many (only when there are some): OK lists them by name, and the one chosen is back in its list (US-72) · **Show adult categories** (switch, off) · **Adult keywords** › | Content languages opens S20 in its Settings variant (§4.12.1, §4.17). "A PIN to protect this setting comes in a later version." (US-49 AC2). (amended 2026-12-07, OD-01) The **Hidden categories** and **Categories by prefix** rows are gone: showing and hiding categories both happen in the review list of S20 |
| Display | **Interface language:** Automatic · English · Français · **Interface mode:** Automatic (TV) · TV · Touch · Desktop | §4.12.3 (`I18N-02`, US-61 AC2) and `NAV-13`. Both keep the current screen (US-15 AC4) |
| Data and privacy | **Export library**, with its box · **Import library** (v0.2, `LIB-08`; phone and desktop only, a TV shows neither) · **Clear catalogue cache** · **Clear watch progress** · **Remove all accounts from this device** · **Reset app** | Export and Import: below the table (US-41). Each destructive row opens a confirmation that says what will be lost, with **Cancel** focused (US-53). **Under All accounts, with two saved accounts or more, Clear watch progress takes every saved account's** (`US-71`, OD-25), an ended one's too: its line says "Every saved account" and its confirmation names no account and says that the favourites are kept |
| Diagnostics | **Open diagnostics** › (S18), with its hint: "Formats played, key test, response times and last errors." | The row doesn't repeat the section's name (`CHORE-SCREEN-20`) |
| About | Name, version and build date, the disclaimer, open-source licences, "Salon sends nothing to anyone except your provider and your home server." When the home server has a key for the film database, last: **Film database** | US-54; US-73 AC6, below |

**Rules**
- **TV:** two panes. The section list on the inline-start side selects on focus; Right moves into the pane; Back from the pane returns to the section list; Back from the list goes to Home.
- **Phone:** a grouped list; each section opens as its own screen with ‹ Back.
- **About → Film database** (`CMP-06`; FR "Base de films"): a card under the licences' row, so that nothing moves when the home server's answer comes. It has a line in the app's language on what Salon asks and takes, **and, for the actors, when: TMDB learns which page was opened in this home, and when** (`UI-23`, [OD-36](decisions-log.md)), then TMDB's notice **word for word, in English in every language**, then `www.themoviedb.org` as text, not a link: "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB." TMDB's logo comes at the end of the title's line, smaller than Salon's own mark and in its own colours; on TV the page's dark stays around it when the card has the focus. The app's line ends by saying that this is the one exception to About's sentence above, "Salon sends nothing to anyone…". The card takes the focus, to be read with the remote, and does nothing on OK. **Without a key, without a companion or without an answer there is nothing at all.** A key that TMDB refuses is still a key: what it gave before is in use.
- **When Salon opens → The last channel** (J14, `PERS-05`, `UI-19c`): a fresh start opens the player on the channel watched last, with Home under it: one Back is Home, and the next does what it does there. It is the channel Home shows in "Continue" (one that played 60 s), from the account that has it, in the list it was watched from (§4.5; until 2027-01-02, in the favourites when it is one of them). **It is Home** when the page is reloaded (an update, Reset app), when its address names a screen (a link, the TV's code), at the first use, and when the channel can't be shown: its account deleted or, among several shown together, ended; its category hidden. With one account alone that has ended, the "Account expired" page shows instead (§4.14.2). A channel that doesn't play shows the player's own failure (§4.14), with Back to Home, once: the starts after it are Home until a channel has played. A browser may refuse sound before the first press: the player starts muted and says so, as anywhere ("Press OK for sound", §4.11). The row shows on every device; the choice stays on it (not in the export). Home asks a provider for nothing before Back shows it; the player reads the channel's list behind the picture (§4.11.3).
- Switches change at once (no Save button). The new state is announced ("Autoplay next episode, on").
- **Clear catalogue cache** keeps the content-language choices and the track preferences: they're settings, not cache (US-63 AC9). **Reset app** removes them with everything else, so the language step runs again after the next login.
- **Export library** (US-41, v0.2): the press makes `salon-backup-2026-12-23.json` and hands it to the browser's downloads; a file that holds the accounts is `salon-backup-with-passwords-2026-12-23.json`, so the household knows which one to delete. Under the row, what the file holds and that it names the provider's server; then the box **Include accounts (contains passwords)**, off each time Settings opens, with its warning while it is ticked. Ticking or unticking it takes the last export's line away: that file was made with the box as it was. The file carries the content-language choices and the track preferences (`LIB-08`).
- **Import library:** the press opens the system's file window; closed with no file, nothing happens. It says "Added 12 favourites and 5 resume points.", what was more recent, the choices that changed, what waits for an account this device doesn't have, and an account whose password differs, with **Replace details of “Backup”**; "Nothing new in this file." the second time. A file it refuses: "This file isn't a Salon backup. Nothing was changed." (or too big, from a newer Salon, damaged).
- **For both:** what came of it stays under the row and is announced; the focus stays on the row. A failure of the storage is a dialog (§4.14.1). One action of the section at a time: the row that runs says so. Settings left meanwhile, the outcome is a toast. The TV's layout has neither row, and a TV never has them: a remote can't drive a file window.

```text
┌─ TV · Settings (Content) ────────────────────────────────────────────────────────────────────────┐
│ Salon                                            21:40   ◷ 23 h 41 min      ● Trial Monday ▾     │
│  Home   Live TV   Movies   Series                                                 ┃⚙ Settings    │
│                                                                                                  │
│ ┌──────────────────────────┐   Content                                                           │
│ │ Accounts                 │   ╔══════════════════════════════════════════════════════════════╗  │
│ │ Playback                 │   ║ Content languages                                          › ║  │
│ ┃ Content                  ┃   ║ Français, العربية, English, Subtitled · 214 of 351 shown     ║  │
│ │ Display                  │   ╚══════════════════════════════════════════════════════════════╝  │
│ │ Data and privacy         │   ┌──────────────────────────────────────────────────────────────┐  │
│ │ Diagnostics              │   │ Show adult categories                                 [ Off ]│  │
│ │ About                    │   └──────────────────────────────────────────────────────────────┘  │
│ └──────────────────────────┘   A PIN to protect this setting comes in a later version.           │
│                                ┌──────────────────────────────────────────────────────────────┐  │
│                                │ Adult keywords                    xxx, adult, 18+, +18     › │  │
│                                └──────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Settings ───────────────────┐
│ ‹ Back          Settings             │
│ ┌──────────────────────────────────┐ │
│ │ Accounts                       › │ │
│ └──────────────────────────────────┘ │
│ Playback                             │
│ ┌──────────────────────────────────┐ │
│ │ Autoplay next episode     [ On ] │ │
│ ├──────────────────────────────────┤ │
│ │ Audio and subtitles            › │ │
│ └──────────────────────────────────┘ │
│ Content                              │
│ ┌──────────────────────────────────┐ │
│ │ Content languages              › │ │
│ │ 214 of 351 categories shown      │ │
│ ├──────────────────────────────────┤ │
│ │ Show adult categories    [ Off ] │ │
│ └──────────────────────────────────┘ │
│ Display · Data and privacy · …       │
│ ┌──────────────────────────────────┐ │
│ │ Diagnostics                    › │ │
│ │ About                          › │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

#### 4.12.1 Content languages
Settings → Content → **Content languages** opens S20 in its Settings variant (`#/settings/languages`): the same four switches and review list as the first-run step, with changes applied at once and **Reset to automatic** in place of **Save and continue** (US-63 AC10). The design is in §4.17.

#### 4.12.2 Audio and subtitles (`PLY-05`, `PLY-06`, US-44 AC4–AC8)
**Purpose:** the household says once which sound and subtitles it prefers, and the player picks them by itself when a film, episode or channel starts.

**Content, top to bottom**
1. **Sound, in order of preference:** Français · العربية · English (the default order, US-44 AC4).
2. **Subtitles for other languages** (switch, on), with the line "When the sound isn't in one of your languages, subtitles turn on by themselves." (US-44 AC5)
3. **Subtitles, in order of preference:** العربية · Français · English (the default order). The list stays visible and editable when the switch is off; its hint then reads "Used when you turn subtitles on in the player."
4. A closing line: "Changes apply from the next film or channel. A track you pick in the player is remembered for that title and wins over these orders." (US-44 AC7)

**Rules**
- Language names are written in their own language and script, with `lang` set (§7.6). Both lists always hold the same three languages; they can be reordered, never emptied (US-44 AC8).
- **Reordering without drag-and-drop.** Each row has two buttons at its inline-end, **↑ Move up** and **↓ Move down** (icon and word on TV; icon with an accessible name on the phone, 48 px each). P1: nothing depends on a gesture, so there's no drag in v0.1.
- **TV focus:** the three sound rows, the switch and the three subtitle rows form one vertical list (index-based, §5.3). Right from a row focuses its **Move up**, Right again **Move down**; Left goes back. OK moves the row by one place and **the focus stays on the same button of the moved row**, so pressing OK again keeps moving it. The new place is announced ("Français, 2 of 3").
- The first row's **Move up** and the last row's **Move down** are disabled: still focusable on TV, with the hint "Already first" or "Already last" (§2.8).
- Changes save at once, like other settings. The settings belong to the device (US-44 AC8).

```text
┌─ TV · Settings → Playback → Audio and subtitles ─────────────────────────────────────────────────┐
│ ‹ Back                                                                                           │
│ Audio and subtitles                                                                              │
│ Salon picks the sound and the subtitles by itself when something starts to play.                 │
│                                                                                                  │
│ Sound, in order of preference                                                                    │
│ ╔══════════════════════════════════════════════════════════════════╗                             │
│ ║ 1  Français                        [ ↑ Move up ] [ ↓ Move down ] ║                             │
│ ╚══════════════════════════════════════════════════════════════════╝                             │
│ ┌──────────────────────────────────────────────────────────────────┐                             │
│ │ 2  العربية                         [ ↑ Move up ] [ ↓ Move down ] │                             │
│ ├──────────────────────────────────────────────────────────────────┤                             │
│ │ 3  English                         [ ↑ Move up ] [ ↓ Move down ] │                             │
│ └──────────────────────────────────────────────────────────────────┘                             │
│ Subtitles for other languages                                     [ On ]                         │
│ When the sound isn't in one of your languages, subtitles turn on by themselves.                  │
│                                                                                                  │
│ Subtitles, in order of preference                                                                │
│ ┌──────────────────────────────────────────────────────────────────┐                             │
│ │ 1  العربية                         [ ↑ Move up ] [ ↓ Move down ] │                             │
│ ├──────────────────────────────────────────────────────────────────┤                             │
│ │ 2  Français                        [ ↑ Move up ] [ ↓ Move down ] │                             │
│ ├──────────────────────────────────────────────────────────────────┤                             │
│ │ 3  English                         [ ↑ Move up ] [ ↓ Move down ] │                             │
│ └──────────────────────────────────────────────────────────────────┘                             │
│ Changes apply from the next film or channel. A track you pick in the player is                   │
│ remembered for that title and wins over these orders.                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Audio and subtitles ────────┐
│ ‹ Back    Audio and subtitles        │
│ Sound, in order of preference        │
│ ┌──────────────────────────────────┐ │
│ │ 1  Français             [↑] [↓]  │ │
│ │ 2  العربية              [↑] [↓]  │ │
│ │ 3  English              [↑] [↓]  │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Subtitles for other              │ │
│ │ languages                 [ On ] │ │
│ └──────────────────────────────────┘ │
│ Subtitles, in order of preference    │
│ ┌──────────────────────────────────┐ │
│ │ 1  العربية              [↑] [↓]  │ │
│ │ 2  Français             [↑] [↓]  │ │
│ │ 3  English              [↑] [↓]  │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

#### 4.12.3 Interface language (`I18N-02`, US-61 AC2)
- Settings → Display → **Interface language** opens an options menu: **Automatic (‹English›)**, which shows what "automatic" resolves to on this device, then **English** and **Français**. Each option is written in its own language, with `lang` set, so VoiceOver reads it correctly.
- Automatic follows the device: French when the browser's language starts with `fr`, English otherwise.
- **On the TV** OK on the row takes the next one of the three on the spot (J12), and the value says it.
- Choosing applies **at once, without a reload**: the screen redraws in the new language, the focus stays on the same row, and the change is announced in the new language.
- The menu offers no Arabic until the Arabic interface (`I18N-03`, Later). The interface language and the content languages are independent (PRD §5.8): an English interface can show only Arabic categories (§4.17).


#### 4.12.4 When a stream fails, and Live TV from every account (US-66, US-67)
Both rows show only with **two or more saved accounts** ([ADR-0020](adr/0020-several-accounts-together.md) §3.1, §4.1). They are device settings, like the interface mode.

- **When a stream fails** (Playback): three choices, each with a help line, **Switch automatically** by default, for films, episodes and channels (J9: the owner's answer to what OD-15 item 4 left open). TV: one row with its value; OK takes the next one on the spot (J12), and the wall says its help line. Desktop: a popover with the three choices and a tick (the accessible name says "selected"). Phone and tablet: the three choices as a group on the Playback screen, the same tick. What each choice does: §4.11.7. The row is announced as "When a stream fails, Switch automatically".
- **Live TV from every account** (Accounts): a switch, **on** by default, with a help line. Off: under All accounts, Live TV shows the account in use's channels with the line "From “‹nickname›”" (§4.6). With one account chosen it changes nothing on screen, and its help line says so.

| Where | English | Français |
|---|---|---|
| The group's title | When a stream fails | Quand une lecture échoue |
| Choice (the default) | Switch automatically | Changer automatiquement |
| Its help | Salon plays a sure copy from another of your accounts. It may take a connection another screen is using. | Salon lit une copie sûre depuis un autre de vos comptes. Elle peut prendre une connexion qu'un autre écran utilise. |
| Choice | Ask me | Me demander |
| Its help | Salon finds copies in your other accounts and lets you choose. | Salon cherche des copies dans vos autres comptes et vous laisse choisir. |
| Choice | Do nothing | Ne rien faire |
| Its help | Salon shows what went wrong and looks nowhere else. | Salon affiche le problème et ne cherche nulle part ailleurs. |
| The switch | Live TV from every account | TV en direct de tous les comptes |
| Its help | Under All accounts, Live TV puts every account's channels together. | Avec Tous les comptes, la TV en direct réunit les chaînes de chaque compte. |
| Its help, one account chosen | Acts when All accounts is shown. | S'applique quand Tous les comptes est affiché. |
| The Accounts pane's link | Manage accounts › | Gérer les comptes › |

```text
┌─ TV · Settings → Playback (two or more saved accounts) ──────────────────────────────────────────┐
│ Salon                                    21:40   ◷ 23 h 41 min   ◫ All accounts ▾                │
│  Home   Live TV   Movies   Series                                        ┃⚙ Settings             │
│                                                                                                  │
│ ┌──────────────────────────┐   Playback                                                          │
│ │ Accounts                 │   ┌──────────────────────────────────────────────────────────────┐  │
│ ┃ Playback                 ┃   │ Autoplay next episode                                  [ On ]│  │
│ │ Content                  │   └──────────────────────────────────────────────────────────────┘  │
│ │ Display                  │   When a stream fails                                               │
│ │ Data and privacy         │   ╔══════════════════════════════════════════════════════════════╗  │
│ │ Diagnostics              │   ║ (●) Switch automatically                                     ║  │
│ │ About                    │   ║     Salon plays a sure copy from another of your accounts.   ║  │
│ └──────────────────────────┘   ║     It may take a connection another screen is using.        ║  │
│                                ╚══════════════════════════════════════════════════════════════╝  │
│                                ┌──────────────────────────────────────────────────────────────┐  │
│                                │ ( ) Ask me                                                   │  │
│                                │     Salon finds copies in your other accounts and lets you   │  │
│                                │     choose.                                                  │  │
│                                └──────────────────────────────────────────────────────────────┘  │
│                                ┌──────────────────────────────────────────────────────────────┐  │
│                                │ ( ) Do nothing                                               │  │
│                                │     Salon shows what went wrong and looks nowhere else.      │  │
│                                └──────────────────────────────────────────────────────────────┘  │
│                                Audio and subtitles ›                                             │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Settings → Playback ────────┐
│ ‹ Settings        Playback           │
│ ┌──────────────────────────────────┐ │
│ │ Autoplay next episode     [ On ] │ │
│ └──────────────────────────────────┘ │
│ When a stream fails                  │
│ ┌──────────────────────────────────┐ │
│ │ (●) Switch automatically         │ │
│ │     Salon plays a sure copy from │ │
│ │     another of your accounts. It │ │
│ │     may take a connection        │ │
│ │     another screen is using.     │ │
│ ├──────────────────────────────────┤ │
│ │ ( ) Ask me                       │ │
│ │     Salon finds copies in your   │ │
│ │     other accounts and lets you  │ │
│ │     choose.                      │ │
│ ├──────────────────────────────────┤ │
│ │ ( ) Do nothing                   │ │
│ │     Salon shows what went wrong  │ │
│ │     and looks nowhere else.      │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Audio and subtitles            › │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

```text
┌─ Phone · Settings → Accounts ────────┐
│ ‹ Settings        Accounts           │
│ ┌──────────────────────────────────┐ │
│ │ Manage accounts                › │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Live TV from every account [ On ]│ │
│ │ Under All accounts, Live TV puts │ │
│ │ every account's channels         │ │
│ │ together.                        │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · Settings → Playback (the Fold 4 unfolded) ─────────────────┐
│ ┃⌂     ‹ Settings                 Playback                           │
│ Home   ┌──────────────────────────────────────────────────────────┐  │
│        │ Autoplay next episode                             [ On ] │  │
│  ▶     └──────────────────────────────────────────────────────────┘  │
│ Live   When a stream fails                                           │
│        ┌──────────────────────────────────────────────────────────┐  │
│  ▦     │ (●) Switch automatically                                 │  │
│Movies  │     Salon plays a sure copy from another of your         │  │
│        │     accounts. It may take a connection another screen    │  │
│  ▤     │     is using.                                            │  │
│Series  ├──────────────────────────────────────────────────────────┤  │
│        │ ( ) Ask me                                               │  │
│        │     Salon finds copies in your other accounts and lets   │  │
│        │     you choose.                                          │  │
│        ├──────────────────────────────────────────────────────────┤  │
│        │ ( ) Do nothing                                           │  │
│        │     Salon shows what went wrong and looks nowhere else.  │  │
│        └──────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

#### 4.12.5 Home server, in the Android app (`AND-03`; ADR-0021 §3.4)
On the web the page comes from the home server, so there is nothing to ask. The Android app starts without one and has no address of its own, so the person types it, when a feature needs it: Settings → Accounts → **Home server** (`#/settings/server`), **Receive from my phone** on a TV and **Receive from another device** on a phone (§4.1, §4.3), **Type the server’s address** in Search (§4.10).

- **The page** has the account form's look (§4.2): the title, what the server gives, one field, one key (in the slot on touch). On the TV the field is focused without its keyboard, OK opens it, and its Done asks the server at once; with the field emptied, Done only goes to the key. The field is high enough to stay above the keyboard.
- **As little typing as possible:** the name or the numbers are enough. Without `http://` or `https://` both are asked, and `http` wins when both answer. Without a port it is the usual one (80, 443); another one is typed. The placeholder is `salon.example` and nothing else.
- **Kept only once Salon's server has answered.** Then Salon starts again by itself, since every part of it reads the address at the start. An address that isn't right stays in the field, with the reason under it, and the focus comes back to it; without a network the focus stays on the key, to try again.
- **No server any more:** with the field emptied, the key says so, and that key alone does it: somebody may empty the field to type another address. It keeps its words until Salon has started again.

| Where | English | Français |
|---|---|---|
| The title, the row | Home server | Serveur de la maison |
| The row's line | Searches everything your accounts have, and sends accounts from one device to another. | Cherche dans tout ce que contiennent vos comptes, et envoie des comptes d’un appareil à l’autre. |
| The page's first line | Salon’s server at home makes two things possible: searching everything your accounts have, and sending accounts from one device to another. Salon plays without it too. | Le serveur de Salon à la maison permet deux choses : chercher dans tout ce que contiennent vos comptes, et envoyer des comptes d’un appareil à l’autre. Salon fonctionne aussi sans lui. |
| The field | Address of the home server · The one that opens Salon in a browser at home. Salon adds http by itself. | Adresse du serveur de la maison · Celle qui ouvre Salon dans un navigateur à la maison. Salon ajoute http tout seul. |
| The key | Use this server · Asking the server… · Use no server | Utiliser ce serveur · Connexion au serveur… · N’utiliser aucun serveur |
| It answered | Salon’s server answered. Salon starts again with it… | Le serveur de Salon a répondu. Salon redémarre avec lui… |
| Not an address | Salon can’t use this address. Type only its name or its numbers, and its port if it has one. | Salon ne peut pas utiliser cette adresse. Saisissez seulement son nom ou ses chiffres, et son port s’il y en a un. |
| Something else answers, or the server's helper is off | Something answers at this address, but not Salon’s server. Check the port, or try again later. | Quelque chose répond à cette adresse, mais pas le serveur de Salon. Vérifiez le port, ou réessayez plus tard. |
| Nothing answers | Nothing answers at this address. Check it, and that this device is on your home network. | Rien ne répond à cette adresse. Vérifiez-la, et vérifiez que cet appareil est sur le réseau de la maison. |
| No network | This device has no network. Check its Wi-Fi, then try again. | Cet appareil n’a pas de réseau. Vérifiez son Wi-Fi, puis réessayez. |
| In Search | With a home server, everything your accounts have is searched. · Type the server’s address | Avec un serveur de la maison, la recherche porte sur tout ce que contiennent vos comptes. · Saisir l’adresse du serveur |

### 4.13 Diagnostics (S18) and Account status (S08)
**Purpose:** let the owner see what the device and the account can do, without exposing secrets (US-50, US-52).

**The look** (OD-22): the plain stage. Rows of facts, the name in secondary words at the start and the value at its side in primary ones; the page's keys (Check now, Show report; Test the keys on TV) at the top end. No wall, no window, no ornament: these are the only screens that look like a form.

**Account status rows:** status · expiry date and countdown · trial · connections (active only when the provider sends it, G0-13) · allowed formats · created date · server time zone and time · last checked. **Check now** stands at the top end (in the slot on touch, under the rows in a narrow window), has the first focus, works at most once every 30 s and says when it's available again. The host and username are partly hidden; the password never appears (US-50 AC2).

**Diagnostics rows (v0.1, US-52 AC1–AC4):** app version and build date · UI mode (and whether it was automatic) · interface language (and whether it was automatic) · **content-language rules version** (US-63 AC14) · the **performance log** summary (P50, P90 and the app's share per event type, from the last 50 events) · **Show report as text** (a selectable text block; nothing is uploaded, US-52 AC4).

**v0.2 adds the device report** (`DIAG-05`, US-52 AC5): browser identification · screen size and pixel ratio · formats the browser says it can play (HLS, H.264 MP4, HEVC, MKV, AC-3, E-AC-3; each "Yes", "No", "The browser isn't sure" or "Not known", then "may stutter" when the browser says so and "Salon expects yes/no" when Salon's own table believes the opposite) · the browser's engine and version, touch or not · the playback engine used last · **the key test**. Built as `US-52b` (2026-12-24):
- **One picture has it.** The formats are 14 lines in the facts' own box, in two columns wherever each has 20 rem (TV, laptop, the open Fold), and Down to **Test the keys** under them brings the whole section on screen with the device's facts above it; on TV the box itself takes the focus for that. The text report has the browser's exact answers too.
- **Test the keys** is under the formats, and on TV on the title's line, before **Show report as text** (`CHORE-SCREEN-20`): in sight as the page opens, because the browser one wants to test may give the page no arrow. It opens the report's panel (the kit's sheet on touch): one sentence, the profile and the engine, then the last keys, newest first (28 on TV, 20 on a laptop, 8 on touch): the key's name, "→" and what Salon does with it, or "no action", and its codes (the code's name only when it isn't the key's). The box has the focus, and no key does anything there but show: the arrows and OK can't leave it by accident, **Back always leaves it**, and it closes by itself after 30 seconds without a key, for a remote whose Back Salon doesn't know. **Close** is for the mouse, the sheet's ✕ for a finger. The focus then comes back to **Test the keys**.
- **Only the test records keys** (US-52 AC5): the Keys tab says so while it is empty.

**One line more when the home server uses the film database** (`CMP-06`), last of the facts and in the text report: "Film database" (FR "Base de films"), then "The home server has its key", "Its key is missing on the home server" or "It refuses the home server's key". No line without a companion, with the film database off, or while the answer is on its way: nothing waits for it.

**In the Android app** (`AND-06`) the page plays nothing, so it isn't asked what it plays. The formats are what the app said of the device at the start, under "What this device plays" (FR "Ce que cet appareil sait lire"): 13 lines, without hls.js's, and "Not known" for what the app can't tell (HEVC in 10 bits, an AVI file, on a phone a picture without a decoder in hardware). Four more facts come after the screen's:
- **Android app:** its version and number, the API level, the memory, and "short of memory, says Android" when it does.
- **Pictures in hardware:** each codec with its tallest picture, "HEVC 2160p · MPEG-2 1080p".
- **Sound decoded here**, then **Sound sent undecoded**, to a soundbar or a TV that takes it as it is, or "None".

One Down on the TV still has them and the formats on one screen. Nothing there names a person, an account or this one device.

```text
┌─ TV · Diagnostics (v0.1) ────────────────────────────────────────────────────────────────────────┐
│                                                                     ╔══════════════════════════╗ │
│ Diagnostics                                    ( Test the keys )    ║  Show report as text     ║ │
│                                                                     ╚══════════════════════════╝ │
│ App            Salon 0.1.0 · built 2026-12-20                                                    │
│ Interface      Mode: TV (automatic) · Language: English (automatic)                              │
│ Content rules  Version 3 · 351 categories classified                                             │
│                                                                                                  │
│ Performance (last 50 events)          P50       P90       App's share (P50)                      │
│ Start to usable Home                  2.1 s     3.4 s     0.9 s                                  │
│ Live: OK to first frame               2.6 s     4.2 s     0.2 s                                  │
│ Zap to first frame                    2.4 s     3.9 s     0.1 s                                  │
│ Film: Play to first frame             3.1 s     5.0 s     0.3 s                                  │
│ Open a category                       0.4 s     0.9 s     0.2 s                                  │
│ v0.2 (US-52b), between the facts and the table: What this browser says it plays                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.14 Error states
**The look** (OD-22)
- **A whole screen that can't show** (a page's details, no network): the wall says what happened in `type-wall-1`, two or three words where the condition's title allows ("Login refused"), then the sentence; the window shows the thing it is about (its plate, its poster), under a veil, and the lamp is low; the table (658) holds the actions, the first focused, and **Details** last. The words are those of §4.14.2.
- **The player, when nothing plays.** The keys of the player stay, in every UI mode, so that nobody has to press Back to change channel (OD-14 item 3, US-51c). There is no picture to hide any more, so the wall comes back and says what happened, and the table keeps the keys.
  - **The wall:** the title (`type-wall-1`, two lines) and the sentence of §4.14.2, which takes up to three lines (the only wall whose line of facts is a sentence); the channel's plate or the film's picture in the window, under a veil. The lamp burns low, and faint once no source is left (`data-lamp`, §2.2). Nicknames stand there without quotation marks. **A film or an episode that had been begun says that its place is kept:** "Your place is kept, at 56 min". An episode has three lines: "Season 2, episode 4", the accounts tried, its place.
  - **The table (658), first line:** what is done about the source, with two or more saved accounts (§4.11.7). It is never focusable. With **Switch automatically**, the accounts as **stops on a thread**, 420 TV px apart: the one that failed (a cross and "doesn't answer", in the danger colour), the one starting (the lamp's dot, "starting"), the one in reserve (a ring, "in reserve"). The thread is lit up to the one starting. With **Ask me**, one line of words. With one account, or "Do nothing", nothing.
  - **The table, second line: the keys,** the same ones in the same places until something plays again:

    | What failed | At the start | At the end |
    |---|---|---|
    | A channel | **Choose the source** · **Try again** | **List** · **the channel key**, one piece whose two halves ⌄ previous and ⌃ next are a stop each · **the last channel**, by its plate · **More** |
    | A film | The same | **Next film** (when the list has one after it) · **More**, with Previous film in it |
    | An episode | The same | **Next episode** (when there is one; the first of the next season counts) · **Episodes** · **More** |

    **Choose the source is there only when other accounts are asked:** two or more saved accounts, the setting not on "Do nothing", and a failure another account can help with (§4.11.7). Otherwise it isn't drawn and Try again is the first key; Sources stays in More. An action that the condition asks for (Replace details, Switch account, Open in VLC: §4.14.2) stands after Try again, or in its place where trying again can't help. More holds **Details**, Previous film, Sources, and another app or Copy link where offered. **Back leaves the player; it is drawn as a key only for a pointer** (§5.6). If the line is too long, in French above all, the keys at the end lose their words and keep their icons and names.
  - **Focus:** Choose the source when it is there; else **Try again**, or the condition's own first action (§4.14.2). **Left and Right walk the keys. Up and Down change channel, as on the picture,** and so do CH+ and CH−; on a film Up and Down do nothing. OK does the key; Back leaves the player.
  - **No source left:** "‹Channel B› doesn't answer", under it "Salon tried ‹…›", the thread is out, and every stop has its cross in the danger colour and its reason in plain words in `text-on-table` ("in use on another screen"). The same keys in the same places, and the focus goes to **Try again**, which starts again from the first source. It is the one time that a focus moves by itself (§5.3 rule 8), because the key it was on has nothing new to give; whoever has used the remote since the failure keeps it where it is.
  - **Always:** the failed stream is closed before the next one opens, and a film goes on at the same minute.
  - **Phone and Fold:** the words stand in the picture's own 16:9 box, of the round keys only Back and ⋯ stay, and the thing it is about is small and veiled over the words on the phone (a plate 80 × 60, a picture 106 × 60), in an arch window on the Fold's second page (360 × 457, §2.14). The lamp's light is back with the wall, low or faint, at §2.12's place for the player. The table keeps its keys (the rocker, on the phone List, the last channel, Full screen; for a film the two film keys alone), with Choose the source and Try again on a line over them, the stops or the offers (§4.11.7) over that one. **The stops stand one under another on an upright thread,** the name then the reason on one line. **Laptop:** the TV's screen, with the offers as keys, and Previous beside Next on a film.
- **A part of a screen:** the panel stands in that part, on the table's matter without a border: icon, title, sentence, one key.
- **No network:** no look of its own today. The failure stands where any other does (the whole screen, the part, the player) with the usual icon and the words of §4.14.2, "This device is offline", and **Try again**, which Salon presses by itself once the device is back online, without saying so (not in the account check). **Later:** a screen of its own, `wifi-off` in the window, "No connection" on the wall, what still works in the sentence, and the words that Salon tries again by itself.
- **The account is busy** ("your provider allows only one screen at a time"): the same screen; the key is **Try again**; Salon never insists by itself (ADR-0005).
- A **field message**, a **notice** and a **toast** are §2.16's.

#### 4.14.1 Where errors appear

| Pattern | Used when | Looks like | Focus (TV) |
|---|---|---|---|
| **Field message** | A form value is wrong or missing | Danger border + message under the field | Stays on the field |
| **Check-card message** | The account check fails (US-04) | The check card shows the message and its actions instead of the account details | The first action |
| **Panel in place** | A part of a screen can't load (a category, a detail page's extra info). The player has its own screen, above | A centred panel inside that area: icon, title, one sentence, actions, **Details** | The panel's first action; the rest of the screen stays usable |
| **Expiry line** (v2: banner) | The active account's state (expiring, expired) or an available update | One line on Home, a pill with its icon; OK opens its sheet (§4.5) | Not taken; reachable with Up |
| **Notice** | Something works in a reduced way (search limited, EPG missing is silent) | One line with the info icon, near the thing it affects | Never |
| **Toast** | A confirmation ("Added to Favourites", "Category hidden"); a part of Salon that a press asked for and that didn't load: the player's sheets, and a category's choices behind ⋯ on touch, in §4.11.6's words for 8 s (`CHORE-CARDS-19`); what **Hide this category** did to one of Salon's own (`US-72`), three sentences, for 8 s | A small pill under the top line for 3 s, 4 s on the TV (§2.16); on the phone it can carry **Undo** | **Never focusable on TV**; anything that needs an action uses a dialog or banner |

**Details** shows the technical part for the owner: the condition, an HTTP code, the endpoint name and the time, for example "HTTP 521 · account check · 21:40:13". It never contains credentials or a full stream URL (US-51 AC3).

#### 4.14.2 Words for each condition
The PRD (US-51) leaves the final wording to UX. These are the v0.1 English strings; the French catalogue covers the same conditions (§7.6 has draft French for the length checks). "Switch account" appears only when another saved account is Active (US-51 AC2); since OD-15 it opens the account chooser (§4.4). "Receive from my phone" appears only in TV mode, with the companion (round 14, §4.3).

**In the player** (OD-14 item 3, US-51c; amended 2026-12-22, OD-22): the title and the sentence go on the wall, the actions among the player's keys (the look above). v2 drew a compact panel over the bottom row; its rule stays: **what the player offers for going elsewhere stays there under a failure.** Nothing to seek, pause or choose once the stream is gone (no Audio or Subtitles). **More stays too** (`CHORE-PLAYER-13`, PO agreed): another app and Copy link act on the item that failed, whose words stay (`BUG-PLY-12`), and Sources opens its list (§4.11.7). Not after a stopped channel, where nothing is left for it to act on.

| Condition | Title | Sentence | Actions (first is focused) |
|---|---|---|---|
| Wrong login | Login refused | The provider refused this username or password. | Replace details · Switch account |
| Expired | Account expired | This account expired on ‹Mon 7 Dec, 21:40›. | Replace details · Receive from my phone (TV, with the companion) · Switch account |
| Banned or disabled | Account disabled | The provider has disabled this account. | Replace details · Switch account |
| Account busy (connection limit) | Account in use | This account is already playing on another device, and it allows ‹1› stream at a time. Stop it there, then try again. | Try again · Switch account (shown after the automatic retry 3 s later has failed) |
| Provider unreachable | Can't reach the provider | Check this device's internet connection, or try again in a few minutes. | Try again |
| Provider down | The provider is having problems | Their server answered with an error (‹521›). This isn't a problem with this device. | Try again |
| Device offline | This device is offline | Reconnect to the internet. You can still browse what was already loaded. | Try again |
| Format not supported | Can't play this format here | This video is ‹MKV›, which this device can't play. | Open in VLC / Open in another app / Copy link (per device) · Back |
| The sound plays and the picture doesn't: a film or an episode whose picture this device has no decoder for (`CHORE-CARDS-18`) | Sound, but no picture (fr: Du son, mais pas d'image) | This device plays the sound of this video, but can't show its picture in Salon. (fr: Cet appareil lit le son de cette vidéo, mais ne peut pas en afficher l'image dans Salon.) "TV" and "Ce téléviseur" on the TV. Never "This video is MP4": the format isn't why, and no codec is named, because the player isn't told it | As Format not supported: another app or the link, Try here anyway, Sources, Back |
| Title removed | No longer available | The provider has removed this title. | Back |
| Not an Xtream server | This address doesn't look right | It doesn't answer like an Xtream server. Check the address: it usually looks like http://provider.example:8080. | Edit address |
| Live channel failed after 3 tries | ‹Channel B› doesn't answer | We tried 3 times. The channel may be down at the provider. With two or more accounts tried: Salon tried ‹nicknames› | Try again (the channel keys are there anyway) |
| Category failed to load | Couldn't load ‹Action› | The provider didn't answer in time. | Try again |
| Companion API down (v0.2) | (notice) | Search is limited right now. Only categories you've opened are searched. | — |
| The helper stops answering while S04 is open | (in S04, in place of the code) | The home server's helper isn't responding. You can still type the details. | Try again · Type it with the remote. Before that, without a companion, nothing of the handoff is shown (§4.3) |
| Live TV may not play (no `m3u8` allowed) | (warning on the check card) | This account doesn't allow the HLS format, so Live TV may not play in this version. | Save anyway · Edit details |
| Pairing code expired (S04, the TV) | This code has expired | Codes last 10 minutes. | Get a new code. The phone has its own words for a code that doesn't work (§4.3.2) |
| Category too big for this device (byte guard, US-26 AC5) | This category is too big to open on this TV | It has more titles than this TV can load safely. It opens on the phone and the laptop. | Back |
| Category lists didn't load in the language step (US-63 AC11) | (status line in S20) | The category lists didn't load. Your choice will apply as soon as they do. | Try again (in the review pane) |
| Subtitles can't be shown on this device (US-44 AC9) | (notice on the detail page) | Subtitles may not show on this device. | Open in VLC / Open in another app, where available |

```text
┌─ TV · The same screen, live, with one saved account that is busy ────────────────────────────────┐
│  Account in use                                                             .-────-.       21:14 │
│                                                                           /        \             │
│  This account is already playing on another device, and it allows        │  {logo}  │  (veiled)  │
│  1 stream at a time. Stop it there, then try again.                      │          │            │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│                                                                                                  │
│  ╔═══════════╗                                 ┌──────┐ ┌─────────────┐ ┌──────────┐ ┌────────┐  │
│  ║ Try again ║                                 │ List │ │ ⌄ Channel ⌃ │ │ ⇄ {last} │ │ ⋯ More │  │
│  ╚═══════════╝                                 └──────┘ └─────────────┘ └──────────┘ └────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · A film whose sources all failed: the way on is the next film ──────────────────────────────┐
│  The Long Film Title                                                 .-─────────────-.     21:14 │
│  doesn't start                                                     .-´                 `-.       │
│  Salon tried Trial Monday, Backup and Spare.                      │   {backdrop, veiled}  │      │
│  Your place is kept, at 56 min.                                   │                       │      │
│╭────────────────────────────────────────────────────────────────────────────────────────────────╮│
│  (x)───────────────────────────(x)───────────────────────────(x)                                 │
│  Trial Monday                  Backup                        Spare                               │
│  doesn't answer                doesn't answer                not found there                     │
│                                                                                                  │
│  ┌───────────────────┐ ╔═══════════╗                                   ┌───────────┐ ┌────────┐  │
│  │ Choose the source │ ║ Try again ║                                   │ Next film │ │ ⋯ More │  │
│  └───────────────────┘ ╚═══════════╝                                   └───────────┘ └────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Can't play format (iPhone) ─┐
│ ┌──────────────────────────────────┐ │
│ │ ‹                                │ │
│ │      Can't play this format      │ │
│ │               here               │ │
│ │ This video is MKV, which this    │ │
│ │ iPhone can't play.               │ │
│ │ ┌──────────────────────────────┐ │ │
│ │ │         Open in VLC          │ │ │
│ │ └──────────────────────────────┘ │ │
│ │ Back                     Details │ │
│ └──────────────────────────────────┘ │
│ The Long Film Title                  │
│ VLC won't update the resume point.   │
└──────────────────────────────────────┘
```

### 4.15 Empty and loading states
**The look** (OD-22): a skeleton is the final piece in flat `surface-1` (on the table: `surface-3` at 40 %), with the final radius, still on TV. The wall is never a skeleton: it keeps the last title until there is another one, or shows the section's name. A row of cards that waits keeps its height, so the table never moves for data. An empty area is its line of words in `text-on-table`, at the place of the first row, with its one key under it; no picture and no ornament.

#### 4.15.1 Loading
| Situation | What shows | When |
|---|---|---|
| Cached data exists | The cached data, at once; a silent refresh replaces it only if it changed (US-55 AC2) | Always first |
| Not cached | **Skeleton** in the final layout (grey blocks on surface-1: poster shapes, text bars, row shapes) | At once |
| Still loading | Skeleton + one line "Loading Action…" with a small spinner; in Live TV on the laptop it is the wall's line, without the spinner (`UI-17`) | After 500 ms |
| Slow | "The provider is slow to answer." + **Cancel** | After 8 s |
| Timed out | The panel-in-place error (§4.14) | 10 s (categories, account check), 30 s (a category's list), 15 s (stream start) (PRD §5.5) |
| Images | The flat colour of a piece, then the ornament if the image fails (§2.11); no spinner per image | Until the image loads |
| Search (v0.2) | Results stay until new ones arrive; a thin bar under the field shows activity after 500 ms | While a query runs |

Skeletons are **static on TV** (UX-14). On the phone and desktop they may pulse their opacity between 0.6 and 1 every 1.2 s, and stay still with reduced motion. A skeleton never takes the focus: on TV the focus goes to the rail or toolbar until the first real item exists, then to that item.

```text
┌─ TV · Movies loading (category not cached) ──────────────────────────────────────────────────────┐
│ Salon                                            21:40   ◷ 23 h 41 min      ● Trial Monday ▾     │
│  Home   Live TV  ┃Movies   Series                                                  ⚙ Settings    │
│                                                                                                  │
│ ┌────────────────┐  Action                                     [ Sort: Provider order ▾ ] [ ⋯ ]  │
│ │ ★ Favourites   │  ◌ Loading Action…                                                            │
│ ├────────────────┤  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐      │
│ ╔════════════════╗  │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│      │
│ ║ Action         ║  │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│      │
│ ╚════════════════╝  │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│      │
│ │ Comedy         │  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘      │
│ │ Drama          │  ░░░░░░░░░   ░░░░░░░░░   ░░░░░░░░░   ░░░░░░░░░   ░░░░░░░░░   ░░░░░░░░░        │
│ │ …              │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐      │
│ └────────────────┘  │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│ │░░░░░░░░░│      │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### 4.15.2 Empty states
Empty rows on Home are hidden, never shown empty. Elsewhere, an empty area says why and what to do, in one or two lines, with at most one action.

| Where | Words | Action |
|---|---|---|
| Home, nothing watched yet | What you start watching will wait for you here. | (the browse tiles are the row, §4.5) |
| Live TV, Favourites category empty | The category isn't shown at all (US-19 AC5). | — |
| Movies/Series "Favourites" empty | No favourite films yet. Open a film and choose Favourite. | — |
| A provider category with no items | This category is empty at the provider. | — |
| Movies/Series by language and year, nothing with the filters that are on (§4.7.1) | Nothing in ‹Arabic · 2026› with these filters. | **Clear the filters** |
| Search, nothing typed (v0.2) | Search channels, films and series. | — |
| Search, no results (v0.2) | No matches for “‹query›”. Check the spelling, or try fewer words. ("… so far." while a part isn't searched whole, §4.10) | — |
| Series with no episodes | The provider lists no episodes for this series yet. | Back |
| Live TV, Movies or Series with no category shown (every one unticked) | No categories are shown here. Choose them in Content languages. | **Content languages** (opens S20 in Settings) |
| Content languages, a section the provider leaves empty | This provider has no ‹series› categories. | — |
| Content languages, no hand changes (Settings) | (Reset to automatic is disabled, with the hint "Nothing to reset") | — |
| Accounts, all removed | Goes to Welcome (S01). | — |
| Diagnostics, no performance events | Timings appear here after you play something. | — |
| Diagnostics, no key in the Keys tab (US-52b) | No key yet. Only “Test the keys” records them. | — |
| Diagnostics, the key test just opened (US-52b) | No key yet. | — |

### 4.16 Small dialogs
**The look** (OD-22): §2.16's dialog. On TV it stands in the middle on a veil of 62 %, the safe key focused first; on the phone it stands at the foot, without a close key: upright its keys stand one under the other, the safe one last, under the thumb; held sideways side by side, the safe one at the end. Both are always in sight, whatever the length of the words, which scroll above them. Rows of options (category options, the list of sources) are sheets: at the side on TV and desktop, at the foot on the phone, with its close key.

| Dialog | Words | Actions (first is focused) | Rules |
|---|---|---|---|
| **Leave the app** (Back on Home or Welcome, in a browser only: the Android app leaves at once, §5.2 row 10) | Leave Salon? | **Stay** · Leave | Back = Stay. UNVERIFIED: what "Leave" can do in a TV browser tab; if the browser can't close the page, "Leave" is replaced by the hint "Press the Home button on your remote to leave." (US-12 AC3) |
| **Stream-link warning** (first external open per device) | This link contains your account password. Only open it in apps you trust. | **Continue** · Cancel · check box "Don't show this again" | US-45 AC4 |
| **Category options** (⋯ in the toolbar, or long press on the phone) | ‹Category name› | **Hide this category** · Cancel | After hiding, the next category is selected and a toast says "Action is hidden. Settings → Content languages brings it back." (US-48 AC2). Hiding is the same as unticking the category in S20 |
| **Leaving received accounts** (Back on S04 once accounts have arrived) | Leave without keeping them? The accounts you received won't be saved on this TV (a phone: on this device). | **Keep choosing** · Leave | §4.3.1. Back = Keep choosing |
| **Delete account** | Delete “‹nickname›” from this device? Favourites and progress for its server are kept. | **Cancel** · Delete | Destructive action never focused first |
| **Different server on replace** | Different server: favourites and progress from ‹pro•••:8080› won't match. | **Save as a new account** · Replace anyway | US-08 AC3 |
| **Update available** (the line on Home only, §4.5, never during playback) | A new version of Salon is ready. | **Reload now** · **Not now**, in its sheet | US-62 AC4 |
| **Still watching?** | Still watching? Playback stops in 60 s to free the account for other devices. | **Continue** · Stop | US-35 AC3, US-47 AC2 |
| **Reset to automatic** (Settings → Content languages) | Reset your category choices? The ‹12› categories you changed by hand go back to the automatic choice. The four switches stay as they are. | **Cancel** · Reset | US-63 AC10. Destructive action never focused first |
| **Sources** (**Choose the source** after a failure; on the phone also the row **Sources**; two or more saved accounts) | Sources · the title · one row per account | Rows; the first copy is focused; Back closes | §4.11.7, US-65. A side sheet on the TV, the laptop and the Fold, where More and the options have the same rows under their own heading; a bottom sheet on the phone |
| **Source switch** (Movies and Series under All accounts) | Show this category from | Rows, ✓ on the source shown, which is focused | §4.7, US-69 |
| **Choices for** (Settings → Content languages, two or more servers) | Choices for | Rows, ✓ on the server shown, which is focused | §4.17, US-68 |
| **Home Screen tip** (iPhone Safari, when not opened from the Home Screen; shown once) | Add Salon to your Home Screen: tap Share, then Add to Home Screen. The Home Screen app keeps your accounts and is the supported way to use Salon on iPhone. | **Got it** | US-17 AC1, AC4. A sheet at the bottom, never blocking |

```text
┌─ TV · Leave dialog (Back on Home) ───────────────────────────────────────────────────────────────┐
│                                                                                                  │
│                      ┌────────────────────────────────────────────────────┐                      │
│                      │                                                    │                      │
│                      │                    Leave Salon?                    │                      │
│                      │                                                    │                      │
│                      │        ╔════════════╗   ┌────────────┐             │                      │
│                      │        ║    Stay    ║   │   Leave    │             │                      │
│                      │        ╚════════════╝   └────────────┘             │                      │
│                      │                                                    │                      │
│                      └────────────────────────────────────────────────────┘                      │
│                         (scrim over Home; Back closes the dialog)                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.17 "What does your family watch?" (S20) and Settings → Content languages
**The look** (OD-22)
- **TV:** the plain stage: this step has two panes and needs the height. On the first run the top line has the mark and "Salon", no sections and no clock. The question is the table's title; the first pane has the four switches as rows of 96 and the key **Save and continue** (focused on arrival); the second pane the counts as words with a dot under the open one, and the review list, rows of 72. Both panes stand on the table with 48 TV px between them and no line.
- **Fold open:** the choice pane is the first page, the review list the second. **Phone:** one column; **Save and continue** is the slot.
- A switch that is on is linen with the lamp's knob; off, it is a track of `line-strong`. The knob has a ring of ink, 6 TV px, without which the lamp on linen has 1.4:1. **In a focused row** off is an outline and a knob of ink, on is a track of ink with a linen knob. Its word ("on", "off") stays (§2.3).

(new 2026-12-07, OD-01) **Purpose:** turn about 350 provider categories (181 live, 103 film, 67 series) into the roughly 210 the household watches, in **one press**, and let the owner fix the few the classifier gets wrong (US-63). The classifier and the visibility rule are in [ADR-0019](adr/0019-content-languages.md); this section designs the screen. **Release:** v0.1.

**Routes and variants.** One screen, two variants:

| | First run (`#/languages`) | Settings (`#/settings/languages`) |
|---|---|---|
| Opens | After **Save account** on the check card (S03) when this provider host has no content-language choice yet (US-63 AC1, US-04 AC7). Flow: S03 → **S20** → S09. Skipped when the host already has a choice (a second account, or a replacement on the same host) | Settings → Content → **Content languages** (§4.12.1) |
| Header | The wordmark only: no tabs, no account strip (it comes before Home) | ‹ Back and the title "Content languages" |
| Main button | **Save and continue**, focused on arrival, so accepting the defaults is **one press** (US-63 AC7) | **Reset to automatic**, after a confirmation (§4.16). Disabled, with the hint "Nothing to reset", when nothing was changed by hand (US-63 AC10) |
| When changes apply | On Save and continue, or on Back | At once, like every other setting |
| Back | **Same as Save and continue:** saves, then opens Home. The step never blocks the way to Home (US-63 AC7) | Previous screen; nothing to save |
| Initial focus | **Save and continue** | The first switch, **Français** |

**Layout (TV, two panes)**
- **Choice pane** (inline-start, 600 TV px; a small free-form zone, §5.3 rule 2):
  - the title "What does your family watch?" and one sentence: "Salon shows the categories in these languages. You can change this later in Settings."
  - **four switches**, in this order: **Français**, **العربية**, **English**, **Subtitled**. The language names are written in their own language and script, with `lang` set; "Subtitled" follows the interface language ("Sous-titré" in French) (US-63 AC2). All four are on by default (OD-01). Each switch says **On** or **Off** in words beside its track: never colour alone.
  - a **status line** (a polite live region) that explains the current state: "All four on: every category in these languages, plus the 'Not sure' ones." After a change it says what happened for 4 s: "Français off · 61 categories unticked".
  - the main button (table above).
- **Review pane** (inline-end, the rest of the width):
  - **Section tabs with counts:** **Live 113/181 · Movies 61/103 · Series 40/67**, that is, shown over total in each section (US-63 AC5). They select on focus after 350 ms, like the header tabs. In French: "TV en direct 113/181 · Films 61/103 · Séries 40/67".
  - **The review list** (`VirtualList` of `CheckRow`), grouped under three headers with their counts: **Your languages · 98**, **Not sure · 15**, **Other languages · 68**. The group is the classifier's result, not the tick state, so **ticking never moves a row** and the focus stays put. Within a group, rows keep the provider's order. Group headers aren't focusable; an empty group isn't shown.
  - **A row:** a tick box (☑ shown, ☐ hidden; the shape carries the state, and the accessible name says "shown" or "hidden"), the category name (provider text in `<bdi>`, up to two lines, then an ellipsis; the full name is the row's accessible name), the language chips the classifier found (§4.18; "Other languages" rows have none), and **"Changed by you"** in tertiary text when the user overrode the automatic choice (US-63 AC6).
  - At the end of each section, one tertiary line: "Adult categories aren't listed here. See Settings → Content → Show adult categories." (US-49 AC4)

**The account chooser (Settings variant; two or more servers among the saved accounts; US-68, [ADR-0020](adr/0020-several-accounts-together.md) §4.4).** Content-language choices belong to a server (ADR-0019 §3), so another server's categories, hidden from grouped Live TV or the Movies and Series rails, are ticked again here.
- **Where:** the first control of the choice pane (TV, desktop), or the first row of the phone and tablet screen: **Choices for: ‹names› ▾**. Its list has one row per server, named by the nicknames of its saved accounts in the saved order ("Trial Monday · Backup"), never by the server's address; rows in the saved order of each server's first account; ✓ on the one shown.
- **It starts on the server of the account in use** (with one account chosen, that account's). Choosing another reloads the switches, the status line, the section counts and the review list for that server; **Reset to automatic** acts on the server shown only.
- **It takes the place of the sentence** under the title ("Salon shows the categories in these languages…"), so three of the four switches show before any scroll on the folded phone held sideways. With one server, the sentence stays.
- **Under it,** when the server shown has two or more saved accounts: "Accounts on the same server share these choices."
- **Focus:** the initial focus stays on **Français**; Up from Français reaches the chooser; OK opens its list (a popover on TV and desktop, a sheet on the phone and tablet) with the focus on the server shown. Choosing one closes the list and leaves the focus on the chooser.
- **Not shown** in the first-run variant (it is for the new server), nor with one server.

| Where | English | Français |
|---|---|---|
| The chooser | Choices for: ‹nickname› · ‹nickname› ▾ | Choix pour : ‹nickname› · ‹nickname› ▾ |
| Its list's title | Choices for | Choix pour |
| Under it | Accounts on the same server share these choices. | Les comptes du même serveur partagent ces choix. |
| Status line after a change of server, for 4 s: all its accounts, as in the chooser | Showing the choices for “‹nickname› · ‹nickname›”. | Choix de « ‹nickname› · ‹nickname› » affichés. |

```text
┌─ TV · Content languages: the account chooser open (Settings variant) ────────────────────────────┐
│ ‹ Back   Content languages                                                                       │
│                                                                                                  │
│ ┌──────────────────────────────────────────┐  Live 113/181   Movies 61/103   Series 40/67        │
│ │ ╔══════════════════════════════════════╗ │  ┌──────────────────────────────────────────┐       │
│ │ ║ Choices for: Trial Monday · Backup ▾ ║ │  │ Choices for                              │       │
│ │ ╚══════════════════════════════════════╝ │  │ ✓ Trial Monday · Backup                  │       │
│ │ Accounts on the same server share these  │  │   Spare                                  │       │
│ │ choices.                                 │  └──────────────────────────────────────────┘       │
│ │                                          │  ☑ FR | Sports                                      │
│ │ Français                         [ On ]  │  ☑ FR | Info                                        │
│ │ العربية                          [ On ]  │  ☐ DE | Sport                                       │
│ │ English                          [ On ]  │                                                     │
│ │ Subtitled                        [ On ]  │                                                     │
│ │                                          │                                                     │
│ │ [ Reset to automatic ]                   │                                                     │
│ └──────────────────────────────────────────┘                                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ Phone · Content languages, chooser ─┐
│ ‹ Back   Content languages           │
│ ┌──────────────────────────────────┐ │
│ │ Choices for:                     │ │
│ │ Trial Monday · Backup          ▾ │ │
│ └──────────────────────────────────┘ │
│ Accounts on the same server share    │
│ these choices.                       │
│ ┌──────────────────────────────────┐ │
│ │ Français                  [ On ] │ │
│ │ العربية                   [ On ] │ │
│ │ English                   [ On ] │ │
│ │ Subtitled                 [ On ] │ │
│ └──────────────────────────────────┘ │
│ Live 113/181 | Movies 61 | Series 40 │
└──────────────────────────────────────┘
```

```text
┌─ Tablet · Content languages, the chooser sheet ──────────────────────┐
│ ┃⌂     ‹ Back   Content languages                                    │
│ Home   ┌────────────────────────────┐  ┌──────────────────────────┐  │
│        │ Choices for:               │  │              ─────       │  │
│  ▶     │ Trial Monday · Backup    ▾ │  │ Choices for              │  │
│ Live   └────────────────────────────┘  │ ✓ Trial Monday · Backup  │  │
│        Accounts on the same server     │   Spare                  │  │
│  ▦     share these choices.            └──────────────────────────┘  │
│Movies  Français                [ On ]                                │
│        العربية                 [ On ]                                │
│  ▤     English                 [ On ]                                │
│Series  Subtitled               [ On ]                                │
└──────────────────────────────────────────────────────────────────────┘
```

**Behaviour**
- **Switches drive the ticks** (US-63 AC6). Turning **Français** off unticks every category ticked only because of Français; turning it on ticks them again, within 300 ms for 350 categories on the reference TV. Rows marked "Changed by you" never follow the switches.
- **OK (TV) or a tap on a row** toggles its tick, writes an override and marks the row "Changed by you". Toggling it back to the automatic value removes the mark and the override. Section and group counts update within 100 ms (US-63 AC5).
- **All four switches off** is allowed. The status line then reads "Only the 'Not sure' categories and the ones you tick will be shown." It doesn't block Save.
- **Mixed-direction names** (`French Movies | أفلام فرنسية`, `Tunisia تونس`): each name is an inline `<bdi>` inside a row that follows the interface direction, so every row lines up on the same side while each name keeps its own word order (US-61 AC4).
- **Speed:** usable within 2 s of **Save account** when the category lists are cached, 5 s when they aren't (US-63 AC12). The switches and the main button work at once; the review pane fills in when the lists arrive.
- **The effect** is visible straight away: unticked categories leave the Live, Movies and Series rails and Home's rows (US-63 AC8). Nothing is deleted.

**States and edge cases**

| State | Choice pane | Review pane | Focus |
|---|---|---|---|
| Lists cached | Ready | Ready, **Live** selected | Save and continue (first run) |
| Lists still loading | Ready; Save works | Skeleton rows; "Loading categories…" after 500 ms; tab counts read "Live –" | Unchanged |
| Lists failed after 10 s (US-63 AC11) | Ready; Save works; the status line says "The category lists didn't load. Your choice will apply as soon as they do." | Panel in place (§4.14) with **Try again** | Unchanged; Try again is reachable with Right |
| One section failed | Ready | That tab reads "Series –" and its pane shows the panel with **Try again**; the other tabs work | Unchanged |
| The provider has no categories in a section | — | "This provider has no series categories."; the tab reads "Series 0/0" | — |
| All switches off | Status line as above | Only "Not sure" rows and hand-ticked rows stay ticked | Unchanged |
| Reset to automatic confirmed (Settings) | Status line: "12 categories back to automatic" | The "Changed by you" marks disappear | **Reset to automatic**, now disabled with its hint |
| New categories at the provider since the last visit | — | Classified automatically and placed in their group like the others (US-63 AC14) | — |

**Focus map (TV).** The choice pane is a small free-form zone (5 controls); the section tabs and the review list move by index (§5.3).

```mermaid
flowchart LR
  SW["Switches<br/>Français · العربية · English · Subtitled"] -- "Down from Subtitled" --> MAIN["Save and continue<br/>(focused on arrival)"]
  MAIN -- "Up" --> SW
  SW -- "Right (toward inline-end)" --> LIST["Review list<br/>(remembered row; first time: first row)"]
  MAIN -- "Right" --> LIST
  LIST -- "Up from the first row" --> TABS["Section tabs<br/>Live 113/181 · Movies 61/103 · Series 40/67"]
  TABS -- "Down" --> LIST
  LIST -- "Left or Back" --> MAIN
  TABS -- "Left from Live, or Back" --> MAIN
  MAIN -- "OK, or Back (first run)" --> HOME["Home (S09)"]
```

- Left from the review pane returns to the control it came from (first time: the main button). Back from the review pane does the same (§5.2 row 6).
- Up/Down in the list move one row; there's no wrapping (§5.3 rule 3). Holding Down is instant scrolling, one row per repeat.
- **Pointer (LG):** every switch, tab, row and button is a target of at least 64×64 TV px; the main button stays visible at the bottom of the choice pane.
- **Press budgets:** accept the defaults: **1** (OK). Untick one live category: Right, Down to it, OK, Left, OK.

```text
┌─ TV · S20 What does your family watch? (first run, focus on arrival) ────────────────────────────┐
│ Salon                                                                                            │
│                                                                                                  │
│ What does your family watch?            ┃Live 113/181┃   Movies 61/103    Series 40/67           │
│ Salon shows the categories in these                                                              │
│ languages. You can change this later    Your languages · 98                                      │
│ in Settings.                            ☑  FR | News                                  FR         │
│                                         ☑  FR | Sport                                 FR         │
│ Français                       [ On ]   ☑  Tunisia تونس                               AR         │
│ العربية                        [ On ]   ☐  UK | News                    EN  Changed by you       │
│ English                        [ On ]   …                                                        │
│ Subtitled                      [ On ]   Not sure · 15                                            │
│                                         ☑  Kids                                                  │
│ All four on: every category in these    ☑  Events                                                │
│ languages, plus the 'Not sure' ones.    …                                                        │
│                                         Other languages · 68                                     │
│ ╔══════════════════════════════╗        ☐  DE | News                                             │
│ ║      Save and continue       ║        ☑  IT | Sport                       Changed by you       │
│ ╚══════════════════════════════╝        ☐  Germany                                               │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

```text
┌─ TV · S20 Settings variant: Content languages (focus in the review list) ────────────────────────┐
│ ‹ Back                                                                                           │
│ Content languages                                                                                │
│ Salon shows the categories in these     Live 102/181  ┃Movies 55/103┃  Series 31/67              │
│ languages.                                                                                       │
│                                         Your languages · 52                                      │
│ Français                       [ On ]   ╔═════════════════════════════════════════════════╗      │
│ العربية                        [ On ]   ║☑  FR | Action                              FR   ║      │
│ English                        [ On ]   ╚═════════════════════════════════════════════════╝      │
│ Subtitled                      [ Off ]  ☑  French Movies | أفلام فرنسية               FR         │
│                                         ☐  EN | Horror                  EN  Changed by you       │
│ ┌──────────────────────────────┐        …                                                        │
│ │      Reset to automatic      │                                                                 │
│ └──────────────────────────────┘                                                                 │
│ 12 categories changed by you                                                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Phone.** One column: title and sentence, the four switches in a grouped list, a three-part section control ("Live 113/181 | Movies 61/103 | Series 40/67", each part on two lines: name over count), then the grouped review list. On first run, **Save and continue** sits in a sticky bar at the bottom, above the home indicator. The Settings variant has ‹ Back at the top and **Reset to automatic** after the list. Tapping a row toggles it; the whole row is the target (at least 48 px tall).

```text
┌─ Phone · S20 (first run) ────────────┐
│ What does your family watch?         │
│ Salon shows the categories in these  │
│ languages. Change it later in        │
│ Settings.                            │
│ ┌──────────────────────────────────┐ │
│ │ Français                  [ On ] │ │
│ ├──────────────────────────────────┤ │
│ │ العربية                   [ On ] │ │
│ ├──────────────────────────────────┤ │
│ │ English                   [ On ] │ │
│ ├──────────────────────────────────┤ │
│ │ Subtitled                 [ On ] │ │
│ └──────────────────────────────────┘ │
│ ┌──────────┬──────────┬──────────┐   │
│ ┃   Live   │  Movies  │  Series  │   │
│ ┃ 113/181  │  61/103  │  40/67   │   │
│ └──────────┴──────────┴──────────┘   │
│ Your languages · 98                  │
│ ☑ FR | News                     FR   │
│ ☑ Tunisia تونس                  AR   │
│ ☐ UK | News                     EN   │
│   Changed by you                     │
│ Not sure · 15                        │
│ ☑ Kids                               │
├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │
│ │        Save and continue         │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

Arabic text in these frames may shift the right border in some viewers; the layout is what matters.

### 4.18 Language chips and track notices
(new 2026-12-07, OD-01) **Purpose:** show each title's languages before Play (US-29 AC2), and say honestly when subtitles may not show (US-44 AC9).

**The chips** (`LanguageChip`; tags from ADR-0019 §5)

| Chip (English UI) | Chip (French UI) | Tag | Spoken name (EN / FR) | Meaning |
|---|---|---|---|---|
| `FR` | `FR` | `fr` | French / Français | French sound |
| `AR` | `AR` | `ar` | Arabic / Arabe | Arabic sound |
| `EN` | `EN` | `en` | English / Anglais | English sound |
| `Sub` | `VOST` | `sub` | Subtitled / Sous-titré | Another language with subtitles (`[مترجم]`, VOSTFR, "English Sub") |
| `Dub AR` | `Doublé AR` | `dub-ar` | Dubbed in Arabic / Doublé en arabe | Dubbed into Arabic (`[مدبلج]`, MODBLJ, `[AR-DUB]`) |

**Rules**
- **Text only, never colour.** A chip is a short word on a solid dark fill (`surface-3`, `type-label`, `radius-sm`), the same recipe as the playability badge (§2.3). Every chip looks the same: no flags, no colour per language; the word is the meaning (`A11Y-05`). Chips keep their dark fill on a focused card, so they stay readable beside the linen frame and on the scaled poster.
- **Where they come from** (US-29b): the item's categories, joined with the marks its clean title took off its own name. A film named `Title [مترجم]` says `Sub` wherever its poster is drawn, whatever its category says.
- **Fixed order:** FR, AR, EN, Sub, Dub AR. **Dub AR replaces AR** when both are present, because it says more.
- **Cards** (Home rows, grids, search results in v0.2): chips sit at the **top-start corner** of the art, **at most two**. When there are more, the second chip becomes a count: FR, AR and Sub show as `FR` `+2`. The playability badge and the watched tick stay at the top end (§4.7).
- **In a category's own grid, chips that the whole category shares are left off the cards** (amended in PRD US-29 AC2): in "FR | Action" every film is French, so the cards show only what differs (for example `Sub` on a VOSTFR film). Home rows, Favourites and search results mix categories, so they show every chip. The TV's wall and the detail page always show the full set.
- **Detail pages:** all chips on one line under the meta line (S12) or at the end of the meta line (S13, so the TV header stays short), before the other tags removed from the name (`MULTI`, `4K`). Those come after a gap, in tertiary text without a fill, so the two kinds don't mix (US-29 AC3).
- **Accessible names:** chips aren't focus stops. The card's name includes their spoken names: "The Long Film Title, 2019, French, subtitled, 32 minutes left".
- **No chips** on live channel rows and channel tiles (the category already says the language), or when an item's categories carry only "other" tags or none.

**"Subtitles may not show on this device"** (US-44 AC9). On the detail page of an item with a **Sub** chip, when this device's engine can't show the subtitle tracks of that container (capability data from G0-18, for example MKV on a TV), a notice line under the action row says "Subtitles may not show on this device." with the info icon. Where an external player exists, **Open in VLC** (iPhone) or **Open in another app** (CHiQ) moves to the place right after Play. The notice isn't focusable, and Play still works.

```text
┌─ TV · Language chips: grid cards, Home row cards, detail page ───────────────────────────────────┐
│ In the "FR | Action" grid       In a Home row                  On a detail page                  │
│ ┌─────────┐ ┌─────────┐         ┌─────────┐ ┌─────────┐        The Long Film Title               │
│ │      MKV│ │Sub      │         │FR  +2   │ │Dub AR   │        2019 · 1 h 52 min · ★ 7.2         │
│ │         │ │         │         │         │ │         │        [ FR ] [ Sub ]    MULTI   4K      │
│ │         │ │         │         │         │ │         │        ▶ Play   ☆ Favourite   ⋯          │
│ │         │ │         │         │▓▓▓░░░░░░│ │         │        (i) Subtitles may not show        │
│ └─────────┘ └─────────┘         └─────────┘ └─────────┘            on this device.               │
│ Title  2019 Title  2021         Title…      Title…                                               │
│ (FR is left off: the whole      (FR, AR, Sub → FR +2)                                            │
│  category is French)                                                                             │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Automatic track choice in the player** (`PLY-06`, US-44 AC4–AC7; menus in §4.11.1)
- When the stream has loaded and its tracks are known, the player applies the preferred orders (§4.12.2). If that turned subtitles on, or picked an audio track other than the engine's default, a **passive line** shows for 4 s at the top end: "Subtitles: العربية · automatic" or "Sound: Français · automatic". It never takes the focus and never reloads the stream.
- In the **Audio** and **Subtitles** menus, the automatic choice carries "(automatic)" until the user picks something; a pick is remembered for that item and wins next time (US-44 AC7).
- Tracks are listed by language name: Français, العربية and English in their own language; other languages by name from a small built-in list in the interface language (`Intl.DisplayNames` needs Chromium 81, above the TV floor), otherwise "Track 3". **Subtitles** starts with **Off**.
- When the engine exposes no tracks, both menus are hidden, never shown empty (US-44 AC3).
- **A sound that this device can't play** *(2027-01-02, `AND-05b`; the Android app, the only player that can tell)*. Another sound of the film is taken when there is one. When there is none the picture plays in silence, and one line says so at the top in the middle, where the state is said: for 8 s from the picture, then each time the controls show. It never takes the focus, and the automatic choice isn't said beside it.

  | English | Français |
  |---|---|
  | No sound: this device can’t play this film’s sound. (this episode’s, this channel’s) | Pas de son : cet appareil ne peut pas lire celui de ce film. (de cet épisode, de cette chaîne) |

```text
┌─ TV · Player: Subtitles menu (opened from the button row) ───────────────────────────────────────┐
│ ‹ Turkish Series Title · S1 E4                                                          21:40    │
│                                                                                                  │
│                                    (video)                                                       │
│                                                            ┌───────────────────────────────┐     │
│                                                            │ Subtitles                     │     │
│                                                            │   Off                         │     │
│                                                            │ ╔═══════════════════════════╗ │     │
│                                                            │ ║ ✓ العربية (automatic)     ║ │     │
│                                                            │ ╚═══════════════════════════╝ │     │
│                                                            │   Français                    │     │
│                                                            │   Track 3                     │     │
│                                                            └───────────────────────────────┘     │
│ [ «10 ] [ ▶ ] [ 10» ]  [ Audio: Turkish ▾ ]  [ Subtitles: العربية ▾ ]  [ ☆ Favourite ]  [ ⋯ ]    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Navigation model

### 5.1 Sitemap

```mermaid
flowchart TD
  W["S01 Welcome<br/>(no account)"] --> ADD["S02 Add / replace account"]
  W -.-> RCV["S04 Receive from my phone (TV), with the companion"]
  W --> ABOUT["S19 About"]
  ADD --> CHK["S03 Check card"]
  RCV -.-> CHK
  CHK -->|"host has no language choice yet"| LANG["S20 What does your family watch?"]
  CHK -->|"host already has one"| HOME
  LANG -->|"Save and continue, or Back"| HOME
  subgraph TOP["Top-level sections: tabs, Back from any of them goes to Home"]
    SRCH["S14 Search, v0.2"]
    HOME["S09 Home"]
    LIVE["S10 Live TV"]
    MOV["S11 Movies"]
    SER["S11 Series"]
    SET["S17 Settings"]
  end
  HOME --> MD["S12 Movie details"]
  HOME --> SD["S13 Series details"]
  HOME --> PV["S15 Player: film / episode"]
  HOME --> PL["S16 Player: live"]
  LIVE --> PL
  MOV --> MD --> PV
  SER --> SD --> PV
  SRCH -.-> MD
  SRCH -.-> SD
  SRCH -.-> PL
  SW["S06 Account switcher<br/>(layer on any top-level screen)"] --> ACC["S07 Accounts manager"]
  SET --> ACC
  ACC --> ADD
  ACC -.-> RCV
  ACC --> ST["S08 Account status"]
  ACC -.-> SEND["S05 Send to TV (phone, tablet, desktop), with the companion"]
  SET --> LANGS["S20 Content languages<br/>(Settings variant)"]
  SET --> TRK["Audio and subtitles (§4.12.2)"]
  SET --> DIAG["S18 Diagnostics"]
  SET --> ABOUT
```

Dashed arrows and screens marked v0.2 aren't part of v0.1. S04 and S05 come in round 14 and show only where the companion answers (OD-16).

### 5.2 History and the Back key
**How Back reaches the app.** Key 461, Android Back, Escape, Backspace outside text fields, the browser's back button and the `popstate` a TV browser produces all become **one `back` action**, handled by the app's own navigation stack with a single history "trap" entry ([`03-architecture.md`](03-architecture.md) §3.6, ADR-0006). That is what lets a Back be *consumed* by the screen (jump to the top of a grid, hide the controls) instead of always leaving it. The design relies on this: **every layer that Back closes** (dialog, menu, popover, sheet, the live channel list and info panel) is an entry in that stack, and top-level tab switches **replace** the top entry (UX-6). The app adds **at most one** entry to the browser history, however many screens are open, and routes never contain credentials (US-12 AC4, amended for CTO C-7).

**What Back does, checked in this order (the first match wins):**

| # | Situation | Back does |
|---|---|---|
| 1 | A text field is being edited (system keyboard open) | The system closes the keyboard; the field stays focused |
| 2 | A dialog, menu, popover or sheet is open | Closes it (same as Cancel); the focus returns to the element that opened it |
| 3 | Player with a live panel open (categories → channel list → options sheet) | Closes the topmost panel only |
| 4 | Player with controls visible | Hides the controls |
| 5 | Player with nothing visible | Saves the position (VOD), stops the stream, releases it and leaves (US-47 AC3) |
| 6 | A secondary zone inside a screen has the focus: Settings pane, the S20 review pane, Search results (v0.2) | The focus returns to the primary zone (section list, S20 choice pane, search field) |
| 7 | On the TV, in Live TV, Movies or Series, the focus is below the top line | The view scrolls to the top **and the focus goes to the open section in the top line** (**US-12 AC5**, a Must; amended 2026-12-22, J4), so that another section is within 3 presses of the depths of a grid. Down returns to the place that was left |
| 7b | Elsewhere (the laptop, touch, a TV screen without sections), a long grid or list is scrolled past its first row | The first item, the view at the top (US-12 AC5). "Scrolled" means the view has moved (`UI-04`, TL): on a grid, whose rows 1–2 don't scroll (§5.3 rule 4), a focus on row 2 is not scrolled, so Back goes on to the next rule |
| 8 | Any screen that isn't top-level (details, Accounts, Status, Diagnostics, About, forms, Settings sub-screens) | Goes back to the previous screen; focus and scroll are restored (US-11 AC2). **Exception:** on the first-run language step (S20), Back saves the choice and opens Home (US-63 AC7) |
| 9 | A top-level section other than Home | Goes to Home (UX-6). When the app opens directly on another section (a reload), Home is placed beneath it in the stack, so this rule still holds |
| 10 | Home, or Welcome when there's no account | **Home:** first back to the first card, the view at the top, if the focus is elsewhere, the top line included. Then, and on Welcome at once: **the Android app leaves without a question** (J5), on the TV, the phone and the tablet; **a browser** opens "Leave Salon?" with **Stay** focused, and Back again = Stay (US-12 AC3) |

**Why no question in the Android app** (J5): Google asks apps not to hold people back, and coming back is one press. In a browser, the LG's and the phone's, leaving closes the page, so the question stays. Leaving always stops the stream.

**Phone:** every screen after a top-level one shows **‹ Back** at the top-start. Tapping the current tab in the tab bar scrolls that section to its top (and closes its sub-screens), as iOS users expect.

### 5.3 Focus engine rules (TV mode, also desktop keyboard)
1. **One focus, always.** Exactly one element is focused. During loading the focus sits on the nearest real control (rail, toolbar, field), never on a skeleton.
2. **Zones, and moves by index** (amended 2026-12-07, CTO C-8, ADR-0006). Each screen is split into named zones (header, rail, toolbar, grid, list…).
   - **Rows, rails, grids and lists move by index:** Left/Right go to the previous or next item; in a grid, Up/Down go one row and keep the column, and a shorter last row lands on its last item. No geometry is read.
   - **Geometry only inside small free-form zones** (forms, dialogs, button rows, the S20 choice pane; about 30 elements at most), and only from element rectangles **measured once per layout** (on first render, on resize, and when the mode or the interface language changes), never during a key press.
   - **Moves between zones follow the entry rules in §5.4**, not geometry, so they're predictable: entering a zone lands on its remembered item, or its default item the first time.
3. **No wrapping** in rails, grids, lists, tabs or menus: at an edge, the key does nothing, and the frame's short nudge says so (§2.9). Exceptions: **zapping wraps** (US-20 AC1), and the Live list overlay doesn't wrap.
4. **Anchored scrolling** (UX-4):

   | Container | Anchor | Near the ends |
   |---|---|---|
   | Home rows (vertical) | One row at a time stands on the table; the evening grid's rows scroll like a list | — |
   | Home rails (horizontal) | The focused card sits in the **first visible slot**; the rail slides | The last cards are reached without sliding past the end |
   | Grids | The focused row is the first fully visible row, with the previous row's bottom 20 % peeking above | Rows 1–2 don't scroll |
   | Vertical lists (channels, episodes, categories, settings) | The focused row stays in the **third slot**, so two rows of context show above | The first rows don't scroll |
   | Header | Stays (v2 slid it away, OD-22) | — |

5. **Key repeat:** holding an arrow moves one item (or row) per repeat, and scrolling is instant while the key is held (§2.9). **On the TV, Up or Down held in a grid or a list of more than 100 items speeds up** (`US-14b`, `NAV-06` lite, US-14 AC2). The rhythm is Salon's, not the remote's, because remotes repeat 5 to 30 times a second or not at all:

   | Since the press | A step, 8 a second |
   |---|---|
   | 0.4 s | one row |
   | 2 s | one screen |
   | 4 s | the share of the list that crosses it in 7 s, one screen at least: 6 rows of 2,000 films, 36 of 2,000 channels |

   About 10 s from end to end for 2,000 films or 2,000 channels, under 12 for any list. (The TV's paths proposed one screen after 1.5 s, against the PRD's 2, and five rows after 4 s, which is less than a screen of channels.) To be tuned on the set, in one place: `RACE` in `packages/ui/src/virtual/race.ts`.
   - **On release** the focus stops within 100 ms and doesn't overshoot, late frames or not. The first and the last row end the hold there; another key ends it too.
   - **While it lasts** no picture is asked for: a poster is its flat slot and its title, without chips or ornament. Everything comes 100 ms after the focus has come to rest.
   - **The position pill** (`UI-04`, 07 row 19), in TV mode only, says "412 of 2,000" during the race and Magic Remote wheel scrolling, and hides 800 ms after the last step or notch. "Or the letter when the order is A–Z" is not built.
   - Rails, rows, shorter lists, touch and the laptop keep one item per repeat.
   - **In the rebuilt lists, tried from 2026-12-25; the owner judges** (`UI-21`: Live TV, Movies and Series in every browser with the TV's layout, `UI-21c`): eight steps a second look like jerks, whatever draws them. So from 0.4 s one row every 125 ms for the first half second, then **a step every 50 ms** (`BRISK`, beside `RACE`), as often until the key is up: a row until 2 s, then what keeps the table's distances a second (a third of a screen, then a share of the list), so the steps get longer and never rarer. A late frame drops its step and never adds one; none comes after the key-up, and a lost key-up ends the hold after half a second. While it lasts a poster is a flat plate **without its title**, a row is its words, and the wall keeps the title of the film or channel the hold began on: its words come with the key-up. Pictures come 200 ms after the focus has come to rest. **Nothing is loaded or played for a row that goes by:** what is on is read once, for the rows around the one the focus rests on. The rail of categories does the same when it has more than 100. **On this stage a category opens 300 ms after the key is up,** not 350 after the press, and nothing is read while an arrow is held; for a remote that doesn't say when a key is up, 1 s after the last step. **Stepping past categories, it waits for one and a half times the time between the last two presses,** never less than those 300 ms nor more than 1 s: so none opens just before the next press, which would have to wait for it (`UI-21b`). Right on a category that isn't open yet opens it at once and goes into its list, as OK does; also while that list is loading, until it is slow and offers Cancel (§4.15.1).
6. **Disabled controls stay focusable on TV** and show their reason (§2.8). Hidden controls are never focusable.
7. **The focused element is always fully on screen** before the frame is drawn, never under the header, an overlay or the keyboard (US-11 AC6).
8. **Background updates never move the focus** (one exception, written at its place: a failure with no source left, §4.14). If the focused item disappears from a refreshed list, the focus goes to the item now at the same position, else the last item.
9. **The DOM focus follows the engine's focus,** so screen readers, the browser's Tab key and the pointer all agree on one element.
10. **Right-to-left (Arabic interface Later):** zone rules are written in logical terms (toward inline-start, toward inline-end). Arrow keys always move the way they point on screen (§7.7).

### 5.4 Focus maps per screen
**The TV's paths.** Fourteen everyday paths were drawn screen by screen for the look and their presses counted (`UI-12`, 2026-12-22); the counts are in §5.9, the zones in the table below.

**The 18 changes to what the app does today.** J1 to J14 come from the TV's paths (a few change the phone too), J15 to J17 are the phone's and the Fold's, J18 is on every device. **The owner said yes to them on 2026-12-22** ([OD-22](decisions-log.md) item 7, which says how they were asked: ● in plain words, one by one; the others in the pictures or in one line). The blocks "The look" of §4 and the tables of this chapter are written with them, and name the change where it matters ("J6").

| # | The change | What it costs | Built by | Amends |
|---|---|---|---|---|
| J1 ● | **Home starts with one row, "Continue", by date:** the channel watched last, the films and episodes begun, and the next episode of each series, all together (§4.5) | A film can stand second: one press more. The browse tiles show only on a Home without any row | `UI-14`; the last channel kept on the device (07 §6.1 row 2a) | US-16 AC2, US-34 AC2 |
| J2 | **Down on Home opens the evening at once:** the favourite channels are the grid's first rows | The row of favourite channels, on the TV and the Fold | `UI-14` | US-16 AC2 |
| J3 | **One top line and no toolbar on the TV:** From, Sort and Hide are in the accounts' side sheet | They are one sheet away instead of one row | `UI-13b` (the line, the sheet's second group), `UI-15`, `UI-17` | US-09 AC1, US-69 AC1, on the TV |
| J4 | **Back in a section goes to the top of the page and to the top line together,** then Home | The first item, focused after Back: it is one Down away | `UI-13b` | US-12 AC5 |
| J5 ● | **In the Android app, Back on Home leaves without a question,** on the TV and on the phone. In a browser the question stays | A Back too many leaves; coming back is one press | The Android app's shell | US-12 AC3 |
| J6 | **Right on a channel opens one side sheet** for everything, in Live TV and on the picture, the favourite first: still 2 presses | The star to focus in the row | `UI-17`, `UI-18` | — |
| J7 ● | **In a film or an episode on the TV, Down lands on the keys:** Next episode first (then **Episodes**, `US-34b`), or Audio · Subtitles · **Next film** · More for a film | Pause and ±10 s are done with OK and the arrows, without keys on the screen (they come back with a pointer). Favourite and Previous film are inside More | `UI-18` | US-42 AC1; for Previous film, US-70 AC1 and AC9, and OD-17 item 2 (a remote without channel keys) |
| J8 | **The series page opens on the episode to watch,** the seasons under it, Favourite above | The main button above the episodes, on the TV | `UI-16` | US-34 AC1 |
| J9 ● | **When a source fails, Salon tries the next account by itself and says so:** "Switch automatically" is the default for films, episodes and channels. A household that has chosen keeps its choice | It can take a connection that another screen at home is using | `CHORE-PLAYER-16`, lane L7 (07 §6.1 row 7a), one constant; the screens are `UI-18`'s | US-65 AC1, US-66 AC1; ADR-0020 open question 2, OD-15 item 4 |
| J10 | **The category is remembered after Salon was closed,** and one arrives in the grid, not on the categories | Another category is one Left away | `UI-15`, `UI-17` | — |
| J11 | **First start: a TV without any account keeps the accounts it receives** without asking, and the language step is skipped (its defaults; it stays in Settings). A TV that has accounts still asks | One chance to refuse what the phone sent; an account is removed in Accounts | `UI-19`; [ADR-0012](adr/0012-phone-to-tv-account-handoff.md) §8.1 has the tech lead's terms (AM-75) | OD-16 item 2, US-63 AC1 |
| J12 | **On the TV a setting changes on the spot with OK,** when it has two or three values | The list of the values is seen only from four on | `UI-19` | — |
| J13 | **A long OK exists on the TV,** as a shortcut only (§6.3) | — | `UI-13b` (the key), each screen its sheet | `NAV-07` |
| J14 | **A setting "When Salon opens":** Home, or the last channel. Home by default | — | `UI-19` | `PERS-05` |
| J15 ● | **On an upright phone the channel list isn't under the picture any more:** the programme, the last channel and the channel keys are, and **List** opens the list as a sheet over them. The picture never moves | The list covers the programme and the channel keys while it is open | `UI-18` | v2 of §4.11.4 |
| J16 ● | **On the phone and the Fold, Settings is the last row of the accounts' sheet, and the header shows a mark instead of the time left** before an account ends | Settings: two taps instead of one. The time left: one tap (Home has a line under 6 h) | `UI-13c` | US-09 AC1, US-69 AC1, on touch |
| J17 ● | **On the unfolded Fold, held upright, the picture stands across the top in 16:9, and the channel list, the season's episodes or the films of the category are always under it.** They dim after 8 s without a touch; Full screen is for the picture alone (§4.11.4) | The table and the list don't leave by themselves any more. The picture keeps its size | `UI-18` | v2 of §4.11.4 |
| J18 | **The sheet of sound and subtitles stays open after a choice,** on every device, so that one can listen and try the next | One Back, or a tap outside, to close it | `UI-18` | — |

**The way back.** Nothing is built from the older design. If the owner changes their mind on one of the 18, its older text is in git: this document at commit `81491ef`, the last one before the look, in the sections named in its row.

The header is shared by all top-level screens: **Up from the tabs** goes straight to the accounts control, although it stands in the same line (walking there with Right would switch section on the way and break US-07's 4 presses); **Down from it** returns to the current tab; **Down from a tab** returns to the content's remembered zone. Tabs select on focus after 350 ms (UX-5); OK selects at once and moves into the content.

| Screen | Zones | Initial focus | Moves between zones | Back |
|---|---|---|---|---|
| Welcome | The keys on the table: the actions, then About | **Add an account**; with the companion, **Receive from my phone** | One zone: Left and Right walk the keys, About is the last | §5.2 row 10 |
| Add account | Receive from my phone (with the companion) · fields · Show · actions | The first empty field (in replace mode: Username, with the server pre-filled) | Up from Server address → Receive from my phone · Right from Password → Show; Down from the last field → Check account | Previous screen; typed values are kept if the user comes back within the session, except the password |
| Check card | nickname · actions | **Save account** (or **Replace “…”**) | Up from the actions → Nickname | Back to the form, values kept |
| Language step (S20, first run) | choice pane (switches, main button) · section tabs · review list | **Save and continue** | Toward inline-end → the list (remembered row) · Up from the first row → tabs · toward inline-start → the choice pane (§4.17) | Review pane → choice pane; choice pane → saves and opens Home |
| Content languages (S20, Settings) | ‹ Back · choice pane (Choices for ▾ with two or more servers, switches, Reset) · section tabs · review list | The first switch (**Français**) | Same as the first run · Up from Français → Choices for ▾ (§4.17) | Review pane → choice pane; choice pane → previous screen |
| Receive from my phone: the code (§4.3.1) | actions | **Type it with the remote** (expired: **Get a new code**) | — | Previous screen; the code is dropped |
| Receive from my phone: the accounts received (§4.3.1) | All · rows (each Replace box a stop of its own) · bottom actions | **Keep ‹n› accounts**, also while it says "Checking…" | Up from the actions → the last row · Down from the last row → the actions · Left/Right between the actions | Asks "Leave without keeping them?" |
| Account switcher (one saved account) | list · the category's group, when a section gives one | The **most recently used other account** | Right from any row → the group · Left → the row one left · Down from the last row → the group | Closes; focus on the accounts control |
| Account chooser (two or more saved accounts, §4.4) | list: All accounts · accounts · Add account · Manage accounts… · the category's group, when a section gives one | One account chosen: **All accounts**. All accounts shown: **the account in use** | As above; a held arrow goes down the list as in any list (§5.3) | Closes; focus on the accounts control |
| Source switch (Movies, Series, §4.7) · Choices for (Content languages, §4.17) | list | The row shown (✓) | — | Closes; focus on the control that opened it |
| Accounts manager | top actions (Receive from my phone with the companion, Add account) · rows · Remove all accounts | The **active account** row | Up from the first row → **Add account** · Left/Right between the top actions · Down from the last row → Remove all accounts | Previous screen |
| Home | expiry line · rows (the evening grid is one) · tiles when nothing else is there | First item of the first row | Up/Down between rows lands on each row's remembered item; Up from the first row → the expiry line → tabs · in the evening grid Right and Left follow the time, and Left from the programme on now → the channel's plate · on the laptop, Down from a card of "Continue" → its ⋯, then the next row; a row of the evening is one control | §5.2 row 10 |
| Live TV | categories (or, in their place, the languages) · channels | Remembered channel, else the first channel of the selected category | Left from the channels → the categories, on the selected one · Left from the categories, with Salon's own → the languages, Back → the category again (§4.6) · Right or OK from there → the channels (remembered one of that category, else first) · Right on a channel → its side sheet (favourite first, Down → its sources, over the evening) · Up from the first row → tabs | §5.2 rows 7, 9 |
| Movies / Series | categories · grid | The remembered poster; first visit: the first poster of the first category | Right or OK from the categories → grid (remembered item, else first) · toward inline-start from column 1 → the categories, on the selected one · Up from grid row 1 → tabs; on the laptop → From, Sort and ⋯ on the wall, then the tabs | §5.2 rows 7, 9 |
| Movies / Series by language and by year (§4.7.1, TV) | years (or, in their place, the languages) · grid | As above; the first visit ever: the first poster of All years, in the household's first language | Left from the years → the languages, on the open one · there Right or OK → the years, on the same year; OK on the open language → its countries · OK on **Filters** → the sheet, on the genre in use; closing it → the open entry · Up from grid row 1 → tabs | §5.2 rows 7, 9; from the languages: the years |
| Movie details | ‹ Back (pointer) · the plot's line · keys · the actors · In the same category (laptop: the category first) | The first action (Play, Resume or Open in VLC) | Down → on the TV the actors, then In the same category (each when there; they take one place, §4.9.1); on the laptop In the same category, then the actors under it · Up → the plot's line (OK: About this film), then ‹ Back | Previous screen; focus on the poster it came from |
| Series details | The plot's line · Favourite, More · episodes · seasons · the actors | **The next episode to watch** | Down from the episodes → seasons (selected) → the actors (§4.9.1) · Up from the seasons → episodes · Up from the episodes → Favourite → the plot's line (OK: About this series) | Previous screen |
| An actor (§4.9.1) | Films · Series | The first card of the kind one came from | Down, Up between the two rows, each on its remembered card | The page it was opened from; focus on the person |
| Search (v0.2) | field · filter (the laptop's, on the table) · result rails | The field (TV: keyboard closed) | Down from the field → the filter, else the first non-empty rail · Up from the first rail → the filter, else the field · Up from the field → tabs | The TV: a row → field. The laptop: a rail → its first card → field; a filter → All. Field → Home |
| Settings | sections · pane | The list of sections, on the one open last (the first time: Accounts) | Right or OK → pane · toward inline-start from the pane → sections | Pane → sections; sections → Home |
| Audio and subtitles | one list (3 sound rows, the switch, 3 subtitle rows) · row buttons | The first sound row | Up/Down through the list · Right → Move up → Move down · Left back to the row (§4.12.2) | Previous screen |
| Diagnostics, Status, About | rows · buttons | The main button (Show report, Check now) or the first row | Diagnostics on TV: Left from Show report → Test the keys · Down → the formats' box → the logs' tabs → the list. About: Down from Open-source licences → Film database, when it is there | Previous screen |
| Dialog | buttons | The safe default (Stay, Cancel, Continue) | Focus is trapped inside (US-11 AC3) | Close = Cancel |
| Players | see §4.11.1 and §4.11.3 | Seek bar (VOD) · none (live) | — | §5.2 rows 3–5 |
| Player, nothing plays (US-51c, §4.14) | one line of keys: what can be done for this, then the way to something else. The line of sources over it takes no focus | **Choose the source** when other accounts are asked; else it isn't there, and **Try again** (or the condition's own first action, §4.14.2) | Left/Right along the keys · **Up/Down change channel** (a film: nothing) | Leaves the player |
| Sources, opened by Choose the source (§4.11.7) | one list, a row per account | The first copy not tried yet, else the first account row | — (one list, Up/Down) | Closes; focus back on Choose the source or More |

**Movies and Series zone moves:**

```mermaid
flowchart LR
  ACC["Accounts control"] -- "Down" --> TABS["Sections"]
  TABS -- "Up" --> ACC
  ACC -- "OK" --> SH["Side sheet: accounts,<br/>then From, Sort, Hide (J3)"]
  TABS -- "Down" --> GRID["Poster grid<br/>(remembered poster)"]
  GRID -- "Up from row 1" --> TABS
  GRID -- "Left from column 1" --> CAT["Categories"]
  CAT -- "Right / OK" --> GRID
  CAT -- "Up from the first" --> TABS
  GRID -- "OK" --> DET["Film or series page"]
  DET -- "Back (focus restored)" --> GRID
```

**When a source fails (TV, two or more saved accounts):**

```mermaid
flowchart TB
  FAIL["The source fails, after its own tries<br/>(the stream is closed)"] --> MODE{"When a stream fails"}
  MODE -- "Switch automatically, the default" --> NEXT["Backup takes over<br/>stops on the table; Choose the source focused"]
  MODE -- "Ask me" --> ASK["Looking in your other accounts…<br/>Choose the source focused"]
  MODE -- "Do nothing" --> KEYS["The words and the keys<br/>Try again focused"]
  NEXT -- "it plays" --> PLAY["The picture, the notice for 4 s, the source line"]
  NEXT -- "it fails, another in reserve" --> NEXT
  NEXT -- "none left" --> NONE["Channel B doesn't answer<br/>Try again focused"]
  ASK -- "OK" --> SHEET["Sources<br/>(first copy not tried yet)"]
  NEXT -- "OK" --> SHEET
  SHEET -- "OK on a copy" --> PLAY
  SHEET -- "Back" --> ASK
  ASK & NEXT & KEYS & NONE -- "Up / Down, or List, or the last channel" --> ZAP["Another channel"]
  ASK & NEXT & KEYS & NONE -- "Back" --> OUT["Leaves the player"]
```

**Live player states (TV):**

```mermaid
stateDiagram-v2
  [*] --> Watching
  Watching --> Watching: Up / Down zap (passive banner, 4 s)
  Watching --> Watching: Left previous channel
  Watching --> ChannelList: OK
  ChannelList --> Categories: Left
  Categories --> ChannelList: Right or Back, or OK on a category
  ChannelList --> Watching: OK switches channel, or Back, or 10 s idle
  Watching --> OptionsSheet: Right or Info
  OptionsSheet --> Watching: Back or 10 s idle
  Watching --> [*]: Back or Stop (stream released)
```

### 5.5 Focus memory
- **What is remembered,** per screen instance (path + parameters): the focused item's **ID** (never its index), each rail's slide position, the grid or list scroll position, the selected category and the active zone. On touch and desktop, Back shows the remembered item at its anchor (§5.3 rule 4), not at the exact pixel offset (`UI-04`, TL).
- **When it's used:** returning with Back (US-11 AC2), switching back to a tab within the session, and reopening the player's channel list (the playing channel wins).
- **How long:** for the session, in memory, the 30 most recent screens. The last category of Live TV, Movies and Series, and the item in it, are also kept on the device (J10), by identity, for the view and account they belong to. A reload restores the screen from its path and starts with default focus.
- **Cleared:** when the account changes (a different catalogue), when the chooser's view changes between All accounts and one account (OD-15; [ADR-0020](adr/0020-several-accounts-together.md) §9.8: the rails, lists and Home rows it changes, and Home opens on its first row), and for a category when its contents change so much that the item is gone (the focus then follows rule 8 in §5.3).
- **Under All accounts:** a grouped rail entry is remembered by its entry (the category across the accounts), not by one account's category; the source chosen in a Movies or Series entry is remembered per entry for the session, also when the account in use changes (§4.7). With `US-71` the place in a joined grid is a card's: it is found again by any copy of it.

### 5.6 LG Magic Remote pointer
- **Hover = focus.** Pointing at an element focuses it with the normal signs (§2.8); there is never a separate hover look, so two elements never look focused (US-13 AC2).
- **Click = OK. Wheel = vertical scroll** of the list or grid under the pointer, one row per notch, then of the page. Horizontal rails show **‹ › paddles** at their ends, but only in pointer mode, because a wheel can't scroll sideways.
- **Content moving under a still pointer doesn't steal the focus.** Only real pointer movement changes the focus, so a scrolling rail doesn't make the focus jump.
- **A page longer than the TV's screen moves without the arrows too** (`CHORE-SCREEN-20`; Settings and its pages, Diagnostics, Home): by the wheel, by a finger's drag (the page follows it, and its lift presses nothing), and by the cursor held for 0.3 s in the upper or lower 5 % of the screen, where no control rests: it glides, half a screen a second, until the cursor leaves the edge or presses, a key comes, or the page ends. The header slides away first and comes back at the top, as with the arrows. The focus stays where it is; the next arrow goes on from it and shows it. The list in a page turns the same way, a row at a time. The rebuilt lists of Live TV, Movies and Series (`UI-21`) follow the finger and the edge to the px, each in its own column (`CHORE-TV-21`). UNVERIFIED: which of these a TV's browser sends.
- **Switching modes:** the first arrow press after pointing continues from the item the pointer was on (US-13 AC2). UNVERIFIED (G0-1): whether webOS delivers that first key or swallows it while hiding the cursor.
- **Targets** are at least 64×64 TV px. Every screen that relies on the Back key also shows **‹ Back** at the top-start in pointer mode, so the pointer alone can do everything (US-13 AC3).
- **Player:** moving the pointer shows the controls; clicking the video area shows or hides them. Every key action has a visible button in pointer mode (−10, play/pause, +10, Next episode, Previous film, Next film, Channel list, Previous channel).
- The app listens to webOS's `cursorStateChange` where it's available (the packaged app, Later or with D-9), and to the pointer events themselves in the browser.

### 5.7 Desktop keyboard
| Key | Action | Release |
|---|---|---|
| Arrow keys | D-pad | v0.1 (US-11 AC4) |
| Enter | OK | v0.1 |
| Escape; Backspace outside text fields; the browser's Back button; Alt+← | Back | v0.1 |
| Space | Activates the focused button; in the player, play/pause | v0.1 (PRD §5.4) |
| PageUp / PageDown | Live player: next / previous channel. On a film: next / previous film (§4.11.8) | v0.1 (PRD §5.4; films in round 14, US-70) |
| Tab / Shift+Tab | The browser's normal order; the focus engine follows | v0.1 (accessibility) |
| F full screen · M mute · / search · Home / End first and last item · PageUp/PageDown one screen in grids | Shortcuts | Later (`NAV-09`; "/ search" needs v0.2) |

Desktop mode uses the mouse-first layout. To test TV flows on the laptop, open the app with `?ui=tv` in a 1920×1080 window (US-15 AC2).

### 5.8 Touch gestures (phone and tablet)
| Gesture | Action | Release |
|---|---|---|
| Tap | Activate; in the player, show or hide the controls (a tap on a side third waits 0.3 s for a second tap) | v0.1 |
| Vertical scroll | Pages and lists, with momentum | v0.1 |
| Horizontal scroll | Rails and chip rows, snapping to card edges | v0.1 |
| Long press on a card, a channel or a category | Opens its sheet. The same actions are always reachable with a visible key: the ⋯ of its page, of the player or of the header | v0.1 |
| Edge swipe back | The system's, where it exists. UNVERIFIED (G0-3) for Home Screen apps; the ‹ Back button covers it | v0.1 |
| Pull to refresh | Not used: content refreshes itself | — |
| Double-tap the left or right third of the video | −10 / +10 s; each further tap within 0.7 s seeks 10 s more on that side; a tap in the middle third ends the run. A slow double-tap counts too: the second tap may come up to 0.7 s after the first one's lift, and the controls the first tap showed take no tap meanwhile (`CHORE-PLAYER-12`). The feedback on that side is a plain arrow and what the head really moved ("−4 s" near the start) | v0.1 (OD-14 item 2, `NAV-08` lite, US-42c) |
| Vertical swipe that starts on the right half of the video | The volume: up louder, half the picture's height for the whole range, where the browser lets the page set it (not on the iPhone) | v0.1 (OD-14 item 2, US-42c) |
| Sideways swipe on live video (a channel with a list) | Left: next channel; right: previous channel, when the finger lifts at least 48 px away | v0.1 (OD-14 item 2, US-42c) |
| Drag on the seek bar of a film or an episode | The time goes where the finger is, and stands over it, readable, while it drags; it is asked for when the finger lifts | v0.1 (US-42) (amended 2027-01-02) |
| Sideways drag in the low part of a film or an episode: the table, its words and hours included, but not a key | The time moves with the finger from where it is. With the controls gone, the drag brings them back and moves the time the same way. Never another film | v0.1 (US-70) (amended 2027-01-02) |
| Sideways swipe on the picture of a film (a film with a list, §4.11.8), **once the controls are gone** | Left: next film; right: previous film, when the finger lifts at least a quarter of the picture's width away and went at least twice as far across as up or down. With the controls on the screen it does nothing: **Next film** is a key there | v0.1 (OD-17, US-70, round 14) (amended 2027-01-02) |
| A swipe that starts within 24 px of the left or right edge | Nothing in the player, on the seek bar neither: it is the system's (Android's back gesture). One that starts further in and that the system takes for Back moves no time: the time and the controls are again as they were. So does a finger that lifts while the line comes back | v0.1 (amended 2027-01-02) |
| Swipe down on the player | Close it | Later (`NAV-08`) |
| Pinch on the video | Zoom to fill | Later (`PLY-09`) |

The sides are physical, as the seek bar's: time runs left to right in both writing directions (§7.7). A second finger ends any gesture, and a drag of the time then moves nothing; but of two fingers, one on the seek bar and one beside it, the first to hold the time keeps it, and the other does nothing. Page zoom is never disabled, for accessibility. Only the video surface ignores pinch in v0.1. (amended 2026-12-20, DOC-0020: OD-14 item 2 brought the player gestures forward; the swipe on live is sideways, not up and down, because a vertical swipe on the right half sets the volume.) (amended 2027-01-02, the owner's first test of the app on the Fold: a drag on a film's time changed the film. The seek bar took no finger, so the picture under it took each drag as a swipe of 48 px. The bar takes its own fingers again, and a film's swipe now has to be meant. Live keeps its 48 px: nothing there is dragged. On the unfolded Fold the table never leaves, so "the controls" are the keys on the picture. UNVERIFIED on the device.)

**Play and Pause while a stream reconnects** (2027-01-02, `AND-04`): the press is kept, and the stream opens as asked last. So that the person sees it was heard, the key shows the state asked for while "Reconnecting…" stays:
- **A film or an episode on the phone, the tablet and the laptop:** play or pause stays at its place, without −10 and +10, for a seek does nothing until the stream is back.
- **A channel that the platform paused** (a call, headphones pulled out): its big Play stays, and goes once pressed. A second press, by a headset or a keyboard, gives that pause back; a channel that played can't be paused.
- **A film on the TV** has no such key (J7), and nothing there says "paused". The press is kept all the same; what was heard isn't said. Known, and left.

### 5.9 Press budgets (TV, from the first row of a top-level screen)
**The paths of the look,** counted with Salon open on Home and the focus on the first card. A press is one key; `n` is the number of moves inside a list, `c` the number of categories crossed. "v2" is what this document described before; neither column was measured on a TV.

| # | Path | Keys | Presses | v2 | From |
|---|---|---|---|---|---|
| 1 | The usual channel | OK if it is the last thing watched, else Right, OK. Any favourite: Down, `n`, OK. From Live TV: Up, Right, Down, `n`, OK | 1 or 2 · 2 + n · 4 + n | 1 to 3 + n | J1 |
| 2 | Go on with last night's film or episode; an episode that was finished: the next one, at the same place (§4.5) | OK; Right, OK when a channel was watched since | 1 or 2 | 1; 2 for a next episode | J1 |
| 3 | Next channel · last channel · from the list · from another category | Up · Left · OK, `n`, OK · OK, Left, `c`, Right, `n`, OK | 1 · 1 · 2 + n · 4 + c + n | The same | — |
| 4 | This evening, and choose | Down, `n`, OK | 2 + n | — | J2 |
| 5 | A film by browsing, up to the picture | Up, Right, Right, Down, `n`, OK, OK; another category: Left, `c`, Right more | 6 + n · 8 + c + n | 7 + c + n | J3, J10 |
| 6 | Next episode while one plays · at its end · another season | Down, OK · nothing · Down, Left or Right, Up, OK | 2 · 0 · 4 | 5 to 8 · 0 · 5 | J7, J8 |
| 6b | **Another episode while one plays** (`US-34b`): of the season · of the season before or after · while the last episode plays | Down, Right, OK (Episodes), `n`, OK · Down, Right, OK, Right (or Left), `n`, OK · one Right less: Down lands on Episodes | 4 + n · 5 + n · 3 + n | Not possible without leaving the player | — |
| 7 | Subtitles in a film · in an episode · sound on a channel | Down, Right, OK, Down, OK · two Right more · Right, Down, OK, Down, OK. The sheet then stays (J18): Back closes it, 1 more | 5 · 7 · 5 | 7 to 8 · 5 | J6, J7 |
| 8 | A source fails: by itself · by hand | nothing · OK (Choose the source, focused), `n`, OK; `n` is 0 for the surest copy | 0 · 2 + n | not by default · 2 for an offer, 4 or more in the sheet | J9 |
| 9 | Favourite: a channel · a film's or series' page · a film while it plays | Right, OK · Right (series: Up), OK · Down, Right × 3 (More), OK, OK; one Right less on the last film | 2 · 2 · 6 | 2 · 2 · 6 to 8 | J6, J7 |
| 10 | One account instead of all | Up, Up, OK, `n`, OK | 4 + n | 4 + n | — |
| 11 | First start, on the TV's side | OK | 1 | 3 | J11 |
| 12 | Change a setting | Up, Right × 4 (Settings), Down (the sections, on Accounts), Down (Playback), Right (its rows), Down, OK, for the second row of Playback | 10 | about 10 | J12 |
| 13 | Leave from Home (the Android app) | Back | 1 | 3 | J5 |
| 14 | Another section from deep inside a grid | Back, side, Down | 3 | 5 | J4 |
| 15 | Films by language and year (§4.7.1, `UI-22`), from the first poster: the year before · the best of the next language · a Turkish title of 2024 · an Egyptian one of the 1990s | Left, Down, Right · Left, Left, Down, Right, Up, Right · the table of §4.7.1 | 3 · 6 · 10 · 15 | — | J3 |
| 16 | The actors (§4.9.1, `UI-23`), from a film's first key: an actor's newest film, its page · "In the same category" | Down, `n`, OK, OK · Down, Down | 3 + n · 2 | — · 1 | OD-33 |

**On an upright phone** (J15): the next channel is 1 tap on the rocker, or a swipe, and the last one 1 tap; another channel of the list is 2 taps, **List** then its row; another episode 2 taps, **Episodes** then its row (a third for another season). **On the unfolded Fold** (J17) it is 1 tap, on its row (2 when the list was dimmed). **On both,** Settings is 2 taps from a section (J16), a chosen account 2, a card's sheet 1.

**The budgets the PRD sets, and the rest:**

| Task | PRD target | Path | Presses |
|---|---|---|---|
| Keep every account the phone sent | — (US-05) | OK on **Keep ‹n› accounts** (focused on arrival) | 1 |
| Resume the latest film or episode after launch | One press (US-16); two after a channel (J1) | OK on the first card of Continue; Right, OK when a channel was watched since (path 2) | 1 or 2 |
| Switch account | ≤ 4 (US-07) | Up (tabs) · Up (account chip) · OK · OK | 4 (+1 when a banner is shown) |
| Back to All accounts from one account (two or more saved accounts) | One tap (OD-15, read as one tap in the open list; ADR-0020 open question 5); ≤ 4 (US-69 AC9) | Up (tabs) · Up (account chip) · OK (focus on All accounts) · OK | 4 (+1 with a banner) |
| Show one account from All accounts | ≤ 4 for the account in use (US-69 AC9) | Up · Up · OK (focus on the account in use) · OK; another account: one Down per row | 4 + n, n the rows between (+1 with a banner) |
| Play from another account after a failure ("Ask me") | — (US-65) | OK (Choose the source, focused) · Down to the copy · OK. Touch: one tap on an offer | 2 + n, n the copies above it (path 8) |
| Show another account's category (Movies, Series) | — (US-69) | Up · Up · OK (the accounts' sheet) · Down to From · OK · Down to the account · OK | 5 + n |
| Open Search from Home (v0.2) | ≤ 2 (US-37) | Up (tabs) · Left (Search, selected on focus) | 2 (+1 with a banner) |
| Favourite the focused channel in Live TV | ≤ 2 (US-25) | Right (its side sheet, Add to favourites focused) · OK | 2 |
| Favourite the playing channel | ≤ 2 (US-25) | Right (options sheet, Favourite focused) · OK | 2 |
| Favourite a film or series on its detail page | ≤ 2 (US-39) | Right · OK | 2 |
| Play a favourite channel after launch (P3, M12) | Unaided, first try | Down (the evening) · Down to the channel · OK | 2 + n (n the channels above it; 1 + n when Continue is empty) |
| Another episode while one plays | — (US-34 AC4) | Down · Right (Episodes) · OK · Up or Down to it · OK; the season after: Right before OK (path 6b) | 4 + n, n the rows between; a season further, 1 more |
| Next film | — (US-70) | CH+; on a remote without channel keys: Down · Right, Right (Next film) · OK | 1; else 4, fewer when the film has no choice of audio or subtitles |
| Previous film | — (US-70) | CH−; on a remote without channel keys: Down · Right × 3 (More) · OK · Down (Previous film) · OK | 1; else 7, fewer in the same case |
| Play the next film at the end of one | — (US-70) | OK on **Play next film** (focused) | 1 |
| Leave the player | 1–2 (US-12) | Back (hide controls) · Back | 1–2 |
| Accept the language step's defaults (S20) | 1 (US-63 AC7) | OK on **Save and continue** (focused on arrival) | 1 |
| Untick one live category in S20 | — | Right (list) · Down to the row · OK · Left · OK (Save) | n + 4, where n is the row's position |

---

## 6. Remote key mapping

### 6.1 Keys by device
Key codes from research §3.1 and LG's documentation. Codes marked UNVERIFIED are logged by the G0a probe page in Step A (OD-02 D-7) and, from v0.2, on the Diagnostics screen (S18); the map is then corrected. **The key map is data** (one table per platform, PRD §5.9 E3), matched on `event.key` first and `keyCode` second; webOS often reports `Unidentified` for its special keys, so the code is the reliable part there. *(2026-12-24: the CHiQ's column is still UNVERIFIED. `AND-00`'s own test of the keys doesn't count; the key test of `US-52b` will settle it. The keys that its remote has are in the [results](qa/and-00-results.md).)*

| Logical key | LG webOS browser (`keyCode`) | Android TV, in the app's page (`event.key`, UNVERIFIED: the key test of `US-52b`) | Desktop | iPhone |
|---|---|---|---|---|
| Up / Down / Left / Right | 38 / 40 / 37 / 39 | `ArrowUp` … | Arrow keys | — |
| OK | 13 | `Enter` (from the D-pad centre key) | Enter | — |
| Back | 461, and/or a history back (G0-1) | The app's `back` message, once a press (ADR-0021 §6); in a browser, a history step | Escape · Backspace outside fields · browser Back | ‹ Back button |
| Play | 415 | `MediaPlay` | `MediaPlay` (media keyboards) | System controls |
| Pause | 19 | `MediaPause` | `MediaPause` | System controls |
| Play/Pause toggle | — | `MediaPlayPause` | `MediaPlayPause`; Space in the player | System controls |
| Stop | 413 | `MediaStop` | `MediaStop` | — |
| Fast-forward / Rewind | 417 / 412 | `MediaFastForward` / `MediaRewind` | — | — |
| Next / previous track | — | `MediaTrackNext` / `MediaTrackPrevious` | Same | System controls (UNVERIFIED) |
| Channel + / − | **Not delivered to apps** (research TL;DR 1) | `ChannelUp` / `ChannelDown` | PageUp / PageDown | — |
| Digits 0–9 | **Not delivered to apps** | `0`–`9` | `0`–`9` | — |
| Red / Green / Yellow / Blue | 403 / 404 / 405 / 406 | `ColorF0Red` / `ColorF1Green` / `ColorF2Yellow` / `ColorF3Blue` | — | — |
| Info | — | `Info` | — | — |

**Back can arrive as a key, as a history change, or both.** Each platform profile in the key map says which (`backDelivery`, [`03-architecture.md`](03-architecture.md) §3.4.6), so one press is always handled exactly once.

### 6.2 What each key does
**Browsing and dialogs (TV mode)**

| Key | Rails, grids, lists | Text field | Dialog, menu, popover |
|---|---|---|---|
| Arrows | Move the focus (§5.3, §5.4) | Focused: move between fields. Editing: owned by the keyboard | Move between options (trapped) |
| OK | Activate | Start editing (opens the system keyboard) | Activate |
| Back | §5.2 | Editing: closes the keyboard. Focused: §5.2 | Close (= Cancel) |
| Play / Play/Pause | On a playable item (Continue watching, Up next, a channel): play it | — | — |
| CH+ / CH− | In the Live channel list: one screen up / down | — | — |
| Digits, colour keys, Info | Not used in v0.1 (logged by the G0a probe) | Digits type | — |

**Players**

| Key | Film/episode, controls hidden | Film/episode, controls shown | Live, nothing open | Live, channel list open | Live, options sheet open |
|---|---|---|---|---|---|
| Up | Show controls | Button row → seek bar | **Next channel** | Move up the list | Move up |
| Down | Show controls, on the first key | Seek bar → button row | **Previous channel** | Move down the list | Move down |
| Left | −10 s (held: −30, −60) | Seek bar: −10 s · row: previous button | **Previous channel** | Open categories | — |
| Right | +10 s (held: +30, +60) | Seek bar: +10 s · row: next button | **Options sheet** | The channel's options sheet | — |
| OK | Play/pause + show controls | Seek bar: play/pause · row: activate | **Channel list** | Switch channel | Activate |
| Back | Leave (position saved) | Hide controls | Leave | Close one panel | Close |
| Play, Pause, Play/Pause | As labelled, show controls | As labelled | Banner (no pause on live) | — | — |
| Stop | Leave | Leave | Leave | Leave | Leave |
| FF / RW | +30 / −30 s per press | Same | — | — | — |
| CH+ / CH− | Film: next / previous film (§4.11.8) · episode: — | Same | Next / previous channel | Page up / down | — |
| Next / previous track | Next episode or next film / start over | Same | Next / previous channel | — | — |
| Digits | — | — | Later: number entry | Later | — |
| Colour keys | Later proposal (`NAV-04`): Red Favourite · Green Channel list · Yellow Audio · Blue Subtitles, with on-screen hints | Same | Same | Same | Same |

**When nothing plays** (a failure or a stopped channel, §4.14), these rules hold instead: Up, Down, CH+ and CH− change channel; Left and Right walk the keys on the table; OK does the one that has the focus; Back and Stop leave. On a film Up and Down do nothing.

### 6.3 Holding keys
- Arrows: key repeat with acceleration (§5.3 rule 5).
- Left/Right in the VOD player: 10 s steps, 30 s after 1 s held, 60 s after 3 s; one seek, 500 ms after release.
- Up/Down zapping while held: the banner flips through channels at the repeat rate; only the channel showing at release is tuned, 400 ms later (US-20 AC3). CH± on a film work the same way, and stop at the ends of the list (§4.11.8).
- **No action needs a long press on TV.** A long OK is a shortcut, and only that (J13):

  | Long OK on | Opens | Without it |
  |---|---|---|
  | A channel | Its side sheet | Right (in the evening grid: Left to its plate, OK) |
  | A poster | Favourite, Source, Remove from Continue | The page: Favourite, then More |
  | A card of Continue (built, `US-34b`) | A side sheet with what its ⋯ has on the other devices: Resume, From the start, **See the series** (an episode), Remove from Continue; a next episode: Play, See the series | An episode's seasons and episodes: play it, Down, Right, **Episodes**. The series' page: Series or the search, then its **More**, which removes it from Continue |
  | The picture | The player's More | Right on a channel; Down, More on a film |
  | A category | Where it comes from, its order, Hide | The accounts' side sheet, second group; Settings |

  The chevron at the end of a lit row teaches the way that always works. One line at the foot of the table, "Hold OK for more", shows the first three times a grid is opened. UNVERIFIED that a WebView delivers the held key.

---

## 7. Accessibility and internationalisation

### 7.1 Contrast
The target is WCAG 2.2 AA where it applies (PRD §5.7). What must be measured, and where, is in §2.2: every text pairing at least 4.5:1, control edges and marks at least 3:1, the focus frame at least 3:1 against both the item (thanks to the dark gap) and the background. **Each variant of the wall's light is a background of its own:** a check done on one says nothing about the others.

### 7.2 Text size
- TV: the minimums in §2.4 (body 24, headings 32, nothing under 22 TV px). The text-size setting (`A11Y-02`, Later) multiplies the TV root size by 1.15 or 1.3. **v0.1 layouts must already hold at 1.3×, in French too** (QA check), so Later adds only the setting.
- Phone and desktop: sizes are in rem from the browser's root, so browser zoom and text size work. Content reflows without loss up to 200 % (WCAG 1.4.4). Text containers never have fixed heights; card titles wrap to two lines.

### 7.3 Screen readers (VoiceOver in v0.1, `A11Y-03` lite)
- **Names:** every interactive element has a role and an accessible name. Icon-only buttons have text names ("Close player", "Favourite").
- **Structure:** one `h1` per screen (visually hidden on Home and in the player; on the laptop's Home it is the wall's title, and the page itself has the name "Home"); `header`, `nav` and `main` landmarks; the tabs are a `nav` with `aria-current="page"`.
- **Cards** are one control each, with a full name even where the card shows no words (TV): "The Long Film Title, 2019, 32 minutes left, ends at 22:06, plays in VLC". Posters and logos have empty `alt`, because the name is on the control. **The wall is not a live region:** it repeats the focused control's name, which is read already.
- **The evening grid** is a list of channels, each with its programmes: "Channel B, The Match, live, on now, ends at 22:00", then "Channel B, After the match, at 22:00". The time line and the hour's line are hidden from screen readers.
- **Virtualised lists and grids** use list semantics with `aria-setsize` and `aria-posinset`, so VoiceOver says "item 12 of 5,000".
- **Toggles** use `aria-pressed` ("Favourite, on"). **Switches** use `role="switch"` ("Français, on"). **S20 review rows** are check boxes named from the category and its state ("FR | News, shown").
- **Language of parts** (PRD §5.7): the root `lang` follows the interface language; language names (Français, العربية, English) and the S20 switches carry their own `lang`, so VoiceOver switches voice. Language chips are read by their spoken names (§4.18).
- **Seek bar:** `role="slider"` with `aria-valuetext` such as "42 minutes 10 seconds of 1 hour 52 minutes".
- **Announcements:** status changes (toasts, "Reconnecting…", search result counts, "Sent. Look at the other device.") go to a polite live region. Player and check-card errors use `role="alert"`. **Countdowns are not live regions**, so they don't speak every minute.
- **Codes** are read digit by digit ("Code: 4 8 2, 9 1 3").
- **Route changes:** on touch and desktop the screen title is focused and read; on TV the initial focus rule applies (§5.4).
- **Dialogs and sheets:** `role="dialog"`, `aria-modal`, labelled by their title; focus trapped and returned on close.
- **v0.1 test** (US-60 AC2) on the iPhone with VoiceOver, in English and in French: log in (form, check card, save) · open a film (Movies tab, category, film) · Play · Pause · Back.

### 7.4 Reduced motion
`prefers-reduced-motion: reduce` sets every duration to 0 except fades of 100 ms or less (§2.9). The next-episode countdown is text, not an animation. Nothing flashes more than 3 times a second.

### 7.5 Colour-blind safety and timing
- Never colour alone (§2.3): status = icon + word; progress = position of the dot; playability = words; the open section = a dot, or a key's shape, and semibold; the chosen option = a tick and semibold; focus = frame, size and fill.
- **Timeouts that hide things** (controls 5 s, channel list 10 s, options sheet 10 s, the live table 4 s) only hide information that comes back on any key (PRD §5.7). Nothing that needs a decision times out in under 60 s ("Still watching?").
- Toasts carry only confirmations, never the only copy of important information.

### 7.6 Internationalisation (v0.1: English and French; Arabic interface Later)
**Two complete interface languages in v0.1** (OD-02, `I18N-02`, US-61 AC2): English and French. The interface follows the device (French when the browser's language starts with `fr`), and Settings → Display → **Interface language** overrides it (§4.12.3). **Content languages are separate** (§4.17): the interface language never filters categories, and the content choice never changes the interface.
- **All strings in catalogues** (`en`, `fr`), with ICU plural rules: English "1 hour / 2 hours"; French uses the singular for 0 and 1 ("0 film, 1 film, 2 films"). No sentences glued together in code, no text in images (US-61 AC1). The build fails when a French string is missing.
- **Length budget: every label is designed for French at +30 %.** The pseudo-locale test (accents, +35 % length) still runs on TV and phone for every release (US-61 AC1). Short labels grow the most, so:
  - **Buttons and tabs never truncate.** They have a minimum width only and grow with their label. On the phone a button may wrap to two lines; on TV it grows instead.
  - When a row of buttons doesn't fit, it **wraps** (phone) or **stacks vertically** (TV dialogs and action rows), keeping the same order and the same first focus.
  - **The TV tab band is checked with the French labels** ("Accueil · TV en direct · Films · Séries · Réglages", and "Recherche" from v0.2), not the English ones.
  - Row labels wrap to a second line; values and chevrons keep their place at the inline-end.
  - No fixed-width text boxes, and no box sized for the English text.
- **Typical French lengths** (draft wording for layout checks; the final French is checked by someone at home, §10.2):

  | English | French (draft) | Growth |
  |---|---|---|
  | Live TV | TV en direct | +71 % |
  | Show adult categories | Afficher les catégories pour adultes | +71 % |
  | Reset to automatic | Revenir au choix automatique | +56 % |
  | Can't reach the provider | Impossible de joindre le fournisseur | +50 % |
  | Save and continue | Enregistrer et continuer | +41 % |
  | Check account | Vérifier le compte | +38 % |
  | Type the details with the remote | Saisir les informations avec la télécommande | +38 % |
  | Subtitles for other languages | Sous-titres pour les autres langues | +21 % |
  | Continue watching | Reprendre la lecture | +18 % |
  | What does your family watch? | Que regarde votre famille ? | −4 % |

- **French typography:** the catalogue strings carry a narrow no-break space (U+202F) before `?`, `!`, `:` and `;` and inside « », so a line never breaks before the punctuation.
- **Formats** use `Intl` in the interface language (English with the `en-GB` tag, for the day before the month) and the device's time zone (US-61 AC3), always on a 24-hour clock:

  | | English | French |
  |---|---|---|
  | Date and time | Tue 8 Dec, 21:40 | mar. 8 déc., 21:40 |
  | Date with year | Tue 8 Dec 2026 | mar. 8 déc. 2026 |
  | Expiry line | Expires Tue 8 Dec, 21:40 | Expire le mar. 8 déc. à 21:40 |
  | Number | 1,240 | 1 240 (narrow no-break space) |
  | Duration | 1 h 52 min | 1 h 52 min |
  | Countdown | 3 d 4 h · 23 h 41 min · less than a minute | 3 j 4 h · 23 h 41 min · moins d’une minute |
  | Relative time | 2 min ago | il y a 2 min |
  | Position pill (v0.1, TV) | 1,240 of 5,000 | 1 240 sur 5 000 |
  | An episode: short name · in a sentence | S2 E5 · Season 2, episode 5 | S2 É5 · Saison 2, épisode 5 |

  Durations and countdowns come from catalogue strings with plurals, because `Intl.DurationFormat` doesn't exist in Chromium 79. UNVERIFIED (G0b): that the LG browser and the CHiQ WebView carry French `Intl` data; where one doesn't, the catalogue supplies the French day and month abbreviations.
- **Provider text** (titles, names, plots) gets `dir="auto"` and is wrapped in `<bdi>` inside an interface sentence ("Replace details for “‹nickname›”"), so Arabic and mixed titles display correctly in both interfaces (US-61 AC4). In lists and grids, the name is an inline `<bdi>` inside a block with the interface direction, so all rows line up on one side.
- **The Android app has its own words** where a browser's sentence speaks of itself (`AND-03`): "this browser" is "this device" or "this app" ("cet appareil", "cette application"), and "reload the page" is "close Salon and open it again" ("fermez Salon et rouvrez-le"). The key **Reload** is **Start Salon again** ("Redémarrer Salon"). This document gives the browser's words; the app's are beside them in the catalogues. A browser is named only where one is meant: the page that sends the accounts (§4.3.1), the home server's address (§4.12.5).
- **Language names** are written in their own language: Français, العربية, English (S20 switches, track orders, track menus, the interface-language menu). "Subtitled" and every other word follow the interface language.
- **Sentence case** everywhere; no all-caps.

### 7.7 Right-to-left readiness (Arabic interface Later)
v0.1 and v0.2 ship left-to-right interfaces only (English and French). **Arabic content appears from v0.1** (provider titles, category names, the العربية switch), so mixed-direction text must already display correctly (§7.6, US-61 AC4). Nothing may block a mirrored layout when the Arabic interface comes (`I18N-03`, Later; sooner if PRD Q19 says someone at home needs it).

| Element | In a right-to-left layout |
|---|---|
| Page structure, header order, tab order, rows, grids, the category list, side sheets, the window's place and the lamp's, the two panes of S20 | Mirrored: inline-start is the right edge. Built with logical CSS properties only (lint rule, US-61 AC5) |
| Arrow keys | Still move the way they point on screen. Zone rules are written as "toward inline-start / inline-end", so "Left from column 1 → rail" becomes "Right from column 1 → rail" with no code change (PRD §5.8) |
| Back arrow, chevrons, "next" arrows | Mirrored |
| Player seek bar, transport controls, seek keys (Left −10 s, Right +10 s), progress bars on cards | **Not mirrored:** time runs left to right, following Material's bidirectionality guidance for media controls. UNVERIFIED with Arabic-speaking users; revisit with them when the Arabic interface is built |
| Live player Left (previous channel) / Right (info) | Not mirrored: they're commands, not directions |
| Note for the focus engine | It maps Left/Right to logical previous/next by writing direction ([`03-architecture.md`](03-architecture.md) §3.4.6). The player must read the **physical** Left/Right for seeking, zapping back and the info panel, so these stay fixed in right-to-left |
| Icons for play, pause, search, star, clock | Not mirrored |
| Numbers, channel numbers, codes, clock | **Always the digits 0 to 9,** in every language and also inside Arabic text (OD-22, §7.8) |
| Text alignment | `text-align: start` everywhere, so it follows the direction |

### 7.8 An Arabic block inside a French or English screen (new)
Arabic stands in Salon in two ways. Both are drawn left to right as a page and right to left as a text.

**1. A name from the provider** (a film, a channel, a programme, a category). It keeps the place its row gives it: `dir="auto"` on the text, the box at the row's start like every other. It has the app's own font, no negative tracking, and a line height that is never under 1.4 for one line and 1.5 for two, because its letters go higher and lower than Latin ones. Checked on Home, Live TV and the TV's wall with one long Arabic title each.

**2. The screens, the notices and the lines of the option "prayer times and adhkar"** (OD-21, OD-22; 07 §6.1.1), when the household has turned it on. **They are in Arabic only, the original language of the texts, whatever the language of the menus; changing the app's language doesn't touch them.** So:
- The text comes from the source as it is, vocalised, with its reference; no interface string is glued to it, and no catalogue translates it. The screens' own labels (the names of the prayers, "next") are Arabic strings of the option, kept apart from the interface's catalogues, which hold only what surrounds the option in Settings.
- **Direction and voice:** `lang="ar" dir="rtl"` on the block, so that screen readers change voice and the text runs from the right. A line on Home or a notice is such a block inside a page that keeps its own direction. The option's own screens are right to left as a whole: the title at the right, the clock at the left.
- **Two typefaces, never mixed.** Labels, hours and counts use the app's own font. **The texts themselves use a second one, and the app's font never carries a verse:** it lacks six of the signs they need (U+06D6, 06D7, 06DA, 06E2, 06E5, 06E6; checked on 2026-12-22 in Rubik's source with five sample texts). Proposed: **Scheherazade New** Regular, 30 KB, or **Noto Naskh Arabic**, 31 KB (`woff2`, both under the OFL, both with every sign of the samples; 70 and 41 KB with the whole Arabic range). The item that builds these screens confirms it, with a look at every sign on a TV.
- **How that second file is loaded:** on these screens only, never in the first download. It is one file, with the space (U+0020) in it and no `unicode-range`: with split files the pause marks fall back to another font. The app waits for it (`document.fonts.load`) before it measures or shows a text. If it doesn't come, the screen says so and shows no text, never the text in another font.
- **The app cuts the lines itself,** between words, balanced and centred, from measured widths: Chromium 79 has no `text-wrap: balance`. A pause mark stays with its word. Nothing is justified, hyphenated, shrunk to fit or cut with an ellipsis. A text that doesn't fit is paged, and only at a pause mark that allows a stop.
- **Sizes as drawn:** a short text 84 TV px and 46 px on the phone; a long one 70 TV px, 35 px on the phone, 36 on the open Fold. The line height is about twice the size, so that no sign touches the line above. Labels 28 TV px at least.
- **On the TV as on the phone.** On the TV one text per screen: the text on the wall; on the table its count and, beside it, the texts before and after as dots on a thread. OK counts, and the last count moves on; Left is the next text and Right the one before, as one reads; Back goes up one level. On the phone a tap counts and the same actions have visible keys. The source of a text shows with it (07 §6.1.1 row 5); its place isn't drawn yet.
- **The short lines** (the next prayer by the clock on Home, the notice in the player) are in Arabic too. The notice stands at the top left of the picture, never takes the focus, leaves after about 15 s, and waits while a sheet or the channel list is open.
- No picture, no ornament and no pattern under or around these texts. In the app's code, spacing between pieces is by margins, not flexbox `gap` (Chromium 79), although the drawings use it.

**Digits are 0 to 9, on these screens and everywhere in the app, in Arabic text too:** hours, counts, episode numbers. Salon never writes ٠ to ٩ (a provider's own title is shown as it came). In code, a number inside Arabic text is formatted with `ar-u-nu-latn`, or comes as plain digits.

---

## 8. Component inventory
Components are named as the design system names them in code. Each lists its states; the general look of each state is in §2.8, the sizes in §2.16 and §3.3. **In this chapter "ring + white fill", "ring + scale 1.08" and "accent bar" are v2's words for the signs of §2.8 and the dot of §2.3; "initials" for a film, a series or an episode means the ornament (§2.11).**

### 8.1 State matrix (interactive components)
✓ = the state exists and is designed; — = not applicable.

| Component | Default | Focused | Pressed | Selected | Disabled | Loading | Error |
|---|---|---|---|---|---|---|---|
| `Button` (primary, secondary, ghost, destructive, icon) | ✓ | ✓ ring + white fill | ✓ | — | ✓ focusable on TV, reason shown | ✓ label kept, spinner after 500 ms | — |
| `ToggleButton` (favourite, show password) | ✓ off / on (icon + label change) | ✓ | ✓ | (on = selected) | ✓ | — | — |
| `Switch` | ✓ off / on, with the word | ✓ | ✓ | — | ✓ | — | — |
| `Tab` (TopNav, BottomTabBar, SideRail item) | ✓ | ✓ | ✓ | ✓ current section | — | — | — |
| `PosterCard` | ✓ art + title line | ✓ ring + scale 1.08 | ✓ | — | — | ✓ skeleton | ✓ initials tile |
| `ChannelTile` | ✓ | ✓ | ✓ | — | — | ✓ | ✓ initials |
| `SectionTile` (Home browse tiles) | ✓ | ✓ white fill | ✓ | — | — | — | — |
| `ChannelRow` (+ star button on touch and desktop; on the TV a mark, J6) | ✓ | ✓ row; the star on desktop | ✓ | ✓ playing (▶) | — | ✓ skeleton row | ✓ initials logo |
| `EpisodeRow` | ✓ | ✓ | ✓ | — | — | ✓ | ✓ |
| `CategoryRow` | ✓ | ✓ | ✓ | ✓ accent bar | — | — | — |
| `AccountRow` | ✓ | ✓ | ✓ | ✓ in use | — | ✓ "Checking…" | ✓ status chip |
| `SettingsRow` (value, chevron or switch) | ✓ | ✓ | ✓ | — | ✓ | — | — |
| `TextField` (text, URL, password) | ✓ | ✓ (TV: not editing) | — | — | ✓ | — | ✓ message under the field |
| `TextField` editing (TV) | — | ✓ caret, keyboard open, ring stays | — | — | — | — | — |
| `CodeInput` (6 digits, phone) | ✓ | ✓ per digit | — | — | — | ✓ sending | ✓ "Code expired" |
| `Select` / `OptionsMenu` | ✓ shows the current value | ✓ | ✓ | ✓ check on the chosen option | — | — | — |
| `SeekBar` | ✓ | ✓ thumb enlarged, time label | — | — | ✓ live (hidden) | ✓ buffering marker | — |
| `CheckRow` (S20 review list) | ✓ ticked / not ticked (shape), "Changed by you" | ✓ | ✓ | (ticked) | — | ✓ skeleton row | — |
| `SegmentedTabs` (S20 section counts) | ✓ label + count | ✓ | ✓ | ✓ accent bar | — | ✓ "–" count | ✓ "–" count, panel in the pane |
| `OrderRow` (+ Move up, Move down) | ✓ position number | ✓ row or button | ✓ | — | ✓ first/last button, focusable with a hint | — | — |
| The expiry line and its sheet | ✓ | ✓ | ✓ | — | — | — | (it's an error carrier) |

### 8.2 Inventory

| Component | Where | Variants and key specs |
|---|---|---|
| `Wall` (new) | Shell, every screen; not in the player while something plays | The ground and its light (`data-light`, `data-lamp`), the title, the line of facts or, for a failure, a sentence of up to three lines, the `ArchWindow`; the screen gives the words and the picture's address, the shell keeps the last ones until the next (§2.12, §2.14) |
| `ArchWindow` (new) | `Wall`; Home's and the pages' window on touch | Backdrop, poster, plate, ornament or mark; two pictures at most, 300 ms of rest before a change (§2.14) |
| `Table` + `useTableSlot` (new) | Shell | TV: `--table-top`, one content. Touch: fixed at the foot, slot and tabs (§2.13) |
| `SideSheet` (new; `Sheet` on touch) | One more choice, everywhere | Inline-end, or inline-start for the channel list; group headings, options with a value, a tick on the one in use; Back closes (§2.16) |
| `Thread` (new; replaces `ProgressBar`) | Cards, film page, players, live rows | Track, line, dot; the seek bar is one with a thumb (§2.15) |
| `EndsAt` (new) | Wherever a length is known | The words and the shared minute tick (§2.15) |
| `EveningGrid` (new) | Home (TV, Fold) | §2.17 |
| `Plate` (new) | Channels | Logo or initials on the plate's gradient (§2.11) |
| `Ornament` (new; replaces `InitialsTile` for posters, stills and backdrops) | `Artwork` | Four colour ways × 16 arrangements, the title on a light plate at its foot (§2.11) |
| `FocusRing` | Everything focusable in TV and keyboard modes | The frame, the gap and the halo of §2.8, drawn with two pseudo-elements; the marks inside turn to ink |
| `Icon` | Everywhere | One SVG sprite, `currentColor` and the lamp's two colours, at rest or lit (§2.10) |
| `Artwork` | Posters, backdrops, stills, logos | Placeholder always underneath (`Ornament`, `Plate`); sizes from §3.4; no fade on TV |
| `AppShell` | Root | Wall, top line, table, main, overlay layer, toast layer; sets `data-ui`, `data-light` |
| `TopNav` | TV, desktop | One line: the mark, the sections (v0.1: Home, Live TV, Movies, Series, Settings; v0.2 adds Search first, on the laptop since `US-37`), `AccountChip`, the clock; the clock alone one level down (§3.2) |
| `BottomTabBar` | The table on touch | 4 tabs in v0.1 (Home, Live, Movies, Series), Search is the 5th since `US-37`; icon + label, 64 px. On a phone held sideways, a slab of 72 px at the inline-start, icons only |
| `AccountChip` | The TV's and the laptop's top line; the title's line of the four top-level screens on touch | It names the view (All accounts or the account). An icon alone for All accounts, with the name of a chosen account beside it; on TV its words whenever it is focused; the laptop keeps them. A mark on its corner when an account ends soon (§4.4). Opens `AccountSwitcher`, which becomes `AccountChooser` with two or more (`SideSheet` on TV and desktop, `Sheet` on phone and tablet; §4.4) |
| `AccountChooser` | Header (two or more saved accounts) | `AccountSwitcher`'s list with the All accounts row first; ✓ on the view, "In use", "Left out of All accounts"; initial focus by the view (§4.4) |
| `ExpiryChip` / `StatusBadge` | The accounts' sheet and rows, the check card | Neutral, warning-filled, danger-filled (§2.3); text always present |
| `PlayabilityBadge`, `TagChip`, `WatchedBadge` | Cards, detail pages | Solid dark background on art; words, not colour |
| `LanguageChip` | Cards (top-start, at most 2), the TV's wall, detail pages, search results (v0.2) | Text only: FR, AR, EN, Sub, Dub AR (French UI: VOST, Doublé AR); `surface-3` fill, `type-label`; fixed order; Dub AR replaces AR; category-wide chips left off in that category's grid; no flags or colour coding (§4.18) |
| `LibraryChooser` | S20 Settings variant (two or more servers) | "Choices for: ‹nicknames› ▾"; popover or `Sheet`; the hint line (§4.17) |
| `ContentLanguageStep` | S20, first run and Settings variant | Two panes on TV, one column on the phone: four `Switch`es, a status line (polite live region), the main button, `SegmentedTabs` and a `VirtualList` of `CheckRow`s grouped as Your languages / Not sure / Other languages (§4.17) |
| `TrackOrderList` | Settings → Audio and subtitles | Three `OrderRow`s per list; Move up / Move down buttons; no drag (§4.12.2) |
| `Rail` | Home, Search (v0.2) | Horizontal, anchored first slot, header label, pointer paddles |
| `PosterGrid` | Movies, Series, Search "Show all" (phone, v0.2) | Virtualised; anchored rows; `PositionPill`; the wall says the focused one (TV) |
| `VirtualList` | Channels, episodes, categories, accounts | Anchored third slot; only visible rows + one screen rendered (US-56) |
| `CategoryRail` | Live, Movies, Series: a list on the table (TV, desktop, Fold's Live TV); chips in the slot and a `Sheet` with a filter field on the phone | Select-on-focus with 350 ms pause; Favourites first |
| `AboutSheet` (new) | The film's and the series' page | §4.8: the whole plot, the people, languages and version tags, the provider's own name, the account |
| `Toolbar` | Above grids on the laptop | Title + count, `SourceSwitch` (Movies and Series under All accounts), `Select` (Sort), ⋯ Options; no Filter: smart categories (§4.7). With §4.7.1's rail, **Filters ▾** before Sort |
| `FilterSheet` (`UI-22`) | Movies and Series by language and by year, from the row **Filters** (TV), the filters' key (touch) or **Filters ▾** (laptop) | `SideSheet` on TV, one genre; chips in a `Sheet` off the TV, several genres (§4.7.1) |
| `SourceSwitch` | Movies and Series toolbar, under All accounts | "From: ‹nickname› ▾" from two sources on; plain text for the one source of another account; popover or `Sheet` (§4.7) |
| `Button` family | Everywhere | §2.16's key: 88 TV px / 60 px tall; the main one on touch has the accent's three stops with ink |
| `Select` / `OptionsMenu` | Sort, audio, subtitles, ⋯ menus | `SideSheet` on TV, popover on desktop (six lines at most), `Sheet` on phone; current value shown in the trigger |
| `TextField`, `PasteBox` | Login, search, rename | TV two-state editing; `PasteBox` only on touch and desktop |
| `PairingCode` + `QRCode` | Receive from my phone (S04); the code field of Send to TV (S05) | Grouped digits, `type-numeral-xl`; QR drawn locally |
| `Dialog` | Leave, confirmations, Still watching | Focus trapped, safe default focused, Back = Cancel; on the phone at the foot, without a close key (§2.16) |
| `Sheet` | Phone menus and pickers | Bottom sheet, the close key at the end of its title, scrim; ✕, a drag down, Back or a tap outside closes; no handle (§2.16) |
| `WallNotice` (TV, laptop), `TouchNotice` | Home | The expiry line: expired, expiring, update; one at a time, opens its sheet (§4.5) |
| `Toast` | Confirmations | Never focusable on TV; phone may carry Undo |
| `Notice` | Check card, S20 status line, detail page ("Subtitles may not show on this device"), Search (v0.2) | One line, info icon, non-blocking |
| `ErrorPanel` | Grid area, detail, check card; the player's failure | Icon, title, sentence, actions, **Details** (§4.14). In the player it isn't a panel: the words go on the wall, the actions among the player's keys (US-51c) |
| `SourceStops` (new) | The player when a source fails, two or more saved accounts | The accounts tried, starting and in reserve on a thread, each with its state in words; no focus (§4.14) |
| `SourceOffers` | The same, "Ask me" | The line "Looking…" or "Also in…"; on touch and the laptop up to 3 "Play from" keys with their labels (§4.11.7) |
| `OtherSourcesSheet` | Player (options, More, Choose the source), a film's page | The list **Sources:** a row per account, its copies under it where they differ, states, foot line. Under its heading in a side sheet (TV, desktop, Fold), in a bottom sheet of its own on the phone (§4.11.7) |
| `SourceLine` | Player top bar, live banner, phone title | "‹title› · ‹nickname›" with two or more saved accounts (§4.11.1, §4.11.3) |
| `SourceNotice` | Player | "Now playing from “‹nickname›”", passive, 4 s (§4.11.7) |
| `EmptyState` | Lists, search | One or two lines, at most one action (§4.15.2) |
| `Skeleton` | Any loading area | Shapes of the final layout; static on TV |
| `Spinner` | Inside buttons, status lines | Appears only after 500 ms |
| `VideoSurface` | Player | One reused `<video>`; full-bleed; `playsinline` |
| `PlayerControls` | VOD player | `PlayerTopBar`, `SeekBar` (debounced commit), `PlayerActionRow` |
| `InfoBanner` | Live player | The live table: passive, 4 s, one height in every state (§4.11.3); the actions are the options sheet's |
| `ChannelListOverlay`, `CategoryOverlay` | Live player | Side panels on the inline-start side, 10 s idle close |
| `UpNextCard` | Series playback | Countdown text, Play now / Cancel; over the picture on the TV, under it on an upright phone (§4.11.2). The end of a film has no card: the wall and the table |
| `StatusChip` | Player | "Starting…", "Reconnecting… (2 of 3)", and the passive 4 s "Subtitles: ‹language› · automatic" line (§4.18) |
| `KeyHint` | Colour-key hints (Later) | One line of key glyphs and words |
| `OnScreenKeyboard` | **Later:** search on TV (`SRCH-05`) and login (`ONB-04`) | Search layout: a–z and 0–9 in a 6-column alphabetical grid, plus Space, Delete and Clear (accents aren't needed because search ignores them, US-38). Login layout adds `: / . - _ @` and the shortcut keys `http://`, `.com`, `:8080`. Sits on the inline-start side with results beside it. No wrapping; Back closes it |
| `NumberEntryBox`, `NumberPad` | **Later:** live (`LIVE-03`) | §4.11.5 |

---

## 9. Design QA checklist (every release, on each device)
1. **Safe area:** nothing focusable or textual outside the 5 % margins on either TV.
2. **Type:** no text under 22 TV px on TV; body 24 TV px; the phone's inputs are 16 px (no zoom on focus).
3. **Focus:** exactly one focused element on every screen, including loading, empty, error and dialog states; it is always fully visible; it returns to the same item after Back (US-11).
4. **Back:** each row of §5.2 behaves as written, on LG (key 461), Android TV (the app's `back` message) and desktop (Escape, Backspace, browser Back).
5. **Press budgets:** each row of §5.9 is met.
6. **Pointer only (LG):** every screen and the player can be used with the Magic Remote pointer alone, and with the arrows alone.
7. **Contrast spot checks:** a focused poster next to a nearly white poster still shows a visible frame; the pairs of §2.2 on **each variant of the wall's light**; no pale mark left on a focused control.
8. **Performance by design:** in TV mode, a 2,000-channel category stays under 1,500 page elements; the TV stylesheet has no `filter`, `backdrop-filter` or animated `box-shadow` (lint rule).
9. **Text growth:** the pseudo-locale (+35 %) fits on TV and phone; the TV layout holds at a 1.3× root size.
10. **Right-to-left smoke test:** with `dir="rtl"` forced, layouts mirror without overlap (readiness only; the Arabic interface is Later).
11. **VoiceOver run** on the iPhone (§7.3) and **reduced motion** on the iPhone.
12. **Content-free screenshots:** any screenshot used in documents uses placeholder art and invented names only (PRD §7, L3).
13. **French interface:** every screen in French on TV and phone: no truncated button or tab, no overlap, the French tab band fits, French dates, times and numbers (§7.6).
14. **Language step:** the first run with the defaults takes one press; Back saves; counts update within 100 ms; the "lists didn't load" state; the Settings variant and Reset to automatic (§4.17).
15. **Mixed-direction titles:** the US-61 AC4 fixture displays correctly in both interfaces, in grids, rows, detail pages and the S20 review list.
16. **Language chips and tracks:** chips are words, readable on a focused card; the three OD-01 test items play with the expected automatic sound and subtitles, and the result is recorded (US-44 QA).
17. **The look** (OD-22): one window at most, one main key; the wall names the focus within 100 ms and a picture leaves at most 1 s after the words stop naming it, during a long hold too; the table's box doesn't move while data arrives, nor during 20 zaps; "ends at" shows only with a known length and moves on at each minute.
18. **Missing pictures:** a Home, a grid and a page without any image, and one with failing addresses: ornaments with their titles, plates with initials, nothing jumps.
19. **Arabic** (§7.8): a long Arabic title on the wall, in a row, on an ornament; digits 0 to 9 everywhere; with the option on, its texts in Arabic in both interfaces.
20. **J1 to J18** (§5.4): each screen does what its row says, and nothing of the older design is left beside it.
21. **The Android app's rules** (§3.7): the player's screen paints nothing behind its controls; no raw `100vh`; every screen without the home server.

---

## 10. Open items

### 10.1 Design assumptions to check at Gate 0 (G0a device probe and G0b first build, PRD §9.1)
| # | Assumption | Check (Gate 0 ID) | If it's wrong |
|---|---|---|---|
| UV-1 | The LG browser reports a usable viewport (1920×1080 or 1280×720) and allows full screen | Screen size and Fullscreen API on the LG (G0-1) | Layout already tolerates shorter heights (§3.2); adjust the root scale formula to use the smaller of width and 16:9 height |
| UV-2 | Back on LG arrives as key 461 and/or a history step | Key log (G0-1) | Set `backDelivery` in the LG key-map profile; the screens don't change |
| UV-3 | The first arrow after pointer mode reaches the page | Key log while switching modes (G0-1) | Ignore one swallowed key; nothing else changes |
| UV-4 | The TV system keyboards leave the top half of the screen visible and send input as you type | The owner's use of Search on the TV (`UI-10`), not tried yet | Bring the `OnScreenKeyboard` for search forward (`SRCH-05`, about 2 days). In v0.1 the login form is the only typing, once per account |
| UV-5 | The app can open the keyboard for the next field after Enter | Login form test (G0-1, G0-2) | The user presses OK on each field; with the companion the phone handoff is the recommended path |
| UV-6 | Which keys of the TV's remote the Android app's page receives by itself | The key test of `US-52b` | The app sends the others as messages (ADR-0021 §5) |
| UV-7 | The CHiQ delivers CH±, Info, colour or media keys | Key log (G0-2) | Those rows of §6 stay unused on the CHiQ |
| UV-8 | On the iPhone Home Screen app, inline playback filling the viewport in landscape keeps our overlay and is smooth | G0-3 | Use the system full-screen player in landscape and keep our controls in portrait only |
| UV-9 | The iPhone camera opens the QR code's tailnet address in Safari | Scan test (G0-3) | Keep the code entry from the app (Accounts → Send to TV) as the only path; it is the way to send saved accounts on the iPhone in any case |
| UV-10 | (with the bundled font of §2.4, for the letters it lacks only) The TVs' system fonts are legible, cover French accents and display Arabic provider text correctly (from v0.1) | Type specimen with mixed names (G0-12) | Bundle an Arabic font for that TV (`I18N-06`, v0.1) |
| UV-11 | Static gradient scrims over video cost nothing noticeable on the LG | Player overlay test with frame timing (G0-1, G0-10) | Replace gradients with solid bars behind the text |
| UV-12 | "Leave" can close or leave the page in the TV browsers | Leave dialog test (G0-1, G0-2) | Replace "Leave" with the "Press Home on your remote" hint |
| UV-13 | The engines expose subtitle tracks, with languages, for the OD-01 test items | G0-18 | Menus stay hidden where nothing is exposed; the category hint (US-44 AC6) and the "Subtitles may not show" notice (AC9) carry the rest |
| UV-14 | The TV engines format French dates and numbers through `Intl` | First build on each TV (G0b) | Catalogue fallback for French day and month names (§7.6) |
| UV-15 | The classifier's pre-ticks match what the household expects on the real category list (about 210 kept) | G0-7 run on the QA account's list | Adjust the rule data (`dataVersion`); the review list lets the owner fix the rest |
| UV-16 | The five French tabs fit the TV tab band | First build on the LG (G0b) | Shorter French labels ("Direct" for "TV en direct") |
| UV-17 | (OD-22) The wall's light shows no steps on the household's TVs, and costs nothing while the focus moves | **No cost that changes a result on the TV,** over a video (`UI-21`'s measure, 2026-12-25); the steps: the owner's eye, still open | The lighter looks of §3.7, in their order |
| UV-18 | (OD-22) The big picture's change keeps the focus under 100 ms on the modest TV | Chromium 79 with a slowed processor, each item; the CHiQ at its turn | Wait 500 ms instead of 300; then `w300` in the window |
| UV-19 | (OD-22) The chosen font reads well at 3 m, in French and Arabic, at 22 and 28 TV px | The owner, on a TV | One size up for `type-secondary`; then the system font under 24 TV px |

### 10.2 Questions for the owner
These need the owner; the design works with the stated defaults until they are answered.
1. **Name and icon:** the name is answered: **Salon** (OD-04). The icon is the mark of §2.10, an arch over its dot (`UI-12`), unless the owner objects.
2. **What the TV opens on:** answered on 2026-12-22 (OD-22): Home by default, with a setting "When Salon opens", Home or the last channel (J14).
3. **Magic Remote habits:** does the household mostly point with the Magic Remote, or use the arrows? Pointer-mode polish (paddles, visible Back) is in v0.1 either way; the answer sets QA priority.
4. **Text size on the TVs:** does anyone in the household need larger text now? If yes, the text-size setting (`A11Y-02`, Later) could move into v0.1 (about 1 day, the layouts already allow 1.3×).
5. **French wording:** who at home checks the French strings before v0.1 ships? The design uses draft French (§7.6).
6. **French chip labels:** `VOST` and `Doublé AR` (the design's default), or longer words such as "Sous-titré"?
7. **The colouring and the font:** answered on 2026-12-22 (OD-22): Velours (§2.2) and Rubik (§2.4).
8. **The 18 changes to what is already in the app,** J1 to J18: answered on 2026-12-22, yes (§5.4, and OD-22 item 7 for how they were asked).

---

## 11. What the new look changed, dropped and kept (OD-22)
For whoever knew v2, and for the reviewer of each item.

**Section numbers.** Every number of v2 is still in use for the same subject: the code and the briefs cite this document about 2,900 times by section. New ones only: §2.12 to §2.17, §3.6, §3.7, §7.8, §11. **Every change to something the owner has tried is either a J of §5.4, which has the owner's yes, or a line below, with its reason.**

**Dropped on purpose:**

| Rule of v2 | Now | Where |
|---|---|---|
| P5: neutral interface, colour comes from the posters | The room has colours of its own; there is one lamp | §1, §2.2 |
| System fonts only | One bundled family, for Latin and Arabic | §2.4 |
| Selection = a bar beside the item | The lamp's dot and semibold | §2.3, §2.8 |
| Focus ring of 4 px white with a 2 px gap; white fill for text controls | Four signs; a frame of 7 px with a 7 px gap; linen fill with a ring in the lamp's colour | §2.8 |
| Initials on one of eight colours for a missing poster | The ornament with its title. Initials stay for a missing channel logo, on the plate | §2.11 |
| Two header lines on TV, which slide away in a grid | One top line that stays | §3.2 |
| A side rail on the tablet | The table with its slot | §2.13, §3.1 |
| **On the TV:** Live TV's third column; the star as a control inside a row | The wall; the channel's side sheet. On touch the star stays a control at the row's end, one tap | §2.16, §4.6 |
| Home: Up next as its own row and the browse tiles as the last row (J1); a row of favourite channels (J2) | One row "Continue"; tiles only for an empty Home; the evening grid | §4.5 |
| Home's banner before an account ends: a box with its sentence and three buttons | One line with the same words; a press or a tap opens the same actions. Reason: the box took the place of a row, and pushed the rest down as it came and went | §4.5 |
| On the phone, the row **Category ▾ · Sort ▾** above a list or a grid | The categories as chips over the tabs, with the key to the full list; Sort, From and Hide in ⋯. Reason: another category is one tap instead of two and under the thumb, the order is changed rarely, and the page gains a row | §4.6, §4.7 |
| On the film's and the series' page: the people, the version tags and the provider's own name, on the page | One sheet, **About this film**, one press or tap from the plot, the same on every device. Reason: one main thing per screen; nothing is lost | §4.8, §4.9 |
| When playback fails: a panel over the picture with the first focus on **Try again**, and on the TV the offers as buttons in it | The words where the picture was, all the player's keys in one line, **Choose the source** first. On the TV the offers are the first rows of its sheet: as many presses as before, and Up and Down are free to change channel. On touch they stay keys, one tap | §4.11.7, §4.14 |
| The time left before an account ends, always in the header | Shown where accounts are. TV: in the top line a warning mark under 6 h, and the time while the remote is on it (J3). Phone and Fold: a mark on the accounts button from 7 days on (J16) | §2.3, §4.4 |
| The TV header always names the view (All accounts or the account) | An icon alone for All accounts; the name of a chosen account stays beside it; the words always come while the remote is on it. The laptop keeps the words | §2.3, §3.2, §4.4 |
| The series page's header button on the TV (J8), and its season list beside the episodes | The focus lands on the episode to watch; seasons under the row, because the episodes are pictures now and need the width | §4.9 |
| The live banner and the info panel as two things; the key hint of the first 10 zaps | One table that shows its keys by their place | §4.11.3 |
| −10, play, +10, Favourite and Previous film in the TV player's row (J7) | The seek bar and the arrows; keys in pointer mode only; Favourite and Previous film in More. Next film stays in the row | §4.11.1 |
| The end of a film: a card in the middle of the empty picture (round 14) | The wall says it has ended and names the next film; the three keys, the same ones, lie on the table. Still no countdown. Reason: the stream is let go, so there is no picture left for a card to lie on | §4.11.2 |
| "S02E05" for an episode | "S2 E5", in French "S2 É5". Reason: shorter on a card and on a key, and the way one says it | §7.6 |
| The player's sheet "Other sources", behind a row of its menu | **Sources**, one name everywhere: in a side sheet its rows stand under that heading at once, a press less; on the phone one row opens them | §4.11.7 |
| The channel list under the picture on an upright phone | A sheet over the table, behind **List**; the rocker and the last channel stay in sight (J15) | §4.11.4 |
| On the unfolded Fold: the picture on the whole screen, with controls that come over it and fade | The picture across the top; the words and the list under it, which dim after 8 s and stay. The picture alone: Full screen (J17) | §4.11.4 |
| "Popover" menus on the TV | Side sheets | §2.16 |
| The toolbar of Movies, Series and Live TV on the TV | The accounts' side sheet, second group (J3) | §4.4, §4.7 |
| "Latin digits until the Arabic interface decides" | 0 to 9 always | §7.7, §7.8 |

**Kept, although the pictures don't show it:** every key of §6.2, the Back order of §5.2, focus by index (§5.3), what each state must say (§4.14, §4.15), the language chips (§4.18), the byte guard's message, the gestures of §5.8, the safe areas, the account rules of §4.4 to §4.7 and the source rules of §4.11.7, the reduced motion rule, the pointer mode of the LG, and the budgets of §5.9.
