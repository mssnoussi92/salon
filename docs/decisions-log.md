# Owner decisions log

Newest first. Each entry outranks anything in docs 01–08 that disagrees with it (see `README.md`, precedence rule). The consolidation pass applies these to the PRD, UX and plan.

---

## OD-37 · The library shared at home first, and what the server may keep (2027-01-02)
Owner decisions, given in chat on 2027-01-02, with the page of [ADR-0025](adr/0025-salon-anywhere.md) in hand, after they had tried the app on the phone and on the TV. Recorded by the orchestrator.

**Decisions:**
1. **Yes: the first part of "Salon anywhere" first, at home, with nothing open to the internet.** The price, said to them: one library for everyone, each person sees what the others watch, and it can't be taken apart again. In this part only the Android app shares (phone, tablet, TV); browsers, the LG's, the iPhone's and a computer's, keep lists of their own, as told to the owner.
2. **Yes: the home server may open the accounts by itself when it starts.** The risk, said to them: whoever takes the machine has the accounts. **The condition:** both keys on the laptop, the one that installs Salon's versions and the one that opens the whole server, get a passphrase.
3. **Yes: a copy of the server's library and accounts on the laptop once a week, and a printed sheet kept elsewhere.** A second person must know where the sheet is.

**Not decided, and not to be built.** The owner is asked again once they have used the first part:
- the door (a port of the router) and the name to buy;
- watching away from home, through home, an account that answers only at home;
- the three choices of each account (OD-33 point 3);
- the router's case and the upload speed, two facts to look up then.

Until then ADR-0001, ADR-0018 and PRD §7 L4 and L5 hold as they are: the server is reachable on the LAN and the tailnet only. No login is stored on the server before the passphrases, the copy and the sheet of points 2 and 3 are there. The actors' pages (OD-36) are delivered first.

**Put into:** ADR-0025 (part 1 accepted, part 2 proposed; AM-88), 07 §6, `docs/briefs/SYNC-01.md`.

---

## OD-36 · The actors' pages (2027-01-02)
Owner decisions, given in chat on 2027-01-02, with the pictures of `UI-23` in hand. Recorded by the orchestrator.

**Decisions:**
1. **Yes: the home server may ask TMDB who plays in a title when its page opens,** each film's or series' page that stays open for half a second. TMDB can then learn which pages are opened in this house, and when; never by whom, on which device, from which provider, or whether the title is played.
2. **On the TV, Down from a film's page shows the actors first,** then "In the same category".
3. **An actor's films: the newest first.**

**Put into:** [05 §4.9.1](05-ux-design.md), US-75, ADR-0024 §9.2 (AM-84), ADR-0001 item 5, `docs/briefs/UI-23.md`.

---

## OD-35 · The screens of films by language, country and year (2027-01-02)
Owner decisions, given in chat on 2027-01-01 and 2027-01-02, with the five pictures of `UI-22` in hand. Recorded by the orchestrator.

**Decisions:**
1. **Yes to the screens of [05 §4.7.1](05-ux-design.md),** as the pictures show them: the years on the rail, the languages by Left, the Arab countries under Arabic in that list, one sheet for the genre, the rating and "available in", a Top 500 and "Best rated" in each language.
2. **The filters are forgotten when Salon is closed.**
3. **The place in the Top 500 stands beside the film's facts,** not on its poster.
4. **Several pieces of work may go on at once** since 2027-01-01, by different agents. The order in which the owner gets them stays OD-33's, one thing to test at a time.

**Put into:** 05 §4.7.1, ADR-0024 §2 (AM-79), `docs/briefs/UI-22.md`.

---

## OD-34 · Arabic films without the subtitled ones, a year at the end of a title, and the categories wanted with the film database (2026-12-26)
Owner decisions, given in chat on 2026-12-26, after a look at "Arabic, New arrivals" on the TV. Recorded by the orchestrator.

**Decisions:**
1. **Films and series with subtitles are in "Subtitled" alone.** A provider's list "Arabic, subtitled" stood under Arabic too, and brought foreign films there. When "Subtitled" is switched off, such a list stays under its language, as before: nothing is lost.
2. **A year alone at the end of a title is read as its year** (`Title - 2026`, `Title | 2026`) when the provider's own field gives none. This amends OD-19 item 3. A year with nothing before it but a space (`Title 2026`) still needs the provider's own to say the same.
3. **Both now,** before the Android app: small corrections of what is there. The rest waits for the film database (OD-33 point 1).
4. **The categories wanted with the film database.** Point 1.2 of OD-33 is written from this list:
   - by the year of release, one category a year from 2020 on, then one a decade (2010 to 2019, 2000 to 2009, and so on);
   - each of them for Arabic, English, French, Asian, Turkish, Indian and Spanish films, and the same for series; in Arabic also Egyptian, Tunisian, Khaliji, and Syrian and Lebanese;
   - a Top 500 by IMDb's ratings, only with titles that the household's accounts have;
   - on the TV the language first, then the year or the decade; the genre, the rating and "available in French" or "in Arabic" are filters there.

