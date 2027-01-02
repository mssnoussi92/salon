# ADR-0025: "Salon anywhere": one library for every device, a public address behind a login, streams through home when away

- **Status, in two parts** (2027-01-02, [OD-37](../decisions-log.md)):
  - **Part 1, the library shared at home with nothing open (§9, rows 1 to 6): Accepted.** Its first delivery: [`SYNC-01`](../briefs/SYNC-01.md). Nothing of it is built yet.
  - **Part 2, the door, the relay and the browsers at a public address (§9, rows 7 to 9): Proposed.** The owner hasn't agreed to it and is asked again after using part 1 (§10). Nothing of it is built, opened or bought, and no brief is written for it. **What is marked "part 2" below is a proposal, whatever its tense.**
- **Until part 2 is accepted:**
  - **ADR-0001 holds whole.** The server is reachable on the LAN and the tailnet only: no port forwarded, no public address. Nothing gets around a provider's blocks.
  - **ADR-0003 holds,** but for §5 once row 6 is delivered: a login may then be stored, sealed. Devices still talk to the provider directly, and no video passes through the server.
  - **ADR-0010 holds,** but for §2's row of `sync` and §6, which §4 here replaces. Its guards, its four origins (§3) and its relay (§5) don't change.
  - **ADR-0018 holds whole.**
- **Related:** OD-37, OD-33, OD-32, OD-02 D-10, O-26; PRD §7 L4 and L5; the documents of §8
- `[n]` points to §11. **UNVERIFIED** means that nobody has tried it.

## Context
- **What the owner wants in the end** (OD-32, OD-33): a public `https` address behind a login, without Tailscale; a new device approved once; accounts, favourites and places on the server, encrypted, with a backup outside it and a copy on each device. At home a stream comes straight from the provider, away through home, with a choice for each account. With the server off, the Android app goes on alone. **What they have decided so far is part 1** (OD-37).
- **Today** the companion has no login, keeps an account in memory only, and refuses any address outside the LAN and the tailnet. The Android app plays on the household's phone and TV.
- **The hard fact:** the providers speak plain HTTP only, which an `https` page may neither call nor play (§3).

## In short
1. **Part 1, accepted:** *the shared library*, at home, between the screens that have the Android app, with nothing open to the internet. Points 2 to 4.
2. **No password.** A new device shows a 6-digit code, and a device that is already in approves it. Each has its own key, which can be taken away.
3. **The server can open the accounts by itself.** The encryption protects the copies, not a stolen server.
4. **The last change wins,** by the server's time. **Only a removal removes:** a server that has less never empties a device.
5. **Part 2, proposed:** *the door*, one port on the home's router to our own Caddy, under a name that the owner buys; and *the relay*, streams through home for the household's own accounts, one for each.

## Decision

### 1. The way in *(part 2, proposed)*

| | **A. A port on the router (recommended)** | B. Cloudflare Tunnel | C. Tailscale Funnel | D. A small rented machine in front |
|---|---|---|---|---|
| Where TLS ends, who can read | At home. Nobody else | At Cloudflare, which reads everything | At home. Tailscale sees addresses and volumes | At home. Its host sees addresses and volumes |
| Video allowed? | The internet contract's terms only (the owner looks) | **No,** outside its paid video products [1][2] | No rule found, but "non-configurable bandwidth limits" [3] | Yes: 20 TB a month in the offer we read [4] |
| A year | A name: about €15 to 20 [5] | The name | 0; the address shows the tailnet's name | The name, and about €85 [4] |
| No public IPv4 at home | Doesn't work (below) | Works | Works | Works |

**A, and D when A can't work.**

**Which case is the owner's.** The router's own page says it, on the line of the internet's IPv4 address [6]. **We need only the case's number:**
- **Case 2:** `100.64` to `100.127…`, `192.0.0…`, `10…`, `172.16` to `172.31…`, `192.168…`, or "DS-Lite". The address is shared, and nothing can come in. First ask the internet provider for a public one; else D.
- **Case 3:** no IPv4 at all. As 2, since many networks away from home have no IPv6.
- **Case 1:** anything else. A works.

**How, for A:**
- **The name is the owner's own, neutral** (neither the household's name nor "Salon"): certificates are published, so robots find it within minutes. It points to the router's free dynamic name, since the home's address may change.
- **That free name has two side effects.** Setting it up can open **the router's own page** to the internet (its maker's help, a search's extract only: UNVERIFIED): that is switched off, and checked from outside before ours opens. It can also carry the router's IPv6 address (UNVERIFIED): Let's Encrypt tries IPv6 first and goes back to IPv4 on a timeout only [15], so the certificate might never come. **The name must answer with IPv4 alone,** else the name's seller keeps the address up to date instead.
- **Port 443 over TCP only;** port 80 and IPv6 stay closed. Caddy gets the certificate from Let's Encrypt by that port (`tls-alpn-01` [7]) and renews it alone; it lasts 64 days from 2027-02-10, 45 from 2028-02-16 [8].
- **A `CAA` record** on the domain lets only our own Let's Encrypt account get a certificate [9]. Else whoever gets the home's old address, or holds the rented machine, could make one and read all.
- **From inside the home** the same name must work too. Whether this router sends the traffic back in is UNVERIFIED (users disagree), so it is the first thing tried. If it fails, the iPhone wouldn't open Salon at home (the app has its own way, §3): a way is found first.
- **In D,** the machine passes each caller's address on (PROXY protocol), believed from it alone, and its link ends at the public entrance (§7), never on the tailnet.

### 2. The login, and a device's approval *(part 1; the public address in it is part 2)*
**The household logs in, not persons.** Profiles are another feature (`PAR-01`).

| Way | TV with a remote | Chromium 79, Safari 16 | The app (WebView 83), LG browser | |
|---|---|---|---|---|
| **A code shown, approved elsewhere** (as RFC 8628 [10]) | Nothing to type | Yes | Yes | **The login** |
| **A random key for each device** | – | Cookie | Header; the app's in the Keystore | **What stays** |
| Passkeys (WebAuthn) | No | `https` only [11] | No: an `http` page | Later at most, for a laptop |
| A household password | A misery | Yes | Yes | No: guessed, reused, shared |

- **Coming in:** the device shows a 6-digit code, good for 10 minutes and once. On a phone or tablet that is in (part 2: a laptop too): Settings → Devices → Add a device → the code. It says what asks (and, in part 2, by which entrance), and "approve only a device that you have in front of you": the known attack is a code that a stranger sends you.
- **The key:** 256 random bits, given once; the server keeps only their SHA-256. On the LAN it is a header: staging and production share an address there, and cookies don't separate ports. *Part 2:* at the public address it is a cookie that scripts can't read (`__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`).
- **A key made on the LAN's `http` address works there only, and approves there only.** It travels in clear: read on the Wi-Fi, it must not become an entrance from the internet. *Part 2:* for the public address, only a device that is itself on `https` approves (the app included), and the first one comes in by the server's command or the sheet. So a device that gets the public address is approved again.
- **How long:** until 180 days without use. **Who approves:** every device but a TV, where a guest could do it.
- **Taking one away:** Settings → Devices → Remove ends its key and its stream at once. **Its own copy stays readable** to whoever holds it: after a theft, the passwords are changed at the providers too.
- **The first device, or all of them lost:** a command on the server, or the recovery sheet (§4), whose code approves one device.
- **Established parts only,** no cryptography of ours.

### 3. Which way a call and a stream take *(part 2, but for the proof)*
**In part 1 every stream and every call to a provider stays direct, as today.** Only the proof, below the table, is part 1's.

From an `https` page, browsers block `http` calls, and turn `http` pictures and video into `https`, which the providers don't have [12]. **So "direct" doesn't exist for a browser on the public address:** everything goes through home, even at home.

| Device | At home | Away | Server off |
|---|---|---|---|
| **The Android app** (phone, TV) | Direct, whatever the choice: the exit is the same | **Automatic** and **always through home:** through home. **Direct everywhere:** direct | **Direct, everywhere,** with its own copy; **always through home** asks first. No search, no sharing |
| **A browser at the LAN address** (LG, a fixed computer) | Direct, as today | Doesn't open | Doesn't open |
| **A browser at the public address** (iPhone, laptop) | **Through home,** whatever the choice | Through home | Doesn't open |