**How** (the orchestrator's part, which it can change):
- **A list whose name says "foreign", "Asian", "Indian" or "Turkish" films leaves Arabic too,** for "Other languages", when it is an Arabic list or one that says no language: it is there for the same reason as point 1. One dubbed into Arabic stays under Arabic, and one that also says French or English is under that language. A list that says nothing of it (`AR | NEW MOVIES`) stays as it is until the film database (ADR-0024 §1, §4, §6; AM-76).
- **The last field only,** from 1900 to 2035, and not the end of a run (`Title 2018 - 2021`). A title that ends in a dash and a year of its own loses it, which is accepted: the raw name is still in "About this film" (US-29 AC3).
- **What is stored is read again by itself:** the lists on a device from the names it has, the home server's indexes at the next preparation (OD-30 item 2).
- **For point 4:** IMDb's own list is a Top 250; one of 500 is made from its published ratings, whose terms are read first. If they don't allow it, the film database's own ratings make the list.

---

## OD-33 · The order of the next features, and "Salon anywhere" in mind from now on (2026-12-26)
Owner decisions, given in chat on 2026-12-26, after OD-32. Recorded by the orchestrator.

**Decisions:**
1. **The order** (it replaces OD-32 point 2), one feature at a time as OD-32 point 1 says:
   1. **The Android app,** until an installed version plays channels and films: the Fold 4, then the CHiQ.
   2. **Films and series sorted with the film database** (OD-32 point 4), from the title's name: a title is looked for by its name also when the provider's number is wrong. Today such a title gets nothing (ADR-0024 §9), which changes with this feature. The provider's category stays for what the database doesn't know.
   3. **The actors' pages:** photos and roles on a film's or a series' page; OK on an actor opens the films and series that the household's accounts have.
   4. **"Salon anywhere":** point 2. The accounts, favourites and places shared by the household's devices (OD-32 point 3) are part of it.
   5. **The option "Ramadan evenings"** (OD-21, 07 §6.1.1), right after it. The date of 8 February 2027 no longer decides its place: it may miss Ramadan 2027.
2. **"Salon anywhere", without Tailscale:** the home server gets a public `https` address behind a login. A new device is approved once. The accounts, favourites and places are kept on the server, encrypted. (amended 2027-01-02, OD-37: in two parts. The library and the accounts first, at home; the public address is asked again after that, and isn't to be built before.)
3. **The way a stream takes:** at home, straight from the provider. Away from home, through the home server. Each account has a choice: **automatic** (that rule), **direct everywhere** for an account that works from any connection, or **always through home**. (amended 2027-01-02, OD-37: not decided in its detail, and not to be built; asked again with the public address.)
4. **With the server off, the Android app goes on alone,** straight to the provider with its own copy of the accounts. A browser can't: its page comes from the server.
5. **The way out through home (OD-32 point 5) isn't used.** It was set up on the server and never approved in Tailscale's console, so no device can take it. It is removed in the next server window the owner opens.
6. **"Salon anywhere" is kept in mind in everything built before it,** so that no work is done twice or thrown away.

**How, for point 6** (the orchestrator's part, which it can change). Nothing of "Salon anywhere" is built before its turn. Each brief and each review checks these rules:
- **The way to the provider is one part that can be replaced.** Calls go through the `HttpTransport` port, whose kinds already include `companion-proxy`; a stream's address comes from `resolvePlayback` alone. No screen, service or player assumes that it is the provider's own address, or builds one itself. The way is chosen per account.
- **The home server's address is a setting,** `http` or `https`, never fixed in the code. Calls to the server go through one place, where a login can be added.
- **What is saved can be shared later:** favourites, places, choices and accounts must be recognisable from one device to another without the device's own identifiers, and carry the time of their last change. Today an account's identifier is made on each device, and only its server and user name say that two are the same: nothing new relies on that identifier outside the device, and the ADR closes the gap.
- **What the film database says is kept on the home server only** (its number, the original language, the cast). A device keeps no store of it. A page that shows some of it, as the actors' pages will, first changes ADR-0024 §9.
- **The Android app keeps its own pages and its own copy of the accounts,** and works without the server.
- **No work that only Tailscale would use.**

**Before any code of it, an ADR** (the orchestrator's part too: [ADR-0025](adr/0025-salon-anywhere.md)), then the owner's yes. (amended 2027-01-02, OD-37: they said yes to its part 1, at home with nothing open; its part 2, the public address, is only proposed.) It settles at least: the login and the approval of a device; where the encryption key lives, and the backup outside the server (O-26); what is reachable from the internet and how it is limited; one stream per account, on every way; the home's upload; the domain name and the router's port, which are the owner's to open. It changes PRD §7 L5 ("never publicly"), 06 §4.5 and ADR-0001, and ADR-0018 is its starting point. It also says where the relay of an account that answers only from home stands with PRD §7 L4. **Until then those texts hold as they are:** the server is reachable only on the LAN and the tailnet, and it stores no account (OD-02 D-10, OD-32 point 3) before part 1's row 6.

---

## OD-32 · One feature at a time, accounts kept on the home server, and a way out through home (2026-12-26)
Owner decisions, given in chat on 2026-12-26. Recorded by the orchestrator.

**Decisions:**
1. **One feature at a time.** It is written, reviewed, delivered and tried by the owner before the next one starts. No work streams in parallel any more; the owner's test reports come first.
2. *(replaced by OD-33 point 1)* **The order:** the Android app, until an installed version plays channels and films (the Fold 4, then the CHiQ); then accounts, favourites and places shared by the household's devices (point 3); then the films and series sorted with the film database; then the actors' pages.
3. **The home server may keep the household's accounts, encrypted.** This changes OD-02 D-10 ("credentials pass through server memory only, never stored") and answers Q5. Conditions: each new device is approved once, a backup exists outside the server (O-26), and each device keeps its own copy, so Salon works with the server off. Until an ADR says how, nothing is stored.
4. **Films and series are sorted by the film's original language,** from the film database, and by the provider's category when the database doesn't know the title. A person who wants another sound changes the source.
5. *(not used: OD-33 point 5)* **A device away from home may go out through the home's connection,** because some accounts answer only from there: the server becomes a Tailscale exit node (06 §4.10). Salon doesn't change.

---

## OD-31 · The home server may ask the film database at any hour (2026-12-25)
Owner decision, given in chat on 2026-12-25, after the key was typed. The design had TMDB asked from 01:00 to 07:00 only, so as not to disturb anybody, and the orchestrator had said so. The owner answered that they can do without Salon meanwhile, and that the work may be done outside the night ("je peux ne pas utilisé le salon donc c'est pas u, souci pour moi si tu fait le travail hors nuit"). Recorded by the orchestrator.

**Decision:** the home server's work for the film database isn't kept for the night. It may run by day as well.

**How** (the orchestrator's part, which it can change):
- **The first pass starts as soon as it can,** at any hour: the key is there, About has the logo and the notice (TMDB's terms), and an index is there. It goes on until every title that lacks something was asked about once. A new account, or an index built again with new titles, is a first pass too, for those titles alone.
- **What comes back every few months stays at night:** facts asked again after 150 days, from 01:00 to 07:00 in the server's time zone. The look at the ages that deletes at 180 days is done every night at least.
- **It gives way by day as at night:** one request at a time, 4 a second at most, nothing while an index is built. A search and a page keep the limits they have (US-37, ADR-0011) while it runs.
- **The facts go into the index files at the end of each stretch,** and a stretch ends after an hour at most, so what was found in the first hour is used after it. An entry that was empty, so not shown, comes back with the catalogue's next preparation.
- It changes `US-73` AC5, `CMP-06` and ADR-0024 §9. The five accounts measured then need nine hours at one request a title, or eighteen at two, instead of two to four nights.
- The other nights' work of the server doesn't change: the backup and the updates keep their hours (06 §6).

---

## OD-30 · A country is a filter inside one Arabic list, and opening Movies or Series may prepare the catalogue (2026-12-25)
Owner decision, given in chat in the night of 2026-12-25. With the design of Salon's own categories ([ADR-0024](adr/0024-salon-categories.md)), the orchestrator put two questions, each with a recommendation. The owner approved the recommendations ("Je valide tes recommandations"). Recorded by the orchestrator.

**Decision:**
1. **The Arabic general channels are one list, with a filter by country,** and not one category for each country.
2. **When a person opens Movies or Series, Salon may prepare the catalogue on the home server,** by the same rules as Search (OD-23 item 2, OD-27): never beside something that plays on that device, stopped when a film or a channel starts there, and **once a day at most for each provider.** This answers the open point of OD-29.

**How** (the orchestrator's part, which it can change):
- The countries are rows under the open entry, as the genres are under a year; the one chosen last is kept (ADR-0024 §2, US-72 AC10). The owner was asked about the general channels; the same rows stand under any Arabic entry whose lists name two countries or more.
- "A provider" is a provider's server, and the limit holds for the whole of it: accounts of one server that have the same lists share one preparation (ADR-0024 §5.1, §6), and when their lists differ, a visit prepares one of them a day: one without a prepared catalogue first, then the oldest, and the account in use when they are equal. Opening Search keeps its own rule (OD-23). The list has to stay 2 s on screen, one catalogue is prepared at a time, up to about two minutes each.
- Built in `US-72`'s sixth pull request; before it, only Search and a smart category ask for a preparation, as today. As with OD-23 and OD-27, whether a preparation disturbs a film that plays **on another screen** with the same account stays UNVERIFIED (G0-14).
- With these two answers ADR-0024 is accepted.

---

## OD-29 · Salon makes its own categories, and a film database fills what the provider leaves empty (2026-12-24)
Owner decision, given in chat in the evening of 2026-12-24, after trying the grouped accounts on their devices. Recorded by the orchestrator.

**What the owner found:** with all accounts together, the sections show one account's categories after the other's. That isn't the grouping they had in mind (OD-14, OD-15).

**Decision:**
1. **One global list of categories for all accounts, by meaning** and not strictly by the providers' names. Arabic comes first, then French, then English; a household can change this order.
2. **Salon's own categories,** made from the providers' category names, the names of films and channels, and the home server's index. The orchestrator asked whether they replace the providers' categories by default, which stay one step away. **The owner answered yes.** This replaces the grouping by equal category keys of OD-14 item 4.2 as the way the sections open, and the place of US-64's presets (its AC3); `US-72` says how.
3. **Films: the database TMDB is wanted now** (O-34), with **a category for each of the last three years and a genre filter in it.** This is an exception to ADR-0001 item 5 and PRD §5.6 (no third-party service at run time): the home server alone asks TMDB, never a device, and only with the owner's key. Its logo in About needs an exception in `SEC-08`.
4. **The rules are written from real lists.** The owner lets the orchestrator, the main session and it alone, read the names of categories, channels and films on the owner's own TV. These names stay on the owner's computer, apart from the project, and are deleted afterwards. The working agents get counts and shapes, never a name, and the repository gets rules and invented examples (rules 1, 2 and 13 of AGENTS.md stay as they are).
5. **Today's version as an app on the TV, for a test.** The TV's browser moves a cursor with the arrows, so the remote's keys never reach Salon there. A throwaway test app shows the staging version full screen. It is built from a branch that is never merged, and it is not the Android app of [ADR-0021](adr/0021-android-app.md). What it showed the same evening is mended for every Android app of ours: Back comes to the page as a key (#149).

**How** (the orchestrator's part, which it can change):
- The design is `US-72` with ADR-0024: a language and a theme for each category. The order of the languages becomes a setting of its own, Arabic, French, English to start with (today only the audio and subtitle tracks have an order, and it stays).
- Reading languages in category names is mended first (`CORE-18c`): the filter leaves nearly everything on screen when a provider writes the language in a way that the rules don't know.
- TMDB is `CMP-06`, brought forward. Its terms, read on 2026-12-24: free for non-commercial use, nothing kept for more than 6 months, its logo and its notice in About. The owner creates the account and the key. The key stays on the home server, and only titles, years and ids leave the house. Without a key Salon works as before, with the provider's own genres.
- **Open, put to the owner with the design:** Salon's categories stand where the sections open, so may opening Movies or Series start the preparation of a catalogue? OD-23 and OD-27 allow it for Search and for a smart category that stays on screen. *(Answered: yes, OD-30.)*
- ADR-0024 widens what ADR-0019 reads in a name, "languages and markers only", to themes.
- **A fact to know, not a decision:** the owner's devices use accounts of their own on staging, because there is no production yet. Rule 9 of AGENTS.md keeps those for production; it stays the rule for every agent and every automated test.
- A category that a household hid, adult categories and the content languages keep their meaning inside Salon's categories.

---

## OD-28 · The TV's lists are rebuilt on the web and measured on the TV, before anything is made a second time (2026-12-24)
Owner decision, given in chat on 2026-12-24. The orchestrator told the owner the results of the three parts of the measure on the TV ([`AND-00`](qa/and-00-results.md)) and recommended the order below. The owner said go. Recorded by the orchestrator.

**Decision:** the TV's lists and walls are first rebuilt on the web side, with the real look, as a prototype that is measured on the owner's TV (`UI-21`). Making the TV's screens a second time in Android's own way (Compose) stays ready as the second plan, for the case where the prototype fails ([ADR-0023](adr/0023-tv-screens-in-compose.md)). If the prototype passes, every device keeps one interface, as OD-22 item 4 has it.

**Still the owner's to decide, only if the prototype fails:** the second plan and its price, **every new screen of the TV made twice.** The owner accepted that price on 2026-12-22, before any figure was known (ADR-0021 §12). It is put to the owner again, with the figures: that second asking is the orchestrator's proposal, not a condition the owner set.

**How** (the orchestrator's part, which it can change):
- the technique, in ADR-0023 §2 and `UI-21`'s brief;
- the limits, in ADR-0021 §1.5, two of them set by us: 350 MB for this TV, and the frames judged by the decoder's count;
- the order of the items: what starts now and what waits for `UI-21` is in [07 §6.1](07-delivery-plan.md).
- **The result (2026-12-25): the web stays, one interface for every device.** On the owner's TV the lists of channels and the wall of films pass wherever Salon shows them, and two hours over a video pass every row. Three rows are over their limits: a wall of films over a video, which no screen of Salon has; a single press among the categories over a video, whose cause is known (`UI-21b` changes it; not measured again on the TV yet); and the frames dropped in five minutes, which the two hours don't show again. The orchestrator reads this as passed and told the owner so, with the figures ([ADR-0021](adr/0021-android-app.md) §1.5). Plan B isn't started.

---

## OD-27 · Opening a smart category may prepare the catalogue too, as opening Search does (2026-12-24)
Owner decision, given in chat on 2026-12-24. The orchestrator asked, in French, whether opening a smart category may also start the preparation of an account's whole film list on the home server, which only opening Search starts today, never during a playback, and recommended yes, by the same rules. The owner answered yes. Recorded by the orchestrator.

**Decision:** when a person opens a smart category (`US-64`) and an account that takes part has no index, or one of more than 24 h, Salon asks the companion to prepare it, **by the same rules as Search** (OD-23 item 2): never beside something that plays on that device, and stopped when a film or a channel starts there. This widens OD-23 item 2 from one occasion to two. *(OD-30 adds a third: opening Movies or Series, once a day a provider at most.)*

**How** (the orchestrator's part):
- The rest is Search's own too: the account in use first, one account at a time, not again after a refusal. One piece of code serves both (`AccountIndexes`).
- **What counts is a smart category's own list on screen,** in Movies or Series: chosen there, or there again because the section opens where it was left. Passing over it on the rail doesn't count: the list has to stay a moment, and `US-64`'s fifth pull request says how long. A smart category's row on Home never asks for a build, and neither does a section that opens on another category, or starting the app.
- `US-64`'s third pull request builds both behaviours behind one argument, because it was written before the answer. The app's wiring, in the fifth, gives it the yes.
- Whether preparing a catalogue disturbs a film that plays **on another screen** with the same account stays UNVERIFIED (G0-14). The owner tries it once, as OD-23 item 2 says.

---

## OD-26 · A version named 4K is no longer kept back: Salon tries to open it (2026-12-23)
Owner decision, given in chat on 2026-12-23, the evening of OD-25: what the household's providers name 4K isn't really 4K, "so we try to open it" (in French). Recorded by the orchestrator.

**Decision:** a card no longer keeps a 4K version back. This replaces the last sentence of OD-25 item 2.

**How** (the orchestrator's reading, told to the owner the same evening, who can change it; no answer yet):
- Between versions of one account in the same language, the one named 4K is **tried first**. The rest of OD-25 item 2 comes before it: the version begun, the household's first language, the account in use.
- **If it doesn't start, the next version follows,** by itself or by asking, as the setting **When a stream fails** says, and the title then keeps to the one that played.

**Not told to the owner** (a detail of `CORE-20`'s design): the other quality words of a name, HEVC and HDR for example, don't count in this order.

---

## OD-25 · What the household sees of one card per film and per series: five choices (2026-12-23)
Owner decision, given in chat on 2026-12-23. OD-24 promised that the choices of `CORE-20`'s design (#105) which change what the household sees are told to the owner before the screens are built. The orchestrator put the five of them in plain words, each with a recommendation, and the owner agreed to all five. Recorded by the orchestrator.

**Decision:**
1. **One card for all the languages of a title,** with its languages marked on the poster. The other versions are in **Sources**, on the title's page.
2. **What a card opens:** the version that was begun, else the one in the household's first language, else the one of the account in use. ~~A 4K version doesn't open by itself when the same account also has the film in HD.~~ *(Replaced the same evening by OD-26.)*
3. **Favourites and "where I was" belong to the title, not to the account.** When an account ends and another one has the film, it stays in the favourites and goes on at the same minute there. What was watched before this arrives, on an account that has already ended, doesn't come back; the owner was told so.
4. **The list completes itself while one looks at it.** The films of the account in use show at once; those of the other accounts join within a few seconds, and nothing moves under the finger or the remote.
5. **The next episode on another account is offered, not started.** When the account that the series plays from has no next episode and another one has it, the end screen offers it, names that other account and waits for OK, because two accounts may not number the episodes alike.

**Nothing changes with one account alone** (US-69 AC8).

**How** (the orchestrator's part): `CORE-20`'s design, once approved, says how each one is kept, and `US-71` draws them. **Item 4 in a sorted list:** a film that arrives late and belongs above what is on screen shows once the list is back at its top (told to the owner after the answer; it can be changed). **From: …** comes back, as it is today, for an account whose category is too large for the device or doesn't load; this was told to the owner too. The design's figures (how fast the other accounts join, how many films a device holds) come from a slowed laptop, and are UNVERIFIED on the owner's devices.

---

## OD-24 · One card per film and per series, across the accounts, right after the search (2026-12-23)
Owner decision, given in chat on 2026-12-23. The owner asked whether films and series are grouped on staging, was told what is there (one list of categories across the accounts, one account's films at a time with **From: …**) and what isn't, and said yes to the orchestrator's proposal to bring the rest forward. Recorded by the orchestrator.

**Decision:**
1. **Under All accounts, a film is one card in Movies, and a series one card in Series,** whichever accounts have it, with its versions behind the card. It is built **right after the search** (`US-37`), not in the films and series phase. This changes OD-20 item 4 for this item only; the rest of that phase stays where it is.
2. **The first version joins the copies whose title and year agree.** The owner was told that films which the providers name very differently stay apart. The link map with outside identifiers, and **Not this film?**, stay in the films and series phase (07 §6.2 row 3).

**How** (the orchestrator's part): a design first (`CORE-20`), then the screens (`US-71`). The design comes before `UI-15` and `UI-16` redraw Movies, Series and their pages, so that nothing is drawn twice. It settles where the lists are joined (on the device or by the companion, within the byte guard, never a full list on a device), what a version is, what a card opens, and what happens to progress and favourites of a film that two accounts have. Its choices that change what the household sees are told to the owner before the screens are built. **The screens wait for the search and for these two items,** which wait for the new frame of the TV (`UI-13b`).

---

## OD-23 · The search covers every account from its first day; the catalogue is prepared only when a person opens Search (2026-12-23)
**The orchestrator's decisions,** under the owner's general go-ahead of the night before ("do what is necessary and go with your recommendation", in French, in chat). Both were told to the owner in chat the same day, with the words that they can be changed; no answer yet.

1. **The search of v0.2 looks in one account or in every account together, from its first day** (`CORE-16`, `US-37`). This changes OD-20 item 4 for the search only: it had moved the search across accounts to the films and series phase. One card per film with all its versions stays there. *(OD-24, the same day, brings it forward too.)*
   - **Why now:** the household's own wish is every account together by default, with the choice of one (OD-14, OD-15). The reason to wait was memory, and the file built in `CMP-03a` takes 20 to 35 MB per account once in memory, not 109 to 140 (ADR-0011, AM-31).
   - **What changes with it,** each in the pull request of its item: ADR-0011 §6, 03 and the PRD's memory lines in `CMP-03b`; PRD `ACC-14` and US-69 AC7, and ADR-0020, in `CORE-16`'s design.
2. **A build starts only when a person opens Search** *(since OD-27, or a smart category; since OD-30, or Movies or Series)*, never by itself, never while something plays on that device; it stops when a film or a channel starts there. This narrows ADR-0011 decision 5 for the first version (its text changes in `CORE-16`'s design), and settles 07 §14 item 14.
   - **Why:** whether preparing a catalogue disturbs a film that plays elsewhere on the same account was never measured (G0-14), and no tool may measure it (OD-08). The owner tries it once; then builds in quiet moments are decided again.

---

## OD-22 · The new look: "Le salon", drawn for the TV first, simple, and ready to be an Android app (2026-12-22)
Owner decision, given in chat on 2026-12-22, after seeing three directions drawn as pictures of the main screens (OD-20 item 2), and completed the same evening. Recorded by the orchestrator.
- **Decided by the owner:** items 1 to 5 and the principle of a bundled font (item 6); then, in the evening, the colouring (item 2), the Android app (item 4) and the changes to today's app (item 7).
- **Told to the owner, who answered without objecting:** the font's family (item 6) and the device order (item 8).
- **The orchestrator's part:** the points marked "Orchestrator's reading", and everything under "How".

**Decision:**
1. **The look is direction C, "Le salon":** a dark wall lit by one lamp, one large picture in an arch, and a table at the foot of the screen that holds what one does. Two things are added from the other directions: **the evening's programmes as a grid**, on the unfolded Fold and on the TV, and **the hour a thing ends** ("ends at 22:06").
2. **Better colours and more attractive icons** than in the first pictures. Three colourings of the same layout were drawn, with a new set of icons. **The owner chose Velours:** a plum wall, a warm lamp, a table of a cooler violet. Its values and contrasts are in [05 §2.2](05-ux-design.md), and [one picture per screen](design/README.md) shows it.
3. **The TV with its remote is the target,** and the look is **modern and simple.** Its paths are thought through for four arrows, OK and Back. The phone has more possibilities, simple ones.
   - Orchestrator's reading: the phone's extras sit one level down (a long press as a shortcut, a visible "…" sheet always), and each screen is drawn for the TV first, then the Fold, then the phone.
4. **It is designed from now on to ship as an Android app,** for the phone and the tablet and for Android TV. **The owner said yes to how:** one app for both, made of these same web screens with Android's own player under them, **and to measuring it on the CHiQ first.** ADR-0021 holds the technical decision; its pull request comes right after this one.
   - Orchestrator's reading, not the owner's words: the iPhone, the laptop and the LG stay on the web version, with the same screens.
5. **Digits are always 0 to 9,** everywhere in the app.
6. **A bundled font: Rubik** (SIL Open Font Licence; Latin and Arabic of one design, figures of equal width). With the three directions the owner was told that choosing one meant accepting its font unless they said no, and chose without objecting. In the evening the owner was told that Rubik, about 47 KB for Latin and Arabic together, is kept unless they prefer another one, and answered without objecting. This is the written exception that US-57 AC1 and OD-20 item 2 ask for:

   | `woff2`, measured on 2026-12-22 | Size | Limit (PRD §5.1) |
   |---|---|---|
   | Latin, in the first download | 27.6 KB | 28 KB |
   | Arabic, only when Arabic is on screen | 19.0 KB | 20 KB |

7. **Yes to the 18 changes of today's app, J1 to J18** ([05 §5.4](05-ux-design.md) has them all), on the TV and on the phone. **How they were asked:** seven were explained in plain words in the chat, because they change what one does every day, or what Salon does by itself: J1, J5, J7, J9, J15, J16 and J17. The other eleven were shown in the pictures or named in one line, and not explained one by one. If one of them turns out not to be what the owner wants, the owner changes it, and 05 §5.4 says where the older design is.
8. **The device order.** The owner was told that the CHiQ (Android TV) moves ahead of the companion's next items and of the iPhone unless they object, and answered without objecting. The Fold 4 stays the first test device, because it is in the owner's hands. So: **the Fold 4, the CHiQ, the companion's next items, the iPhone, and the LG last.** This changes OD-14 item 1 and the order in OD-20 item 3.

**What it costs against the budgets** (PRD §5.1; checked by the build). Only the font needs an exception: it was 0 KB. The rest is measured on a prototype of the shell, the wall, the table, the window, the font and the evening grid, laid over today's app with nothing removed:

| Budget | Today | With the prototype | Limit |
|---|---|---|---|
| First download, scripts | 147.0 KB | 148.1 KB | 150 KB |
| First download, styles | 8.5 KB | 10.9 KB | 15 KB |
| All styles | 38.2 KB | 40.9 KB | 45 KB |
| The app's own images (the icons' sprite) | 2.2 KB | 6.3 KB (the new sprite, measured on its own) | 50 KB |
| First load, everything | 158.7 KB | 166.3 KB, and 27.6 KB of Latin font: 193.9 KB (added up) | 400 KB |

**How, proposed by the orchestrator:**
- docs/05 holds the rules (§2 to §5, §11 for what was dropped on purpose), docs/07 §6.1 the order: the shared parts and the TV's shell first, then Home, Live TV and the player, which give a usable TV version, then the rest.
- **The option "prayer times and adhkar"** (OD-21; off by default): its screens, notices and lines are in Arabic only, the original language of the texts, whatever the language of the menus, and changing the app's language doesn't touch them. It works on the TV and on the phone. The labels and hours use the app's font; the Arabic texts get a second one, a naskh made for full vowel marks (Scheherazade New or Noto Naskh Arabic, about 30 KB, OFL), loaded on those screens only, outside the first download. The app's font lacks six of the signs and never carries a verse ([05 §7.8](05-ux-design.md)).
- **Small changes to the PRD that follow from the pictures,** marked there with this entry: the accounts control is a round button beside the title of the four main screens on the phone and the Fold, and on the TV an icon, with the name beside it when one account is chosen, its words whenever the remote is on it, and a warning mark from 6 h before an account ends (US-69 AC1, US-09 AC1); the banner before an account ends is one line (US-09 AC4); on the TV a film's title and an episode's stand above the grid and not under each picture, while on the phone and the laptop title and year stay under the poster (US-26 AC2, US-33 AC2); the live banner shows the hour a programme ends, its start being one press further (US-23 AC2); a film's whole plot, its people, its tags and the provider's own name are in a sheet, "About this film", the same on every device (US-27, US-29 AC3); "Resume" and "From the start" (US-40 AC2); when nothing plays, the wall says why and the player keeps its keys, as OD-14 item 3 asks (US-65); a missing poster shows an ornament with its title instead of initials, and the font (§5.1).
- **The TV's paths** were drawn for seventeen screens and their presses counted ([05 §5.9](05-ux-design.md)).

**Still open:**
- **J11** (a TV without any account keeps the accounts it receives, without asking) also needs the tech lead's yes, because it changes [ADR-0012](adr/0012-phone-to-tv-account-handoff.md) §8, "the TV checks, then asks, then saves". It is asked at `UI-19`;
- the open points of ADR-0021, listed there;
- the points marked as the orchestrator's reading: the owner can correct them at any time.

---

## OD-21 · Three options for the plan: Ramadan evenings with prayer times, adhkar, films kept on the phone (2026-12-22)
Owner decision, given in chat on 2026-12-22, after OD-20. Recorded by the orchestrator, with the results of two feasibility studies of the same evening.

**Decision:**
1. **Ramadan evenings, prayer times and the adhkar of the morning and evening are in the plan, as options.** They are off until a household turns them on. O-35 and the fourth question of the ideas list are closed.
2. **Films and episodes can be kept on the phone, on the phone only.** This answers Q18 for downloads (`MOV-13`) and replaces PRD L9, [ADR-0001](adr/0001-content-free-household-only-player.md) item 7 and the parking in OD-20 item 1 for them. Recording (`LIVE-22`) stays parked.

**How, proposed by the orchestrator:**
- **When:** *(for the Ramadan evenings, replaced by OD-33 point 1)* the Ramadan evenings come right after the new look, to be ready before Ramadan 2027 (expected on 8 February). Films on the phone are in the films and series phase (07 §6.2).
- **Prayer times come from a mosque's own yearly calendar, imported as a file.** Mawaqit states that its API isn't authorised outside its official applications, so Salon neither calls it nor reads its pages. Its help page says a user of its app can download a mosque's yearly calendar, then print, share or save it. UNVERIFIED: the format of that file, and whether loading it into another app is accepted. The ADR settles both first. A calculation serves only to check the file, or when there is none, and then says "calculated": it can be a few minutes early at maghrib.
- **The start of the month and Eid** are shown as expected and confirmed by the household.
- **Private:** the mosque and the city are settings on the home server. They are never in the repository, a build, a log, a fixture or a report.
- **Exact texts:** a program copies the adhkar and the Quran verses from named sources whose terms allow it, with their references. Nobody and no agent types, completes, corrects or translates them. The texts stay on the server, not in the repository or a build.
- **Films on the phone: the way isn't decided; an ADR chooses it first.** Recommended: a small Android app that downloads and plays without the network, because a page over plain HTTP can't open without the network (ADR-0013). It leaves the iPhone out: there is no iOS app (PRD §1.3). The other way: the browser saves the file in the phone's Downloads and another app plays it, without Salon's list or resume point (UNVERIFIED on each phone). In both, a download counts as a stream: one per account, and watching goes first. It is for the household's own use, of what its account gives access to, and is never shared. Nothing is kept on the server.

---

## OD-20 · Everything gets a place in the plan, in phases; a better look above all (2026-12-22)
Owner decision, given in chat on 2026-12-22, while testing round 14 on the Fold 4. Recorded by the orchestrator.
- **The owner said:** build everything on the lists and more, and plan it (item 1); films and series right after the existing plan (items 3 and 4); above all, improve the interface (item 2, first two sentences). The owner left the rest to the orchestrator.
- **The orchestrator's part:** how the new look is made and when (item 2's three points), and the order in item 5. The look's place was proposed to the owner in chat and isn't answered yet.

**Why:** the owner wants every feature on the lists, and more. Above all, the owner finds the interface very basic.

**Decision:**
1. **Every listed feature gets a place in the plan,** and so do new ideas. docs/07 §6 has the phases; what waits for a trigger is in §6.8. This replaces OD-10's "the priority is decided later". Recording (`LIVE-22`) and downloads (`MOV-13`) stay parked until the owner answers Q18. An item that needs its own owner decision still needs it.
2. **The look matters most.** Salon gets a new visual design.
   - Several directions are drawn as pictures of the main screens. The owner picks one, or a mix, **before any code**.
   - It comes right after round 15 and before the search screens, so that the screens built after it aren't drawn twice. This is the orchestrator's order. It goes ahead of the rest of OD-14 item 1 unless the owner says otherwise.
   - It may replace the tokens, type, shapes and layouts of docs/05. A bigger size budget (PRD §5.1, checked by 04 B6), a bundled font included, needs the owner's written exception, with the figures (US-57 AC1). It doesn't change the non-negotiables (AGENTS.md), nor the readable text and clear focus a TV needs (PRD §5.7).
3. **Then the existing plan is finished** in OD-14's order: the companion's search and the rest of v0.2, the iPhone, the CHiQ, the LG. When each device goes to production is still decided at the end of its phase (OD-14 item 1).
4. **Films and series come right after it,** as one phase: one card per film with all its versions, **To watch**, new arrivals, IMDb and TMDB ratings, actor pages, trailers, similar titles, collections, skip intro, season tracking, history and "You may like". This brings "You may like" forward from the last version (OD-09 item 4), and moves one card per title and search across the accounts from the companion's step (OD-14 item 4, OD-15 item 1) to this phase. *(For the search, OD-23 brings it back to the companion's step; for one card per title, OD-24 brings it right after the search.)*
5. **The rest follows in the order of docs/07 §6,** set by the orchestrator: everyday comfort, live TV, the home's screens together, the people at home, then the relay. The owner can change it at any time.

---

## OD-19 · Round 15's screens start while the owner tests round 14; two small choices (2026-12-22)
Owner decision, given in chat on 2026-12-22, when round 14 was put on staging for the Fold 4 test. The owner accepted the orchestrator's recommendations in items 2 and 3. Recorded by the orchestrator.

**Decision:**
1. **The work goes on during the test.** Round 15's screens (`US-69b`, `US-69c`, the visible part of `US-29b`) start now. This replaces the last sentence of OD-18 item 3. What the owner reports on round 14 comes first as it arrives, and may change some of the new screens.
2. **On the phone, Last channel gets an icon of its own** in the player. The button had only an arrow to the left there, which can be taken for Back.
3. *(amended by OD-34 point 2)* **A year without brackets in a title** ("Title 2021 4K") goes only when the provider's own year for that film or series is the same one; it is then shown once, as the year. In any other case the title keeps it.

---

## OD-18 · More agents at once, a build container on the M920q, and round 15's technical part before the test of round 14 (2026-12-22)
Owner decision, given in chat on 2026-12-22, during round 14. Recorded by the orchestrator.

**Why:** the owner wants faster development without losing quality. The agents spent about two thirds of that morning waiting for commands, mostly tests, on a 4-core laptop.

**Decision:**
1. **As many agents in parallel as the work and the machines allow,** instead of two or four. The rules on quality stay: one item per branch, a review by another agent, CI green before a merge.
2. **A build container on the M920q: CT 112 `salon-build`** (06 §1.8). It runs the agents' tests and builds. It is separate from Salon's container, with a lower CPU priority and a memory limit, holds no secret and no account, and can't reach Salon's container or anything else at home. The owner approved its creation as root on pve1 (OD-02 D-6). This changes OD-02 D-3's "CT 112 isn't needed" for tests and builds only: the launcher APK stays in GitHub Actions.
3. **Round 15's technical part starts before the owner has tested round 14:** `CORE-11c`, `CORE-19f` and the rules of `US-29b`, without any screen. The owner's test of round 14 may change some of it. The screens (`US-69b`, `US-69c`, the visible part of `US-29b`) still wait for that test.

---

## OD-17 · Next and previous film in the category, from the player (2026-12-20)
Owner decision, given in chat on 2026-12-20, during round 13. The owner then accepted the orchestrator's defaults in item 2, and asked for the swipe as on live TV. Recorded by the orchestrator.

**Why:** today, to watch the next film the person must leave the player, go back to the category and open the next one. The owner wants to move to the next video of the category from the player.

**Decision:**
1. **Films get a previous and a next, as channels do.** In the player, on a film, "Previous film" and "Next film" open the neighbouring film of the category, without going back.
   - The order is the one the person came from: the category grid with its sort and filters.
   - A film opened from elsewhere (Home, Continue watching, search, a favourite) uses its own category, in the provider's order.

   This is a new PRD story, US-70.
2. **The controls and behaviour,** proposed by the orchestrator and accepted by the owner:
   - **Controls:** buttons in the player's bottom bar on touch and with a pointer; on a TV remote, the channel up and down keys as on live TV, and the bar where a remote has no such keys.
   - **The swipe, as on live TV** (asked by the owner): on a film, a horizontal swipe on the video opens the next or previous film, as it changes the channel on live TV (OD-14 item 2), in the same directions. The film left behind keeps its position, so swiping back resumes it where it was.
   - **Where a film starts:** each film opens where the person left it, as from its detail page.
   - **At the end of a film:** a "Next film" card offers the next one, and it doesn't start by itself. US-35's autoplay is for episodes.
   - **Under "All accounts"** (OD-15): the category of the account the film comes from.
3. **Within the non-negotiables:**
   - The change goes through the `PlaybackController` lease, as zapping does: the current stream is released before the next one starts (non-negotiable 4).
   - It uses the category already loaded, never a full catalogue (non-negotiable 5).
4. **When:** round 14, with US-35 (autoplay of the next episode), so the player has one design for "next" on films and episodes. If it needs a contract change (for example the neighbours in `PlayContext`), a TL contract PR comes first.

---

## OD-16 · Phone-to-TV login, several accounts at once, comes forward to round 14 (2026-12-20)
Owner decision, given in chat on 2026-12-20 after trying the app in the CHiQ's browser, during round 13. Recorded by the orchestrator.

**Why:** typing a server address, a user name and a password with a TV remote is hard. The owner wants to send the accounts already saved on the phone to the TV, **several at once**, not only one at a time. This is the phone-to-TV handoff that ADR-0012 designs (`SRV-19`, `ONB-05`, US-05), widened to several accounts.

**Decision:**
1. **The handoff comes forward into round 14.** It runs alongside the rest of the Fold 4 phase (grouped Live TV and the OD-15 account chooser). OD-14 item 1 changes for the handoff only: the companion's first user-facing item starts before the Fold 4 phase ends. The rest of the companion (whole-catalogue search, paged categories, export and import) keeps its place after the Fold 4.
2. **Several accounts in one handoff.**
   - On the phone, the person ticks the saved accounts to send, with "All" as a shortcut, and the TV's one code carries them all.
   - The TV checks each account with the provider and shows one row per account with its result. The person keeps them all or unticks some.
   - A received account that matches one already saved on the TV (the same server and user name) updates it instead of adding a copy. Nothing saved on the TV is removed without asking.
   - This widens ADR-0012, whose envelope carries one account and whose TV screen offers **Replace** as the default for that one account. The tech lead amends ADR-0012 in round 14, before the handoff is built: the envelope with a list of accounts, the most accounts per handoff and the body limit, the TV's check and choice screen, and what becomes of **Replace**.
3. **Round 14 brings the ADR-0012 amendment and the five handoff items** (docs/07 §V2.0–V2.1):
   - `CMP-01`: the companion skeleton, with `deploy.sh` uploading the companion part.
   - `CMP-02`: the handoff module.
   - `CORE-17`: the `HandoffService`.
   - `US-05a`: receive from the phone (S04, on the TV), one or several accounts.
   - `US-05b`: send to a TV (S05, on the phone and desktop), one or several saved accounts.

   `QA-15` (the memory benchmark that gates the index builder) and `GZ-02` (the staging QA sink) stay with search.
4. **The server extension (`INF-7`, O-31) is prepared now.** That covers steps E1 and E2, and step 7 re-run with `SALON_COMPANION=1` (06 §8.5). The window itself is approved separately: the orchestrator proposes a time, and nothing runs as root in CT 110 before the owner agrees to it (OD-02 D-6). Staging gets the companion first. Production follows the usual rule (`GZ-09`, a `buildId` staging has shown).
5. **Until the handoff ships:** in TV mode too, the account form's server field fills all three fields from a full provider link pasted into it (05 §4.2). A phone remote app with a keyboard can paste that link. This is UNVERIFIED on the CHiQ.

---

## OD-15 · All accounts together by default, with a choice of one account (2026-12-20)
Owner decision, given in chat on 2026-12-20 in answer to ADR-0020's open questions, after round 12. Recorded by the orchestrator.

**Decision:**
1. **"All accounts" is the default view.** With two or more saved accounts, Salon shows them grouped, without the person asking:
   - Live TV is grouped across the accounts (ADR-0020 §4). The setting stays on by default; this answers ADR-0020 open question 4.
   - Home's Favourites and Continue watching come from every account. They are library data, so they need no companion and come with round 13. This is the orchestrator's reading of "grouped by default" for ADR-0020 open question 3; the owner may correct it.
   - Movies and Series with one card per title across the accounts still come with the companion (OD-14 item 4.3). Until then, the ADR-0020 amendment decides what Movies and Series show under "All accounts", within non-negotiable 5 (one category at a time per account, never a full catalogue).
2. **The person can choose one account instead.** An account chooser offers "All accounts" first, then each saved account. With one account chosen, Live TV, Home, Movies and Series show only that account, as the app does today. The choice is kept on the device, and "All accounts" comes back with one tap.
3. **Every saved account takes part** in "All accounts" and in other sources, except the expired or disabled ones (ADR-0020 §1.5). Choosing one account is how to see one alone, so no per-account "take part" switch is added now. This answers ADR-0020 open question 1.
4. **Not answered yet:** the default for "When a stream fails" (ADR-0020 open question 2). ADR-0020's default, "Ask me", holds until the owner says otherwise. The person can change it in Settings.

The tech lead amends ADR-0020 for items 1 and 2 (the chooser, where it sits, what it changes on each screen, and Movies and Series before the companion) in round 13, before the screens are built.

---

## OD-14 · The Fold 4 first; touch gestures and controls that stay when playback fails; several accounts together, brought forward (2026-12-19)
Owner decision, given in chat on 2026-12-19 after testing round 10 on the Fold 4 (Android phone, Chrome, French interface). Recorded by the orchestrator.

**Decision:**
1. **Device order.** The work finishes one device at a time, in this order:
   1. the Fold 4 (a browser on an Android phone that unfolds to a tablet);
   2. the companion (v0.2: phone-to-TV login, whole-catalogue search, paged categories, export and import);
   3. the iPhone;
   4. the CHiQ (the launcher);
   5. the LG last, then perhaps the Android APK (`DIST-01`).

   This replaces "both TVs first, then the iPhone" (docs/07 §0.2, §4.4–§4.7; AGENTS.md). The companion's server extension (`INF-7`) still needs its own owner-approved window. When each device goes to production is decided at the end of its phase; `GZ-09` still comes before the first production deploy.
2. **Touch gestures in the player** come forward from Later (`NAV-08`; docs/05 §5.8):
   - double-tap the right third of the video: +10 s; the left third: −10 s (films and episodes);
   - swipe up or down on the right half of the video: the volume, with an on-screen bar, where the browser lets a page set it (Android; not iOS Safari, whose volume is read-only);
   - on live TV, swipe left or right: next or previous channel, through the zapping path. This replaces docs/05's swipe up/down for channels, which the volume now takes.
   Brightness is not offered (no web API). Swipe-down-to-close stays Later.
3. **When playback fails, the controls stay.** The failure's words show as a panel above the player's bottom bar instead of replacing the player. The bar stays usable: on live TV the channel list, the previous and next channel and Retry; on a film Retry, Back and the controls. The owner never has to press Back to change channel. This applies in every UI mode.
4. **Several accounts together come forward from Later** (OD-11 item 2), in three steps, design first (an ADR by the tech lead):
   1. **Other sources:** when a channel or a film fails, Salon looks for the same title in the household's other saved accounts. A setting chooses **automatic** (it switches by itself and says which account it now uses) or **manual** (it lists the sources and the person chooses). The player's menu also offers a manual source change at any time.
   2. **Grouped Live TV:** categories with the same name across accounts become one, with one row per channel and its sources.
   3. **One dashboard for every account** (films, series, favourites, Continue watching, search): with the companion, because a device cannot hold every account's catalogue.

   The rules hold:
   - OD-10's "try first";
   - one stream per screen, with the lease released before another account's stream opens; each account counts its own connections;
   - never a full catalogue on a device: one category at a time per account;
   - matching by normalised name, and the source in use is always shown.

---

## OD-13 · Bigger category limits after the owner's first device report; phones and tablets get their own profile (2026-12-19)
Owner decision, given in chat on 2026-12-19, after testing round 10 on staging. On the Samsung Fold 4 (Chrome, French interface) the Films tab showed "Cette catégorie est trop volumineuse pour cet appareil" (`CATEGORY_TOO_LARGE`). Recorded by the orchestrator.

**Facts.**
- The byte guard's limits are OD-08's starting values (ADR-0004 §7): TV profiles 4 MB, iPhone 12 MB, desktop 32 MB. When they were set, no category on the five accounts measured was over 4 MB (`docs/09` m-11). The QA account's film category on staging now is.
- There is no device family for an Android phone or tablet: a browser on one maps to `android-tv-browser` (`core/capabilities/user-agents.ts`), so the Fold 4 gets the TV's 4 MB.
- A category refused once is remembered for 6 h on that device (`CatalogueRepository`'s oversize marker), so a raised limit only helps after the marker expires.

**Decision:**
1. **Android phones and tablets get their own device family and capability profile**, with the desktop's limit (32 MB) and the Android browser's playback rules. This changes `DeviceFamily` (a contract PR by the tech lead) and the capability table (`dataVersion` bump; this entry is the evidence). UNVERIFIED on the Fold 4 until the owner tries it.
2. **TV profiles go to 12 MB**, so the owner can try the large category on the LG and the CHiQ. If a TV freezes or reloads the page, the limit comes down again. Production is not live yet (GZ-09), so only staging is affected.
3. **A raised limit applies at once:** an oversize marker recorded under a smaller limit than the device's current one no longer blocks the category.
4. **Later (to design after the owner's TV test):** for a category too big even then, show its first part instead of a dead end, or let the v0.2 companion serve it in pages.

---

## OD-12 · The repository becomes public, as a fresh repository; the private one stays as an archive (2026-12-18)
Owner decision, given in chat on 2026-12-18. The GitHub account is back on the free plan after a one-month Enterprise trial ended. The free plan gives private repositories about 2,000 Actions minutes a month; the team used about 2,100 in ten days, so GitHub now refuses every CI job ("recent account payments have failed or your spending limit needs to be increased"). GitHub's standard runners cost no minutes on public repositories. After an audit, the owner chose to make the code public through a fresh repository (option B), not by making the existing one public.

**Decision:**
1. **A new public repository `salon`** starts from one commit of the cleaned `main`. The current repository is renamed `salon-archive` and stays private, with its full history, pull requests and reviews. The new repository takes the old name, so remotes and scripts keep working. Pull-request numbers start again at #1; older numbers in the docs refer to the archive. This replaces OD-02 D-3 ("private GitHub repository").
2. **When:** after the accounts side run (US-07, US-08, US-10) and the cleanup item `CHORE-PUBLIC-1` have merged.
3. **Until the switch, merges go on local checks.** While GitHub refuses the jobs, the orchestrator merges an approved PR only when its reviewer ran `pnpm verify`, `pnpm build && pnpm build:check` and the title check on the PR head, all green, and wrote so on the PR ("Local gates: green").
4. **From the switch on, everything pushed is public:** code, docs, pull requests, reviews, issues, CI logs and artifacts. The non-negotiables already forbid secrets and identities. In addition:
   - no household details in the repository: no real LAN addresses, no user names or home-folder paths, no router or device models beyond what the design needs; use the placeholders (`<lan-address>`, `<router-address>`, `<tailnet>`);
   - infra transcripts stay on the laptop, git-ignored, and are no longer committed; the reviewed copies made so far stay in the archive;
   - a repository-wide privacy check (`CHORE-PUBLIC-1`) runs in the pre-push hook and in CI.
5. **Safety in a public repository:**
   - the orchestrator's merge helper counts only pull requests opened from a branch of the repository by the owner's account, and only reviews posted by that account;
   - GitHub asks for approval before it runs workflows on pull requests from outside contributors (setting: all outside collaborators);
   - CI still holds no secret.
6. **The audit (2026-12-18)** covered the code, the whole history and the 119 pull requests with their reviews. It found no credential, token, key, provider host, tailnet name or e-mail address. It found the real LAN addresses, the owner's Linux user name in four transcripts and the server's layout; the fresh repository leaves them out.
7. **Open (owner):** a licence. Without one, anyone can read the code but not reuse it.

---

## OD-11 · Switch between saved accounts now; one dashboard for every account later (2026-12-12)
Owner decision, given in chat on 2026-12-12 (in French): add switching between accounts while keeping every login saved, and in the future explore mixing and grouping the content and categories of all connected accounts on the same dashboard. Recorded by the orchestrator.

**Decision:**
1. **Switching between saved accounts is v0.1 and comes forward.** It is already designed:
   - `CORE-11a`'s `SessionService.activate` stops playback, closes one account's data session and opens the other's;
   - the screens are US-06 (Accounts manager, S07), US-07 (quick switch, S06), US-08 (replace in place) and US-10 (masking, remove all).
   They start as soon as US-04 (the check card, round 9) has merged, instead of waiting for the next round. Every login stays saved on the device (`SecretStore`), never in a route, a log or the library.
2. **One dashboard for every account (Later; explore first).** One Home, one set of rails and one search over every saved account:
   - categories of the same kind grouped across providers;
   - one card per title whichever account has it (the link map of the ideas list);
   - favourites and Continue watching from every account;
   - playback picks an account that has the item and, when one refuses, tries the next (OD-10: try first).
   The ideas list ("Several accounts together") holds the details and the open problems: each account's credentials at index time, the companion's memory budget (ADR-0011 allows one resident index), expiries, and the content-language choices per provider.
3. **Seams to keep now** (OD-09 item 6):
   - library records and preferences stay keyed by the account's `sourceKey`;
   - nothing assumes only one account exists;
   - the link map and the item facts work across accounts.

---

## OD-10 · Flexible about connections: try more than one, explain when it fails (2026-12-12)
Owner decision, given in chat on 2026-12-12: the team focuses too much on "only one connection is possible"; some providers offer more than one, so Salon must be flexible. In the same message the owner accepted every idea in [`ideas-beyond-the-provider.md`](ideas-beyond-the-provider.md) into the backlog; the priority is decided later. Recorded by the orchestrator; AGENTS.md non-negotiable 4 and the ideas list changed in the same pull request.

**Facts.**
- The account check already reads `user_info.max_connections` into `AccountStatus.maxConnections` (`core/sources/xtream/account.ts`) and keeps it with the saved account.
- Four of the five accounts measured allow 1; one allows 2 (`docs/09` §2).
- The reported active count (`active_cons`) is wrong on the QA accounts (OD-08). So the app can't know how many connections are in use; only a refusal (`ACCOUNT_BUSY`) tells.

**Decision:**
1. **One stream per screen stays the default, and it already allows several screens at once.** Each device holds its own lease, and the provider counts the streams. With a 2-connection account, two TVs can watch at the same time today; nothing in the app blocks it. "Two TVs at once is impossible" holds only for 1-connection accounts.
2. **A feature may use a second stream** (on the same screen, or on the home server) when the account's `maxConnections` covers what it needs. On a 1-connection account it is hidden or off. On a refusal it falls back to one stream. Backlog examples (ideas list, "When the account allows more than one connection"):
   - faster zapping: the next channel starts before the old one is released;
   - multiview: 2 to 4 live channels at once;
   - live previews in the channel list, and picture-in-picture;
   - channel health checks while someone watches;
   - a "this account allows 2 screens" hint.
3. **The other screens come first.** A feature that uses an extra stream takes a connection only when it can know one is spare: the companion's "playing" heartbeats, v0.2. It gives the connection back the moment another screen needs it. Each stream still goes through the lease and its release rules.
4. `ACCOUNT_BUSY` handling stays for every account, whatever `maxConnections` says.
5. **Design rule.** This amends AGENTS.md non-negotiable 4 and the reading of ADR-0005: "one stream at a time" means one per screen by default. A second stream needs an account that allows it and a design that says how the stream is released. No preview, prefetch or second `<video>` on a 1-connection account. The TL amends ADR-0005 when the first multi-stream feature is designed.


**Amended the same day (owner, in chat):** some providers report one connection in the account but accept two in parallel. So the reported number must not stop the app from trying: **try first, and explain when it fails.** This replaces item 2's gate and item 5's "an account that allows it":
- `maxConnections` is a **hint**, shown on the check card and in messages, never a gate. A feature that wants another stream (another screen, multiview, overlap zapping, a preview) **tries to open it**.
- When the provider refuses it (a 403 or 503, `ACCOUNT_BUSY`), hangs, or cuts the other stream, the feature falls back to one stream at once. It releases what it opened and tells the viewer in plain words, for example "Your provider allows only one screen at a time on this account". How a real panel answers a second stream is UNVERIFIED (G0-5 and GA-7 were not run); the mock's `secondStream` modes cover refuse-403, refuse-503, hang and allow, and cutting the older stream needs a new mode.
- The app **learns per account**: the most streams that played together, and whether a second one was refused. It stops offering a multi-stream feature by default after refusals, while the viewer can still ask for it. Nothing is stored about which streams were played.
- Item 3 stays: on the same account, the household's other screens come first. A feature that opens an extra stream on its own (a preview, a health check) does so only where it can see the other screens (v0.2 heartbeats). A viewer's own choice (multiview, another TV) just tries.

---

## OD-09 · Beyond the provider's data: subtitles from other sources, smart categories, recommendations later (2026-12-12)
Owner decision, given in chat on 2026-12-12 after asking why the player never offers subtitles: Salon should do better than any other IPTV app, so it must not be limited to what the provider sends. It should load subtitles from other sources where possible, and offer features such as categories built from a filter (for example films rated 8 or more, found by an automatic search over the whole film catalogue). "You may like" recommendations from the watch history can come later, in the last version, but the team must always keep this kind of feature in mind. Recorded by the orchestrator; the PRD and plan rows changed in the same pull request.

**Evidence behind the subtitle part (orchestrator, 2026-12-12).** Test files with a French and an Arabic audio track and a French subtitle track, in MP4 (`mov_text`), MKV (SRT) and WebM (WebVTT), served over HTTP: desktop Chrome 158 and Playwright's Chromium 159 play all three but report no text track (`textTracks.length` 0) and have no `audioTracks` API. So on Chrome (the laptop, the Fold 4) a film's own subtitle and audio tracks can never be chosen, and US-44 AC3 hides both menus. Android Chrome uses the same media pipeline: UNVERIFIED on the Fold 4 itself.

**Decision:**
1. **Ambition.** PRD §1.3's non-goal "No feature race with TiviMate or OTT Navigator" is replaced: Salon aims to be better than the other IPTV apps, using sources beyond the provider where that helps the household. "It works on every screen" stays the rule, and the v0.1 scope stays as planned, plus item 2's first part.
2. **Subtitles from other sources.**
   - **v0.1, `PLY-07a`: a subtitle file from the device.** Where the device has a file picker (desktop, phone), the player's Subtitles menu is always offered on films and episodes, with **Load a subtitle file…** (`.srt`, `.vtt`) next to any track the engine reports. US-44 AC3 (menus hidden when there is nothing to choose) now applies only where there is no file picker (the TVs).
   - **v0.2, `PLY-07b`: online subtitles through the companion.** Search by title and year (and the TMDB id where the provider gives one), pick one, adjust the timing. The service account and its key are the owner's and stay on the home server, never in the repository or the web bundle. Only titles and ids leave the house, never credentials or stream URLs. Which service: open (O-33).
3. **Smart categories (v0.2, `US-64`).** Saved filters over the companion's whole-catalogue index (`CMP-03a`): rating at least N, year, the language chips, genre where the provider gives it. They show as categories at the top of the Movies and Series rails and as Home rows, and are rebuilt with the index. HOME-04 (top rated) and HOME-05 (genre rows) come with them. Non-negotiable 5 is unchanged: the whole list lives only on the server, and a device receives result pages (`CMP-05`). Ratings come from the provider's lists first (`rating`, `rating_5based`). Enrichment from an outside metadata service where the provider's are empty (`CMP-06`) depends on O-34.
4. **"You may like" (Later, `REC-01`).** Recommendations from the household's own watch history, computed on the home server, with no outside service.
5. **Audio languages inside films.** Chrome can't switch them (the evidence above). The routes are the external player (`PLY-13`: `US-45a` copy link, `US-45b` Android, `US-45c` VLC on the iPhone) and the relay (Later, `SRV-02` to `SRV-06`), which can offer every audio and subtitle track on every device. The relay's trigger now includes "the owner wants every audio language of a film on Chrome".
6. **Always think of these features.** Designs keep the seams these features need, so they come without a redesign: item facts such as rating, year, genre and TMDB id are kept where the contracts allow; the subtitle path accepts tracks from outside the stream; Home rows can come from saved filters. An agent who sees such an idea writes it in the PR body for the backlog (v0.2 or Later), never into the current pull request (AGENTS.md, "When unsure").

**Still open:** O-33 (which online subtitle service, and the owner's account with it) and O-34 (an outside metadata service for ratings and genres, and its key), both before v0.2's V2.4.

---

## OD-08 · Build the app now; no QA agent; the owner tests the real app (2026-12-08)
Owner decisions, given in chat on 2026-12-08: "start building the app and skip the testing in devices", then "remove the QA agent; I will be the tester after the implementation, not in the probe: the actual app (at least the web app)". Recorded by the orchestrator. It amends:
- 07 §3 (Step A), §3.3, §4.1 and §4.2 (the M0 and M1 dependencies on `GZ-05`, `GZ-08` and the QA lane), §7 (lanes), §9.4 and §9.8, and `docs/lanes.md`;
- PRD US-51, the error table's "Account busy" row: `active_cons` is no longer part of the busy detection (changed in the same pull request);
- 03 §6.1, the `ACCOUNT_BUSY` row, which `CORE-01` already changed to match (PR #13);
- PRD §9.1, the G0-14 row: its first fail branch is taken in advance (the table below);
- `GZ-09`'s condition in 07 §3.1, §4.6 and §14 item 11, in 06 §3.4, §3.9, §6.4, §7 and §8.2 step 7, in `infra/local.env.example` and in the probe README (below).

**Owner facts given the same day:**
- The `active_cons` value in `user_info` is wrong on the QA test accounts: it does not show real use.
- The probe may stream-test every QA account, the deliberate second stream (`--second-stream`) included. (Superseded the same day: probe runs stopped, below.)

**Decision, testing:**
- **No QA agent.** Lane L9 has no agent from now on. **The owner is the tester:** after an item or milestone is implemented and live on staging, the owner tries the real app, at least the web app in a browser, and the TVs when the owner chooses. Defects are reported by the owner and fixed by the implementing lane.
- **No agent or tool uses the QA accounts any more.** The provider probe (`GZ-03`) stops: the run of 2026-12-08 stays as recorded in `docs/09-gate0-results.md`, and G0-5, GA-7, G0-9 and G0-14 are not run. The `--second-stream` runs started that day were stopped (accounts 2 and 4 skipped themselves on `active_cons`, account 3 was stopped mid-run). The recording part of `QA-01` and the drift checks of `QA-08` are dropped. The tool stays in the repository, unused.
- **Automated tests stay** (orchestrator's reading, unless the owner says otherwise): the agent that implements an item writes its unit and integration tests, as the Definition of Done already requires, and a different agent reviews. Fixtures are hand-written placeholders (04 §6.3's quirk and content-language fixtures; `QA-01b`). The engineering paths and items of the QA lane move to the lanes that need them:
  - L2 (BE-1): `packages/test-fixtures` with the mock provider (`QA-02`), `QA-01b` and `tools/make-test-media`;
  - L5 (FE-1): the `e2e/` harness (`QA-03`);
  - L1 (OPS): the nightly Chromium 79 self-test (`QA-05`) and `tools/smoke-*`;
  - the orchestrator: `docs/qa/` and `docs/09-gate0-results.md`;
  - not run or built any more: `tools/{record-fixtures,anonymise-fixtures,gate0-probe,provider-probe}`.

**Decision, device gate:**
- **`GZ-05` (G0a device sessions) is dropped.** `GZ-08` (the go/no-go meeting) is replaced by this entry. `docs/09-gate0-results.md` keeps its provider, tooling and infrastructure results; its device rows read "Not run (OD-08)".
- **Every G0a setting takes a starting value.** Most rows are the safe defaults already written in 03 §3.7 and `CORE-01`. The `EPG-01`, badge and G0-13 rows take `docs/09-gate0-results.md`'s proposals (marked "proposed, for GZ-08" there). Two values are the orchestrator's reading, marked as such: "for information only" in the G0-13 row, read from the owner's fact about `active_cons`, and the G0-14 row, which takes PRD §9.1's fail branch because G0-14 did not run.

| Setting | Value now | Evidence so far |
|---|---|---|
| Engine floor and build targets (D-7) | Chromium 79 and iOS Safari 16, ES2019 output | GT-1: the Chromium 79 snapshot runs headless on the laptop and in CI (`docs/09` §1.3). No TV user agent seen |
| `dataRuntime` (GA-1) | `worker` on every profile | None from a device |
| `limits.maxCategoryBytes` (GA-9) | TV 4 MB, iPhone 12 MB, desktop 32 MB | `GZ-03`: the largest category seen is 3.1 MB, none over 4 MB |
| `backDelivery` (GA-3) | `['popstate', 'keydown']`: the history trap, plus the keys a profile maps to `back` (`kc:461` on the LG, Escape on desktop); one press is one `back` | GT-4 shows that Chromium 79 and Playwright deliver `keyCode 461` through CDP, so the key path can be tested. What the LG browser sends is UNVERIFIED |
| Live playback route (G0-4, GT-3) | As 03 §3.7: native `<video>` on the LG and the iPhone; hls.js on desktop and wherever a profile has no native HLS (the CHiQ WebView, UNVERIFIED); copy-link stays the second route | `GZ-03`: CORS open on every hop on panels B and D only; unknown on panels A, C and E (`docs/09` G0-4). GT-3 did not run |
| `EPG-01` (G0-6) | In; base64 titles decoded; an empty answer shows nothing (`docs/09` proposal) | Works, with base64 titles, on 2 of 5 panels |
| Badges (G0-8) | The container as the baseline; a codec rule only where `get_vod_info` fills the codecs. A `png` or `mjpeg` video stream is cover art, not the video codec, and is skipped (`docs/09` proposal) | Filled on 2 of 4 panels with films; two samples report `png` as the first video stream (`docs/09` §2.6) |
| "Active connections" (G0-13) | Shown in `DIAG-01` for information only (orchestrator's reading); the app never decides anything from it, so it is no part of `ACCOUNT_BUSY` (PRD US-51, 03 §6.1) | Present on 5 of 5 panels, but wrong on the QA accounts (owner) |
| Account checks while a stream plays (G0-14, GA-11) | No `'timer'` account checks while a stream plays; `'play-refused'` and `'user'` checks still run (`SessionService.refreshStatus`, `CORE-11a`; no contract change). Orchestrator's reading: PRD §9.1's fail branch | Not run |
| `startsMuted`, cache budget | False; 50 MB | None from a device |

- **`CORE-01` freezes now** with these values. Its "decided at GZ-08" markers become "OD-08 default; revisit after the owner's device test".
- **The first device check is the owner's own test** of the walking skeleton (`WSK-01`) on staging, which replaces `QA-11`: the web app first, the TVs when the owner chooses. Whatever G0a would have found (Back on the LG, worker with IndexedDB, MKV and AC-3, storage after a power-off) is found then or in daily use, and fixed as profile data in `PLT-03` where it can be.
- **The probe at `/probe/` is no longer used.** `GZ-09` removes it before the first production deploy. It no longer waits for the go/no-go or the iPhone's 8-day storage check, which will not happen. Production still waits for `GZ-09`.
- **`INF-4a` stays**: the launcher has to be signed for `US-18d`. It is no longer a go criterion.

**Risk accepted by the owner:** if the LG browser fails one of its go criteria 1 to 4 (playback through the 302, Back, a 5,000-item category, storage after a power-off), we learn it at the owner's first TV test instead of before M1. The packaged LG shell (D-9, about 3 + 2 agent-days, UNVERIFIED) may then come forward, and work built on the browser route may need changes. The same holds for the CHiQ WebView (engine version, keys, the VLC intent). Defects that only show on a device are found by the owner, not by an agent.

---

## OD-07 · The tailnet origin is the short name `http://salon/` (2026-12-08)
Recorded by the orchestrator after the owner reported that the tailnet address failed on a connected device. It amends OD-06 C-11 and 06 §1.4, §4.2, §5.5 and §5.6, and GI-2's fallback is taken in advance.

**Fact (checked 2026-12-08 on the laptop, Chrome 158, default settings):** Chrome now tries HTTPS first on plain-HTTP addresses that look public, such as `salon.<tailnet>.ts.net`. When that fails (our port 443 refuses at once), it shows a warning page instead of falling back to HTTP. It does **not** do this for single-label names (`http://salon/`) or IP literals. `curl` and the earlier HSTS check couldn't show this: `ts.net` is still not HSTS-preloaded. Chrome on Android very likely behaves the same; iPhone Safari is **UNVERIFIED**.

**Decision:**
- The **tailnet origin people use** is the MagicDNS short name: `http://salon/` (production) and `http://salon:8080/` (staging). It resolves through the tailnet's search domain on every device that runs Tailscale with "Use Tailscale DNS" on.
- The full name `salon.<tailnet>.ts.net` and the node's tailnet IPv4 stay in the `Host` allowlist as **aliases** (tools, and the fallback for a device whose MagicDNS fails). They are not advertised: each is a separate origin with separate storage.
- Still **four canonical origins**: production and staging, each on the LAN IP literal and on `http://salon`.
- `render.sh` derives the short name from `SALON_TS_FQDN`; `SALON_TS_IP` in `infra/local.env` (optional) adds the IP alias. Step 7 re-run and laptop checks 45/45 on 2026-12-08.
- GI-2 now checks `http://salon/` in iPhone Safari (V9 / G0-3). If Safari can't resolve the short name, the tailnet IP literal becomes the iPhone's origin, as 06 §5.5 already planned.

---

## OD-06 · Consolidation amendments (2026-12-07)
Recorded by the orchestrator (Delivery lead) at the end of the consolidation pass (`FND-11`, CTO B-2), which is **done**. **This entry makes no new owner decision.** It records how the team applied OD-01 to OD-05 and closed every item of the CTO review ([`08-cto-review.md`](08-cto-review.md)), and where each change now lives, so nobody has to diff the documents. Unlike the entries below it, it outranks nothing: if a row here and the document it points to disagree, the document's owner fixes one of them. The two interpretations at the end stand until the owner says otherwise.

### Review items and how they were resolved

| Item | Resolution | Where |
|---|---|---|
| **B-1** Staging designed nowhere | A staging channel in the same CT: `:8080` on the LAN and tailnet names, its own `web/staging` link, **QA account only**; promote points production at a `buildId` staging has shown, nothing is rebuilt; test-mode builds never reach production. v0.1: static only, with the QA beacon `/qa/r`. v0.2: a separate `salon-companion@staging` instance with the QA sink. Every Definition of Done includes "deployed to the staging origin". | 06 §3.9, §5.2; ADR-0009, ADR-0010 (AM-10, AM-11); `infra/ct/salon/`; 07 DL-6, §8.2, §9.3 |
| **B-2** No precedence rule; contradictions | Precedence rule written; every ADR amended in place and accepted; C-1 to C-17 closed; `FND-11` done; this entry. | `adr/README.md` (top, AM-01 to AM-19); `docs/README.md`; `AGENTS.md`; 07 §3.1 |
| C-1 Companion memory | **One budget table:** idle ≤ 100 MB; build peak ≤ 300 MB; at most 1 resident index of ≤ 100 MB per instance; production `MemoryMax=640M` with heap 512 MB; staging `MemoryMax=384M` with heap 256 MB; CT 110 1536 MB and 2 cores. Every other document points to it. | ADR-0011 §6 (AM-12); ADR-0016 (AM-17); 04 §5.3; 06 §1.3, §3.5; 07 `CMP-03b`, `QA-15` |
| C-2 Compression | gzip only, never `.br` | PRD US-62 AC1; ADR-0010 (AM-11); ADR-0015 (AM-16); 03 §10.1; 06 §3.3, §3.4, §5.2; `AGENTS.md` rule 10 |
| C-3 CSP `worker-src` | `worker-src 'self'` (the hls.js worker is self-hosted); `media-src` keeps `blob:` for MSE | 03 §7.3; 06 §3.4; `AGENTS.md` rule 11 |
| C-4 Caddy binding | Caddy listens on every address; exposure is limited by the Proxmox firewall, nftables, the tailnet grant and the `Host` allowlist | ADR-0010 (AM-11); 03 §2.5; 06 §4.2, §4.7 |
| C-5 `buildId` format | `YYYYMMDD-HHMM-<sha>` in UTC | 04 §7.5; 06 §5.2; ADR-0009 (AM-10); `salon-activate` |
| C-6 Node on the server | NodeSource apt, one major, installed only in v0.2 (runbook step E1) | 04 §5.2; ADR-0016 (AM-17); 06 §3.5, §8.5 |
| C-7 History entries | PRD refinement A2 accepted (an app stack plus one trap entry); US-12 AC4 rewritten to keep its intent | PRD US-12; ADR-0006 (AM-07); 03 §3.6 |
| C-8 Focus inside a zone | Index-based in rows, lists and grids; geometry only inside small free-form zones, from rectangles measured once per layout | 05 §5.3; ADR-0006 (AM-07); 03 §3.4.6 |
| C-9 Number of databases | Three: `salon-library`, `salon-cache`, `salon-diag` | 03 §0.1, §5.3; ADR-0007 (AM-08) |
| C-10 Address format | Production has no port; `:8080` is staging only | PRD US-18 AC1; 06 §1.4, §4.2 |
| C-11 Origins | Four origins: production and staging, each on the LAN address and the tailnet name | 06 §1.4, §4.2; ADR-0009 (AM-10) |
| C-12 QA sink | Only in the separate staging companion instance (v0.2); in v0.1 the static `/qa/r` beacon on staging; production has neither | ADR-0010 (AM-11); 06 §3.9; 07 `QA-09`, `GZ-02` |
| C-13 LG formats | Marked UNVERIFIED until G0-1 | ADR-0005 (AM-06) |
| C-14 Relay hardware path | VAAPI, not Quick Sync | 03 §2.2; ADR-0010 (AM-11); 00 §4 |
| C-15 Back table | "Back jumps to the top of a grid" moved into US-12 AC5 (a Must); US-14 AC3 points to it | PRD US-12, US-14, `NAV-02`, `NAV-06`; 05 §5.2; 07 `US-12` |
| C-16 Hypervisor access | OD-02 D-6: the existing root SSH, only through `infra/bin/infra-push.sh` in owner-approved windows, transcripts reviewed and committed (since OD-12: reviewed and kept on the laptop, git-ignored); no new keys | 06 §8.1; `infra/`; 07 DL-10, O-4 |
| C-17 Results file name | `docs/09-gate0-results.md` | 07 `GZ-06`; `docs/README.md` |
| **M-1** Gate 0 tested last | Split: **G0a** in Step A with a hand-written probe (no toolchain) plus provider probes, then a go/no-go; **G0b** in v0.1 M1 with the real build on both TVs | PRD D11, §9.1; 03 §1.4; `tools/gate0-probe/`; 06 §3.9; 07 §3, §4.2 |
| **M-2** Memory budget | The C-1 table; builds in `worker_threads`; a CI benchmark (gate G20) on the generated 71k + 8.5k catalogue gates the index builder from its design PR on | ADR-0011 §6 (AM-12); 04 §6.8; 07 `QA-15` |
| **M-3** First release too large | The lean slices of OD-03: Step A, v0.1 (TVs in production first, then the iPhone), v0.2 (companion), Later | PRD §3; 07 §2, §4–§6 |
| **M-4** Over-engineering | TypeScript 6 only; four safety lint rules; lean per-PR gates with the rest nightly; E2E per PR only for P1 journeys and TV-only behaviour; timing budgets judged at milestone exits; no lefthook or commitlint (a plain pre-push hook); git-cliff at release only; handoff by 2-second polling; no circuit breakers; no sync code (`changesSince`/`applyRemote`); the in-process data path only as a test transport | ADR-0004 (AM-05), ADR-0007 (AM-08), ADR-0008/0017 (AM-09), ADR-0012 (AM-13), ADR-0015 (AM-16); 04 §6, §7; 07 DL-13, §8.2, §9.2 |
| **M-5** Young versions | Newest release at least 14 days old, pinned in `toolchain-lock.md`, re-resolved by `FND-02` and signed off by the TL; Preact 10 unless G0b proves 11 is needed | `toolchain-lock.md`; ADR-0014 (AM-15); ADR-0015 (AM-16); 04 §1.2 |
| **M-6** CHiQ route undecided | The `DIST-07` WebView launcher is the default (D-2), with five CHiQ go criteria; built unsigned in GitHub Actions, signed on the laptop with a user-space JDK; keystore with two offline copies | PRD `DIST-07`, §9.1; ADR-0009 (AM-10); 04 §4.2; 06 §5.3; 07 §3.3, `INF-4a`, `INF-4b`, `US-18d`, `US-18e` |
| **M-7** LG without criteria | Five LG go criteria; if any of 1–4 fails, the packaged LG shell comes forward (D-9, about 3 + 2 agent-days, UNVERIFIED) | PRD §9.1; ADR-0009 (AM-10); 07 §3.3, `WOS-04` |
| **M-8** No HTTPS exit path | ADR-0018 records the deferred HTTPS mode, its cost and its trigger (G0-17) | ADR-0018 (AM-18); ADR-0013 (AM-14); PRD G0-17; 06 §4.6 |
| **M-9** Agents and 1 MB of documents | `AGENTS.md` at the repository root; one brief per item (≤ 2 pages) in the Definition of Ready; L items with design judgment start with a design PR | `AGENTS.md`; `docs/briefs/README.md`; 07 DL-14, §8.1 |
| m-1 to m-9 | Resolved as C-2, C-3, C-10, C-9, C-8, C-15, C-13, C-14 and C-17 above | As those rows |
| m-10 Index per account | `indexId` keyed on the host plus a catalogue fingerprint if G0-9 passes, otherwise host plus user name | ADR-0011 (AM-12); 03 §0.2 A4; 07 `GZ-03`, `CMP-03a` |
| m-11 Largest category unknown | `GZ-03` records the largest category per kind; a per-profile byte guard (`limits.maxCategoryBytes`, `CATEGORY_TOO_LARGE`, "This category is too big to open on this TV"); a paged companion endpoint in v0.2 | PRD US-26 AC5; ADR-0004 §7 (AM-05); ADR-0011 (AM-12); 05 §4.14.2; 07 `CORE-04d`, `CMP-05` |
| m-12 Missing Gate 0 checks | G0-14 (API calls during playback), G0-15 (storage after power-off), G0-16 (sound without a key press), G0-17 (HTTPS warnings) added, with GA-11 to GA-13 | PRD §9.1; 03 §1.4; `tools/gate0-probe/` |
| m-13 Root SSH by an agent | As C-16 | 06 §8.1; 07 DL-10 |
| m-14 Too many E2E specs | As M-4 | 07 §9.2 |
| m-15 Working name | Superseded by OD-04: **Salon** | 00 header; every document |
| m-16 Nobody told of health failures | Accepted for v0.1: failures are logged; Diagnostics shows companion status from v0.2; notifications are Later | 06 §6.3; 07 §6 |
| OD-01 Content languages | One classifier with rules as data, one visibility function, the first-run language step and Settings → Content languages, language chips, track preferences (audio FR → AR → EN; subtitles AR → FR → EN), Arabic-aware search normalisation, G0-12 and G0-18 | ADR-0019 (AM-19); PRD US-63, US-29, US-44, §9.1; 03; 05 §4.17, §4.18; 07 `CORE-18a`, `CORE-18b`, `US-63a`, `US-63b`, `PLY-01f`, `US-44a` |
| OD-02 UI language | French menus in v0.1 (`I18N-02`), +30 % label budget | PRD; 05 §7.6; 07 `UI-09` |
| OD-04 Name | Salon everywhere; identifiers `salon`, `@salon/`, `salon/` lint prefix, `SALON_`, `SalonHost`, `SalonLauncher/1`. The local folder keeps its old path. | All documents; ADRs (AM-02); `infra/` |
| v1 plan I-1 to I-8 | I-1 = C-5, I-2 = C-6, I-3 = C-2, I-4 = C-1, I-5 = B-1, I-6 the repository has its baseline commit and private remote, I-7 = C-4, I-8 = M-6 | 07 §14 |

### Amendments per document or artefact

| Document or artefact | What changed (2026-12-07) |
|---|---|
| ADRs 0001–0017 | Accepted and amended in place: AM-01 to AM-17 in `adr/README.md`, each also in the ADR's own Amendments section |
| ADR-0018 (new) | HTTPS mode, accepted as deferred (AM-18) |
| ADR-0019 (new) | Content languages (AM-19). The next free ADR number is 0020. |
| 02 PRD | v2: Step A / v0.1 / v0.2 / Later; OD-01 stories (US-63 new, US-29, US-44 changed); French in v0.1; G0a/G0b split with the LG and CHiQ go criteria; G0-14 to G0-18; C-7, C-10, C-15, m-11 fixes; name Salon |
| 03 Architecture | v2: accepted; A1–A5 accepted (D-11); C-3, C-4, C-8, C-9, C-14 fixes; GA-11 to GA-13; content-language module; v0.1 without a companion (`/api/*` → 404) |
| 04 Tech stack | v2: C-2, C-3, C-5, C-6, C-9, M-2, M-4, M-5, M-8; launcher build and signing (§4.2) |
| `toolchain-lock.md` (new) | Pinned versions under the 14-day rule; sign-off pending `FND-02` |
| 05 UX | v2 draft: C-8, C-15; the language step S20 and Settings → Content languages (§4.17); chips and track notices (§4.18); audio and subtitle settings; French copy (§7.6); the launcher's L1 screen |
| 06 Infrastructure | v2: B-1 staging channel (§3.9), C-1 to C-6, C-10 to C-12, C-16, M-2, m-1, m-2, m-13; the probe route and beacon; runbook steps 1–12 for Step A, E1–E2 for v0.2; CT 112 not needed |
| 07 Delivery plan | v2, rewritten: Step A with the go/no-go; v0.1 M0–M6 TVs first with G0b; v0.2 handoff first; lean gates; briefs and design PRs; staging in every Definition of Done; git and PR workflow; forecast in agent-days (UNVERIFIED); first 10 Ready items |
| 00 Context, `docs/README.md` | Name Salon; laptop facts corrected from OD-05 (no JDK; Node 26.14 and `gh` present); VAAPI; the release vocabulary; the index and the precedence rule |
| `infra/` (new, `INF-1`) | The server as code: runbook steps, `infra-push.sh`, CT files, firewall and tailnet drafts, `salon-activate`, `salon-healthcheck`; validated on the laptop only |
| `tools/gate0-probe/` (new, `GZ-01`) | The G0a probe and its decoder; tested on the laptop and in headless Chrome only |
| `AGENTS.md`, `docs/briefs/README.md` (new, `FND-10a`) | The agents' entry point and the brief template (M-9) |

**The staging QA beacon contract is confirmed by QA** as 06 §3.9 states it: `GET /qa/r?dev=&run=&seq=&of=&d=` on the staging site only, the same fields and limits as the probe beacon (`d` ≤ 1,500 base64url characters), `204`, logged to `/var/log/caddy/qa-report.log`; `run` is `<buildId>-<session>-s<sendNo>`. It is replaced by the staging QA sink in v0.2 (07 §9.3, `QA-09`, `GZ-02`).

**Remaining open items:** 07 §14, owners named there. After the tech-lead review fixes of 2026-12-07, items 4, 5, 8, 9 and 10 are still open; items 1–3, 6, 7, 11 and 12 are closed.

### For the owner to confirm (the team proceeds as written unless the owner objects)
1. **The QA account on the production `/probe/` page during Step A.** D-8 limits the QA account to the staging origins; the G0a probe is served on the production origins before any household data exists, and clears its own storage. The team reads this as allowed, once, for Step A only (06 §3.9, 07 §9.8).
2. **`NAV-01`, `NAV-02`, `NAV-03`, `NAV-05` and `NAV-13` are in v0.1** (focus, Back, the Magic Remote pointer, media keys, UI-mode detection) although OD-03's list doesn't name them: without them the TVs can't be used (PRD §3).

---

## OD-05 · Facts from the pve1 preflight (2026-12-07, read-only, runbook step 1)
- Proxmox VE **9.3.1**, kernel 7.0.14-30-pve, **8 threads, about 31 GB RAM**, ZFS `rpool` with about 456 GB free.
- Storage: `local` (dir) and `local-zfs` (zfspool), both active. **No other backup target**: nightly backups go to the same disk. That protects against mistakes, not against disk failure. An external target (USB or NAS) is a later item.
- **No guests yet**; CT IDs 110–112 are free. **No templates** downloaded.
- One bridge `vmbr0` = `<pve1-address>/24`, gateway `<router-address>`.
- **Firewall disabled** and **no `cluster.fw`**, so there is no existing firewall setup to adapt. No backup jobs. **No Tailscale on the host** (correct: Tailscale goes inside CT 110 only).
- The next three addresses after the host's: no ping reply and no neighbour entry (free). DHCP clients (the phone and the laptop) sit in the router's default pool. **The owner confirms the pool range on the router when convenient. This doesn't block the bootstrap.**
- The laptop has `gh` (logged in, scopes `repo` and `workflow`) and Node 26.14. It has **no JDK** (`keytool` and `apksigner` are missing), which only matters for signing the CHiQ launcher.

## OD-04 · Product name: **Salon** (2026-12-07)
- "FamilyTV" is rejected. It is the name of a third-party app the owner inspected. "StreamDeck TV" is rejected too: it clashes with a hardware brand.
- **Salon** means the living room in French, and the same word (صالون) is used in Arabic. It is neutral, short and the same in FR, AR and EN.
- **Technical identifiers** are lowercase `salon`:
  - containers: `salon` (CT 110), `salon-media` (CT 111), `salon-build` (CT 112)
  - tailnet tag `tag:salon`, tailnet name `salon.<tailnet>.ts.net`
  - units `salon-companion@.service`, deploy script `salon-activate`
  - paths `/srv/salon/…` and `/etc/salon/…`
  - env prefix `SALON_`
  - IndexedDB databases `salon-library`, `salon-cache` and `salon-diag`
- The local folder stays `familytv/` (tooling depends on its path). The GitHub repository is private: `salon`.

## OD-03 · Lean release plan (2026-12-07, replaces the R1 / 0.9 / 1.0 slicing)
The owner approved the orchestrator's lean plan. It keeps the same architecture and seams (ADRs), only less at once.

| Step | Content | Server |
|---|---|---|
| **A. Setup + device test** | CT 110 bootstrap with **prod and staging channels**. **G0a**: a hand-written probe page at `/probe/` (no toolchain) opened on the LG, CHiQ, iPhone and laptop. Provider probes (`GZ-03`) from the laptop with the QA account. A go/no-go on the LG browser route (criteria in CTO M-7) and the CHiQ route. | Caddy only |
| **B. v0.1 "Watch"** | Onboarding and accounts: `ONB-01`, `-02`, `-03`, `-06`; `ACC-01` to `-04`; `ACC-15`; `NOTIF-01`; `DIAG-01`, `-03`. The language step from OD-01. Home (`HOME-01` lite). Live TV: `LIVE-01`, `-02`, `-04`, `-05`, `-06`, `-07`, `-08`, `-09` lite, `-13`; `EPG-01` if G0 passes. Movies: `MOV-01`, `-02`, `-03` lite, `-04`, `-05` with language chips, `-06`, `-10`. Series: `SER-01` to `-05`, `-10`. Library: `LIB-01`, `-02`, `-03`, `-05`. Player: `PLY-01`, `-03`, `-04`, `-05`, `-06`, `-13`, `-14`, `-27`. `PAR-02` lite; `SET-04`, `-05`; `DIAG-10`. Enablers `PERF-*`, `SEC-*`, `A11Y-01`/`-03` lite/`-05`, `I18N-01`, `-04`, `-05`. **UI in English and French** (`I18N-02` moved in). `DIST-03`, `DIST-06`, **`DIST-07` CHiQ launcher**, `SRV-01`, `SRV-20`. **Order inside v0.1: both TVs first** (production as soon as they pass), then the iPhone. | Caddy only (static), staging + prod |
| **C. v0.2** | The companion service (Node). Search across the whole catalogue: `SRCH-01`, `-02`, `-03` lite, `SRCH-10` Arabic-aware, `SRV-07` lite. **Log in on the TV from the phone**: `ONB-05`/`SRV-19`, first item of v0.2, because daily trial replacement on a TV is the biggest remaining pain. `LIB-08` export/import; `NAV-06`; `DIAG-05`. | + companion (prod and staging instances) |
| **Later** | As in the PRD's R2/R3: sync, mkv relay, native APK player, EPG grid and catch-up, profiles/kids/guest/PIN, Arabic UI (RTL), M3U, packaged LG app, and so on. | |

- **Toolchain and process at household size** (CTO M-4 and M-5, all accepted):
  - TypeScript 6 only.
  - Conservative versions, at least 14 days old, and Preact 10 unless G0b proves 11 is needed.
  - Lean per-PR gates; E2E for P1 journeys and TV-only behaviour only.
  - No commitlint or lefthook; handoff by 2-second polling.
  - No circuit breakers or sync code before they're needed.
- **Agents work from `AGENTS.md` plus a brief per work item** (CTO M-9).

## OD-02 · Answers to the CTO review §6 (2026-12-07): "go with the recommendations"
| # | Answer |
|---|---|
| D-1 | **Lean plan (OD-03)**, which includes "TVs first". |
| D-2 | **Yes.** The CHiQ WebView launcher (`DIST-07`) is the default route. The keystore is created on the laptop when the launcher is first built (a JDK is needed, see OD-05), with two offline copies kept by the owner. |
| D-3 | **Yes.** Private GitHub repository `salon` with Actions. CI builds the unsigned launcher APK. **CT 112 isn't needed for R1.** |
| D-4 | **Yes.** Staging on `:8080` (LAN and tailnet) in the same CT. CT 110 gets 1.5 GB and 2 cores. The second companion instance arrives with the companion in v0.2. |
| D-5 | **A1** yes (facts in OD-05, pool range to be glanced at by the owner). **A2** yes. **A3** yes: the owner edits the tailnet policy and approves the node at bootstrap step 12. **A4** yes, backups to `local`. |
| D-6 | The existing root SSH from the laptop, in owner-approved windows only, through **logged scripts** with transcripts committed (OD-12 item 4: since 2026-12-18 they stay on the laptop, git-ignored; the earlier ones are in the private `salon-archive`). No new keys on pve1. The owner's "go" on 2026-12-07 opens the window for runbook steps 1–12. |
| D-7 | Device facts are **detected by the G0a probe page** (user agents, versions, capabilities) instead of being looked up by hand. |
| D-8 | A **dedicated QA account**, separate from the family's, kept in a private file on the laptop (`~/.config/salon/qa-account.env`, mode 600, never in the repo or chat). Used on staging origins only. |
| D-9 | **Yes, conditionally**: if the LG browser fails the go criteria, the packaged LG app comes forward, with the 1000-hour Developer Mode renewal risk accepted. |
| D-10 | **Yes.** Credentials pass through server memory only, never stored. |
| D-11 | **Yes.** PRD refinements A1–A5 accepted, and LG before iPhone. |
| D-12 | **Name: Salon** (OD-04), not FamilyTV. |
| D-13 | No answer was given, so the default applies: **no PIN in v0.1**. Adult categories are hidden by default (`PAR-02` lite). The PIN comes later. |
| D-14 | **Yes.** Plain HTTP is the baseline. An HTTPS mode stays a costed, deferred option (ADR stub). |
| D-15 | **Yes.** Tailscale always on for the iPhone. |
| D-16 | **Yes.** Standing approval for app deploys by the unprivileged deploy user. Root or hypervisor changes still ask the owner. |
| UI language | **English and French in v0.1** (French costs about a day). Arabic UI with right-to-left layout comes later. |

---

## OD-01 · Content languages (2026-12-07)

**Owner's answer:** the household watches content in **French, Arabic and English**, plus **content in other languages when it has subtitles** (for example Turkish or Korean series with subtitles).

### What the provider's catalogue looks like (from the earlier traffic capture; no names or hosts kept here)
- About 350 categories: 181 live, 103 film and 67 series.
- **Category names don't follow one prefix scheme.** Some use `FR | …` or `EN | …`. Others are bilingual English and Arabic ("French Movies | أفلام فرنسية"), or country names for live TV ("France", "Tunisia تونس"). Subtitled and dubbed content is marked in several ways: `[مترجم]`, "Subtitled", "English Sub", "Multi-Sub", `[مدبلج]`, "MODBLJ", `[AR-DUB]`.
- **A keyword rule for FR, AR, EN and subtitled content keeps about 210 of the 351 categories** and hides about 140 (German, Italian, Nordic, Spanish, Balkan, Latin American, African and so on). Some guesses are wrong: kids and anime categories, and Korean or Indian series that may be subtitled without saying so.
- **The provider sends no audio or subtitle track information.** In the captured film details, `get_vod_info` has no `audio`, `video` or `subtitles` fields. Whether the subtitles of `[مترجم]` content are burned into the picture or are separate tracks is **UNVERIFIED**.

### Consequences (to apply in the consolidation pass)
| Item | Change |
|---|---|
| `HOME-02` content-language filter + `PERS-01` hide categories | **v0.1, Must.** Replaced by a single "What does your family watch?" step after the first login. Four switches (Français, العربية, English, Subtitled) pre-tick the categories that match the keyword rules. A review list per section (Live, Movies, Series) lets the owner tick or untick any category. Editable later in Settings. Kept when an account is replaced on the same host. Prefix-only hiding is not enough for this provider. |
| `PLY-05` built-in subtitles | **Must; not on the cut list any more.** It is needed only if subtitles turn out to be separate tracks. |
| `PLY-06` preferred languages | **Moved to v0.1.** The default audio order is FR → AR → EN. When the audio is in another language, subtitles are turned on in the order AR → FR → EN. Both orders can be changed in Settings. |
| `PLY-07` external subtitles (downloaded) | Stays **later**. Needed only if subtitled content arrives without subtitles. |
| `I18N-05` titles that mix writing directions | **Must.** Most category names and many titles mix Arabic and Latin script. |
| `I18N-06` bundled Arabic font | **Decided by the device test.** It checks that Arabic text displays correctly on the LG and CHiQ browsers. |
| `SRCH-10` Arabic-aware matching | **Ships with search (v0.2)**, not later. Matching ignores hamza and alef variants (أ إ آ → ا), ة/ه, ى/ي, diacritics and tatweel. A search matches both the Arabic and the Latin part of a name. |
| `MOV-05` clean titles | Keep the language information as a small **chip** on cards and detail pages (FR, AR, EN, Sub, Dub AR). It comes from the category name and isn't removed with the other tags. |
| Device test (step A / Gate 0) | Add three test items: one `[مترجم]` film, one "English Sub" series episode, and one `.mkv` film. On each device, check whether the subtitles are burned into the picture, a selectable track, or missing. |

### Still open
- **Interface language** (menus and buttons), which is a different question from content language. Today's plan is English in v0.1, French in v0.2, and Arabic with right-to-left layout later. (answered: OD-02, UI language row: English and French in v0.1, Arabic UI later)