- **Three choices, two of them nearly the same:** when home doesn't answer, *automatic* goes direct, and *always through home* asks first, since the app can't tell where it is and a provider may close an account used from elsewhere. **Not decided, and not built:** the owner is asked again (§10, point 4).
- **The proof *(part 1)*. At an `http` address of the server, the server proves itself first.** On another Wi-Fi the same private address is somebody else's machine. So before the app sends or takes anything there, it says which device it is and asks a random question; the server answers with its HMAC, whose key is the hash of that device's key (§2): both have it. It asks again each time it is shown or its network changes. Only a first approval goes without, as there is no key yet: it is done at home. **A refusal never means "removed":** a stranger's machine gives it too. The app says that it doesn't recognise the server at this address, keeps its copy, sends nothing, and never offers by itself to join again. It makes the question itself, fresh each time and used once. **Only the home's entrance answers, never the public one,** or a strange network could pass the question on to our real server.
- *Part 2:* **a right answer means "home":** the app goes out by the home's connection, which is what a provider sees. No address decides. Both ways are asked at the same time, with a short limit: on a mobile network a private address stays silent. Away, the app uses the public name with its `https` key, never sent over `http`. No answer by either: server off.
- **Calls and streams take the same way,** or an account that answers only from home would list its films and play none.
- **No browser joins in part 1, whatever the device:** it has no such proof, since its page comes from that address. It works as today, with its own list. *Part 2:* a browser uses one address, the public one if it ever leaves the house, else the LAN one (the LG, a fixed computer); each address has its own storage.

### 4. What the server keeps, and who can read it *(part 1)*

| | The server alone can read | Stolen disk or machine | Stolen backup (counts and dates aside) | Server broken into while running |
|---|---|---|---|---|
| a. Only the devices have the key | Nothing | Nothing | Nothing | What passes, and a changed page can take the key |
| **b. A key file on the server (the owner's yes)** | Everything | **Everything** | **Nothing** | Everything |
| c. A password typed at each start | Everything, once typed | Nothing | Nothing | Everything |

- **Why b.** (a) needs cryptography in pages that have none (ADR-0013), and rules out index builds at night. (c) leaves no sharing, and nothing away, after each power cut until someone types. **b's limit is plain: who takes the machine has the accounts.**
- **How.** One SQLite file (`node:sqlite`, a release candidate [13]). Each record is sealed with AES-256-GCM by Node's own `crypto`: no new dependency. Its name, which holds the provider's address, is an HMAC. In clear: counts, dates, which device. 10,000 made-up places take 6 MB on disk.
- **The key file** can be read by the production companion's user alone, not by the `deploy` user, who installs Salon's versions. **But whoever can install a version can have everything opened.** That right is the deploy key, on the owner's laptop. The hypervisor's, which opens the whole server, is there too (06 §8.1), and the weekly copy joins them. So **a passphrase on both keys becomes a condition:** a stolen laptop, locked or off, then gives neither the server nor the copy's key; its own copy of the accounts is §2's case.
- **The backup outside the server (O-26):** each week a copy goes out, 5 to 10 MB, **without the key, the list of devices or the library's number** (§5); the container's nightly backup leaves them out too. **That copy alone gives nothing.**
- **The recovery sheet,** printed once, holds the key and the recovery code: with the copy, everything comes back. **Alone it is a key of the house:** once the door is open (part 2) it lets one device in, from anywhere, and that device gets every account. Used, seen or lost, it is replaced: new key, new code, older copies deleted.
- **After a restore the number is new and every device is approved again,** the first one with the sheet: no backup holds the list, so an old file can't let a removed device back in. Price: one code for each device. A snapshot of the container does hold both: after going back to one, the same is done by hand.
- **Staging** has a library of its own for the tests, with another key: the QA accounts only, never the household's (AGENTS.md rule 9). It is left out of the nightly backup too.
- **Memory: an index build never runs out because of it.** Nothing of the library stays in memory: SQLite's cache is 0.5 MB, one exchange at a time, 200 records each. *Measured* on a laptop with 10,000 made-up records and 600 exchanges: about 2 MB of its own, and about 12 with the work of answering, which any answer costs (10 to 12 in the same process without the library). UNVERIFIED on the server. **Budget: 15 MB** (ADR-0011 §6).
  - A build works in a thread with a heap limit of its own, which the library doesn't touch.
  - At most one build and one exchange are there at the same moment. The build's 300 MB, the indexes' 100 and these 15 make 415 MB in production, where the system slows the process at 576 and stops it at 640. On staging 315, for 345 and 384. The actors' 16 MB are emptied when a build starts (ADR-0024 §9.2).
  - A build alone reaches 292 MB of its 300 on a busy machine; that limit isn't raised, and the library's 15 come beside it.
  - **A joining doesn't wait for the builds,** which can follow each other for an hour: it begins at once, the build under way goes on beside it, and the next one begins after it. This adds nothing to the sums above: joinings go one after another, and a second exchange is refused, never queued. A device waits a minute at most, then says so in words; joinings hold the builds back for 2 minutes at most.

### 5. Sharing between devices *(part 1)*

| What | Known from one device to another by |
|---|---|
| Favourites, places, choices, hidden categories | `ItemKey` or `LibraryKey` (the provider's address, the kind, the number): the same everywhere already |
| **Account** | **The gap:** today 16 random bytes per device. The server gives one shared identifier to each pair "same server, same user name" (ADR-0012 §9). A new device takes it as its own; an older one notes it in a new store |
| Settings | Those that Export carries |

- **No login inside a record:** a picture's address can hold one, so a record goes through the same check as an export before it is sent.
- **The account's record also carries its `LibraryKey`,** for a provider that changed its address.
- **Two devices change the same thing:** the last change wins, for the whole record. The time is the device's, corrected by its clock's difference with the server's and never later than the server's own. By arrival alone, a phone back after a month would win with old changes; by its own time alone, a TV with a wrong clock.
- **Only a removal removes.** The server keeps its mark for good, a device 90 days, as now. A device that was off, a month or a year, sends what it changed since its last exchange, then takes the server's changes and removals since. What the server merely doesn't have is sent to it.
- **The library has a number,** random, made with it. A device that meets another number than the one it knows (a restored or a new server) joins again, and deletes nothing for it.
- **Joining:** the first device fills an empty server. For the next ones both lists are added up, and for the same item the newest wins. At its first joining a device brings what it has, not what it removed before; **later removals count for all,** which the import's rule (`backup-merge.ts`) has to learn (§9, row 3). Of two passwords for one account, the one that last worked. Removing an account asks: here only, or everywhere.
- **When:** at the start, when Salon is shown, 30 s after a change, and when playback stops: one call, `POST /api/v1/sync`. On the LAN all of it travels in clear, logins included, as the phone-to-TV code's accounts do today.

### 6. The relay *(part 2, proposed)*
**It plays an item, never an address.** A device asks for "account, kind, number"; the companion builds the address and gives back a ticket: 128 random bits, in memory, for that device, until playback ends. The stream is at `/relay/<ticket>/…`. Provider calls follow the same rule: account, one of the calls we know, its parameters.

**A process of its own, `salon-relay`.** If it breaks, only streams stop, and it has neither the key nor the library. Caddy alone can't check redirects nor count streams; in the companion, a fault would take search down.

- **Measured** on a small laptop, made-up bytes: 3 streams of 8 Mbit/s 78 MB and 8 % of a core; 3 of 25 Mbit/s 87 MB and 10 %; with slow readers, 92 MB. Proposed: `MemoryMax=160M`, and the container from 1,536 to 2,048 MB. Not measured: Caddy's TLS, the real server.
- **HLS:** playlists are always rewritten: each address becomes a number in the ticket; keys and tokens pass untouched. **Live `.ts` and films** pass byte for byte, with `Range`. Nothing is converted or written to disk.
- **Every address** (the account's, a redirect's, one in a playlist) passes the index builds' guard: public addresses only, checked where it connects, never from `https` to `http`, and never the home's own (§7).
- **One stream for each account.** A second device is told "another screen is watching with this account", with **Watch here instead**. A stream closes when its reader is gone, or reads nothing for 60 s; a paused film then opens again where it was (UNVERIFIED in each player). The page's lease and the app's lock stay (ADR-0005, 0021 §4). **Not covered:** a screen at home that plays directly isn't seen by the relay; the provider's refusal says it, as today.
- **No address and no ticket in a log:** a kind, a count, a status.

**The home's upload decides.** At our guess of 8 Mbit/s for 1080p and 25 for 4K, with 20 % free: 10 Mbit/s carry one 1080p stream, 20 two, 40 four (or one in 4K), 100 ten (or three). Three at once at most to start with.

**PRD §7 L4 and ADR-0001** forbid "getting around geographic blocks", "credential sharing" and "a public relay". The relay has one exit, the household's own line, for its own devices and accounts; no country can be chosen. **But it does make an account work away whose provider answers only at home, and a provider may close the account for it:** question 3. Wording proposed for L4: "The relay goes out by the household's own connection only, and never offers another."

### 7. What the internet reaches *(part 2, proposed)*
**In part 1: nothing.** The firewalls, the addresses and the four origins stay as they are.

- **Two entrances, and the entrance decides what a request may do, never its address.** The router sends the internet to a port of its own on the server, with its own listener in Caddy and in the companion, where everything needs a key and §3's question gets no answer.
- **Before the login: one small page,** which asks for a code, and its two calls. Everything else, the app's own files included, gets the same neutral refusal: Caddy asks the companion first (`forward_auth` [14]), and if it is down nobody comes in. Staging, health and diagnostics aren't on that site.
- **Limits count only requests without a valid key,** so nobody can lock the household out: 3 open codes per address, 12 in all at the public entrance and 4 at the LAN's, 10 asks an hour. Filling them only delays a new device, which we accept. The recovery code has 128 bits. Against a flood, close the port.
- **Updates:** Debian, Caddy and Node each day, as today (06 §6.2). New: a known flaw in a package of the login or the relay, **or in pve1's kernel, which the container shares,** is mended within two days, or the door is closed: **one command** (`salon-anywhere off`), or the router's rule.
- **Told to the owner,** in Salon: a device added or removed; a certificate with under 14 days; a backup over two weeks old.

| Broken into | It gets | It doesn't get |
|---|---|---|
| The relay | The streams under way, with those accounts' logins | The other accounts, the library |
| The companion | The key, the library and every login | The app's files (another user's), the devices, the home |
| The whole container | All of it, and the page that browsers load | pve1, short of a flaw in the kernel; the router, the home's devices; the Android app's code, which is signed |

**For the last column to be true,** the firewall outside the container takes the build container's rules for the way **out:** every private network and all of IPv6 refused. It is open on purpose today (06 §4.8). The relay and the companion also refuse the home's own public address, which a firewall can't name because it changes. **After a break-in:** close the door, remove every device, new key, new passwords at the providers.

### 8. What changes in the documents
**With part 1, each text in the pull request that builds it.** Until then it says what Salon does today.
- **PRD:** §5.6 S3 and S10; `SYNC-01` to `-04`, `-08`, `SRV-09`, `-11`, `-15`: wanted, with stories.
- **ADR-0003** §5. **0007** §5: the sharing. **0010** §2, and §6 (Node's `crypto`, not libsodium). **0011** §6: the memory, now. **0021** §3: the key's header and the proof.
- **03** §5.5, §5.6, §7. **06** §3.6, §4.2, §6.1.

**With part 2, only once it is accepted:**
- **PRD:** L5 ("or at a public address, to approved devices only"); L4's sentence (§6); §5.6 S4; US-58 AC3; `SRV-12`.
- **ADR-0001** items 3 and 4. **0003** §1. **0010** §3 (a fifth address, production only), §5. **0005:** the route `relay`. **0018:** replaced for the public address; its LAN part stays. **0021** §3: an `https` server, home or away.
- **03** §7. **06** §1.3, §3, §4.5 to §4.9. **AGENTS.md:** "What Salon is", rules 4 and 7.

**For a household that never turns it on nothing changes:** the library is a switch, off at first, and the door would be another. With the library on, search and the phone-to-TV code still work at home without a key.

### 9. Delivery
In agent-days, with tests and review: **UNVERIFIED**.

| # | Pull request | Lane | Days | The owner's part | What the owner sees |
|---|---|---|---|---|---|
| | **Part 1, accepted** | | | | |
| 1 | Contract: `sync`, device keys, the proof | TL | 1 | | |
| 2 | Companion: sealed file, `sync`, codes, keys, the proof, the server's command | L4, L1 | 3.5 | A server window | |
| 3 | Devices: exchange, joining with removals, clock; the proof, in the app | L3, L2, L7 | 3.5 | | |
| 4 | Screens: Devices, the code, approve, remove | L6, L5 | 2 | Sees the pictures first; approves each device | **The same favourites and places on every screen with the Android app.** No login is stored yet |
| 5 | Backup, recovery sheet, a restore tried | L1, L4 | 1.5 | Prints the sheet, gives both keys on the laptop a passphrase (deploys then need an unlocked `ssh-agent`) | The last backup's date |
| 6 | Accounts shared, sealed, with their shared identifier (a contract) | TL, L4, L3 | 3 | | **A new TV has every account once approved** |
| | **Part 2, proposed: not agreed, not to be built** | | | | |
| 7 | The public site, two entrances, firewall in and out, the switch, messages, the runbook; **a security review** | L1, L4 | 5.5 | Buys the name, opens the port, closes the router's own page | **The app away:** library, search, films from accounts that answer anywhere |
| 8 | `salon-relay`, home or away, the three ways, in the app | L4, L7, L3 | 5.5 | Chooses the way of an account | **An account that answers only from home plays away** |
| 9 | Browsers: at the public address, all through home; whether the LG joins at home | L2, L7 | 4 | Adds the iPhone's new address to its Home Screen | **iPhone and laptop away, without Tailscale, with the shared library** |

Part 1 is about 14.5 days, part 2 about 15. Rows 1 to 4 make one delivery ([`SYNC-01`](../briefs/SYNC-01.md)), then each row is one. They come after the actors' pages (OD-33). **No login is stored before row 5 is done:** the passphrases, the copy and the sheet come first. Until then the devices' own copies are the library's backup. **No browser joins in part 1, whatever the device:** it has no proof of the server (§3), and a page shown again on another Wi-Fi would send its changes there. The iPhone and laptops would join with row 9, if part 2 is accepted.

**The household's library is production's,** which has no companion before its first promote (06 §3.9): that comes before the household's devices join, once staging has shown the delivery.

**For the briefs, by row:**
- **2:** the key goes to the holder of the poll token, never of the 6 digits. Devices says who let each one in, and Remove offers those too. Names and seals have a key each; name and date are bound into the seal.
- **3:** a removal not sent yet isn't pruned at 90 days. A change dated before the last exchange takes that one's date. Exchanges go in pages.
- **6:** an account's shared record has a date that only a person's change moves, and a removal mark. A replaced account keeps its shared identifier. Of two `LibraryKey`s for one account one stays, with the records of both.

*Part 2's, kept for the day it is accepted:*
- **7:** approving a device for the public address always goes by the public name, at home too. An app that has both keys proves with the hash of its `https` key, since the other one travels in clear at home.
- **7:** 03 §7.3's headers, stricter, and HSTS; open paths are exact; the companion and the relay check the key again; `auto_https off` goes, and `https_port` is set; the firewall limits new connections per address; Caddy's own log is filtered for `/relay/`; posters don't spend the 300 requests a minute.
- **7, 8:** the relay checks its tickets alone, or a stream's cut at each delivery is accepted.
- **8:** short lists of headers both ways, never `Set-Cookie` or `Clear-Site-Data` to the device; media types only, `nosniff`, a sandbox CSP. Limits on a playlist's size, entries and depth. The account's place is taken before anything is awaited, and a seek closes the old connection before it opens the new one; "Watch here instead" is never automatic.
- **9:** a picture is asked as `https` first, then through home by a sealed reference, never an address. On the iPhone the new icon first, then the approval from it; the old icon goes once its library is shared.

## 10. The owner's answers, and what is open
**Answered on 2027-01-02 ([OD-37](../decisions-log.md)):**
- **Part 1 first, at home with nothing open: yes** (question 5). The price said with it: **one library for everyone;** each person sees what the others watch, and it can't be taken apart again. The page that they read also says that two people on one series move each other's place, and that every approved device, a child's tablet too, gets every account (row 6), and may let others in unless it is a TV.
- **The server may open the accounts by itself at a start: yes** (question 2). The risk said with it: whoever takes the machine has the accounts. So has whoever can install a version of Salon or enter the server, hence **the condition:** both keys on the laptop get a passphrase.
- **The copy outside the server: yes** (question 4). On the laptop once a week, with a printed sheet kept elsewhere. The copy alone gives nothing; the sheet is kept like a key of the house. **A second person must know where the sheet is.**

**Not decided, and not to be built.** Asked again once the owner has used part 1:
1. **The door: may we open one port of the router to Salon, under a name that the owner buys?** *Recommended: yes, if the router is in case 1 (§1).* Costs €15 to 20 a year; in case 2 or 3, without help from the internet provider, about €85 more and a second machine to keep up to date. Exposes: an address that the whole internet can see, with a page that asks for a code; the setup can also open the router's own page, which we switch off and check. **The owner's to look at:** the internet contract, which may forbid a server at home. The second person then also knows how to close the door (the router's rule, or the server's plug).
2. **With it, two facts that we don't have:** the router's case (§1) and the upload speed (§6).
3. **May an account that answers only from home be watched away, through home?** *Recommended: yes, for the household's own devices only.* The risk is the owner's: a provider can forbid it and close the account, and nobody here has checked the law. A no means no relay, since it can't tell such an account from another: away, only the Android app works, with the accounts that answer anywhere.
4. **The three choices of each account** (OD-33 point 3): *always through home* differs from *automatic* only when home doesn't answer, where it asks before it goes direct. Do the three stay?

## Consequences
- **Part 1, positive:** one library on every screen with the Android app; a new TV with it has every account once approved. Nothing is opened.
- **Part 1, negative:** browsers, the LG's and the iPhone's included, keep a list of their own; from row 6 the server holds every login; one library for the household, not one each.
- **Part 2, if it is accepted:** the iPhone and a laptop away from home without Tailscale; the home is visible on the internet while the door is open.

## Alternatives considered
- **A public address without TLS,** so that a browser could be direct: everything in clear on any Wi-Fi.

## 11. Sources
Read on 2027-01-02. The date is the page's own.
1. cloudflare.com/service-specific-terms-application-services, "Content Delivery Network", 2026-12-14
2. developers.cloudflare.com, "Delivering videos with Cloudflare", 2026-08-25
3. tailscale.com/kb/1223/funnel, 2026-01-20
4. hetzner.com/cloud/cost-optimized: the smallest, €5.99 a month without VAT, "currently unavailable" that day; no date.
5. ovhcloud.com, `.net`: €10.99, then €15.19 a year, without VAT; no date (a search's extract)
6. The knowledge base of the router's maker, its page on address ranges, no date
7. letsencrypt.org/docs/challenge-types, 2026-02-12
8. letsencrypt.org, "Upcoming features" and "From 90 to 45", 2025-12-02
9. letsencrypt.org/docs/caa, 2026-10-04
10. RFC 8628, 2019-08, §5.1 and §5.4
11. MDN browser-compat-data, `PublicKeyCredential`, main branch that day: Chrome 67, iOS 13
12. MDN, "Mixed content", 2026-08-15
13. nodejs/node, `doc/api/sqlite.md`, branch v26.x that day
14. caddyserver.com/docs/caddyfile/directives/forward_auth, no date
15. letsencrypt.org/docs/ipv6-support, 2026-08-04

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2027-01-02 | New: part 1 accepted, part 2 proposed. | OD-37; AM-88 |
