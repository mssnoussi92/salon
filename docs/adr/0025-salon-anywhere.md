# ADR-0025: "Salon anywhere": one library for every device, a public address behind a login, streams through home when away

- **Status:** **Proposed** (2027-01-02), a draft. Nothing is built, opened, bought or installed. It waits for the owner's answers (§10). Until then ADR-0001, 0003, 0010 and 0018 hold as they are: the server answers only on the LAN and the tailnet, and stores no account.
- **Related:** OD-33 points 2 to 6, OD-32 points 3 and 4, OD-02 D-10; PRD §7 L4 and L5, `SYNC-01` to `SYNC-04`, `SYNC-08`, `SRV-05`, `SRV-09`, `SRV-11`, `SRV-12`, `SRV-15`; ADR-0001, 0003, 0005, 0007, 0010, 0011 §6, 0012, 0013, 0018, 0021; 03 §5, §7; 06 §3.8, §4, §6.1; O-26
- `[n]` points to §11. **UNVERIFIED** means that nobody has tried it.

## Context
- **Decided by the owner** (OD-32, OD-33): a public `https` address behind a login, without Tailscale; a new device is approved once; accounts, favourites and places kept on the server, encrypted, with a backup outside it; each device keeps its own copy. At home a stream comes straight from the provider, away it goes through home, and each account has a choice. With the server off, the Android app goes on alone.
- **Today** the companion has no login, keeps a login in memory only (10 minutes, or one index build), and refuses any address outside the LAN and the tailnet. Favourites and places already carry the date of their last change and a deletion mark (ADR-0007 §5).
- **The hard fact:** the providers speak plain HTTP only. An `https` page may not call them nor play their streams (§3).

## In short
1. **Two parts, one after the other.** *The shared library* works at home with nothing open to the internet. *The door* (the public address) and *the relay* (streams through home) come after it, each with its own yes.
2. **One port on the home's router,** 443, to our own Caddy, under a name that the owner buys. Nobody else can read what passes.
3. **No password.** A new device shows a 6-digit code; a device that is already in approves it. Every device has a key of its own, which can be taken away.
4. **The server can open the accounts by itself.** The encryption protects the copies and the backup, not a stolen server. We say so plainly.
5. **The last change wins,** record by record, by the server's time.
6. **The relay is a small process of its own,** which plays only the household's own accounts, one stream for each.

## Decision

### 1. The way in

| | **A. A port on the router (recommended)** | B. Cloudflare Tunnel | C. Tailscale Funnel | D. A small rented machine in front |
|---|---|---|---|---|
| Where TLS ends, who can read | At home. Nobody else | At Cloudflare, which reads everything, logins included | At home. Tailscale sees addresses and volumes | At home: it only passes bytes on. Its host sees addresses and volumes |
| Video allowed? | No third party's terms; the internet contract's own (the owner looks) | **No,** outside its paid video products; the page names the tunnel's public addresses [1][2] | No rule found, but "non-configurable bandwidth limits" [3] | Yes: 20 TB a month included in the offer we read [4] |
| A year | A name: about €15 to 20 [5] | The name | 0; the address shows the tailnet's name | The name, and about €85 [4] |
| No public IPv4 at home | Doesn't work (below) | Works | Works | Works |
| To look after | The router's rule | Their program | Nothing new | A second machine |

**A, and D when A can't work.** B is out by its terms and by what it reads, C by its limits.

**Which case is the owner's.** On the router: Internet → Online Monitor → Connection details → the line "Internet, IPv4" [6]. **The owner tells us only the number, never the address:**

| | The line shows | Then |
|---|---|---|
| **1** | Any other address than those below | A works |
| **2** | `100.64` to `100.127…`, `192.0.0…`, `10…`, `172.16` to `172.31…`, `192.168…`, or "DS-Lite" | The address is shared with other customers (or your router stands behind another one), and nothing can come in over IPv4. First ask the internet provider for a public IPv4 (the price is theirs); else D |
| **3** | No IPv4 at all | As 2. IPv6 alone isn't enough: many networks away from home have none |

**How, for A:**
- **The name is the owner's own, neutral** (neither the household's name nor "Salon"): certificates are published, so robots find it within minutes. It points to the router's free dynamic name, since the home's address may change. A name of our own survives a new router or a new internet provider; the devices' storage hangs on it.
- **Port 443 over TCP only.** Caddy gets the certificate from Let's Encrypt by that same port (`tls-alpn-01` [7]) and renews it alone; certificates last 64 days from 2027-02-10 and 45 from 2028-02-16 [8]. Port 80 and IPv6 stay closed.
- **A `CAA` record** lets only our own Let's Encrypt account get a certificate for the name [9]. Without it, whoever gets the home's old address, or holds the rented machine, could make one and read what passes.
- **From inside the home** the same name must work too: the router has to send the traffic back in. Users disagree about this router: UNVERIFIED, so it is the first thing tried when the port opens. If it fails, the iPhone wouldn't open Salon at home and the app would share nothing there: a way is found before going on.

### 2. The login, and a device's approval
**The household logs in, not persons.** Profiles are another feature (`PAR-01`).

| Way | TV with a remote | Chromium 79 | iOS Safari 16 | The app (WebView 83) | LG browser | |
|---|---|---|---|---|---|---|
| **A code shown, approved elsewhere** (the pattern of RFC 8628 [10]) | Nothing to type | Yes | Yes | Yes | Yes | **The login** |
| **A random key for each device** | – | Cookie | Cookie | Header, kept in the Keystore | Header | **What stays** |
| Passkeys (WebAuthn) | No | From 67, `https` only [11] | From 13, `https` only [11] | No: our page is at `http` | No: the LAN is `http` | Later at most, for a laptop |
| A household password | A misery | Yes | Yes | Yes | Yes | No: guessed, reused, shared |

- **Coming in:** the device shows a 6-digit code, which lives 10 minutes and works once, and asks every 2 s whether it is approved (the phone-to-TV code's mechanics, ADR-0012). On a phone, tablet or laptop that is in: Settings → Devices → Add a device → the code. It says what asks and from where ("a browser on a laptop, outside the home") and "approve only a device that you have in front of you": the known attack on this pattern is a stranger who sends you their code.
- **The key:** 256 random bits made by the server and given once. The server keeps only its SHA-256. On the public address it is a cookie that scripts can't read (`__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`). On the LAN it is a header, never a cookie: staging and production share an address there, and cookies don't separate ports.
- **A key made on the LAN's `http` address works on the LAN only,** since it travels there in clear. So a device that changes to the public address is approved once more.
- **How long:** as long as the device is used; after 180 days without, a new approval.
- **Who may approve:** every device but a TV, where a guest could do it.
- **Taking one away:** Settings → Devices shows each one's name and last day; Remove ends its key and its stream at once. **Its own copy stays readable** to whoever holds it: for a stolen phone, the passwords are also changed at the providers.
- **The first device, or all of them lost:** a command on the server, at home. Away from home: the recovery sheet (§4), whose code approves one device, once.

Established parts only: TLS, random keys, SHA-256, RFC 8628's flow. No cryptography of ours.

### 3. Which way a call and a stream take
From an `https` page, browsers block `http` calls, and turn `http` pictures and video into `https`, which the providers don't have [12]; ADR-0021 §2 saw it with our own page. **So "direct" doesn't exist for a browser on the public address:** everything goes through home, even at home. The Android app isn't concerned: its calls and its player are Android's.

| Device | At home | Away | Server off |
|---|---|---|---|
| **The Android app** (phone, TV) | Direct, whatever the choice: the exit is the same | **Automatic:** through home. **Direct everywhere:** direct. **Always through home:** through home | **Direct, everywhere,** with its own copy. No search, no sharing |
| **A browser at the LAN address** (LG, a fixed computer) | Direct, as today | Doesn't open | Doesn't open. A page already open plays on |
| **A browser at the public address** (iPhone, laptop) | **Through home,** whatever the account's choice; the home's upload isn't used | Through home | Doesn't open. An open page stops |

- **"At home" means "going out by the home's connection",** which is what a provider sees. Only the server can tell: it answers `home` or `away` from the address a call comes from. The app asks at its start, when its network changes and when it is shown again. No answer: direct. A phone at home on mobile data is away, rightly.
- **Calls and streams take the same way,** or an account that answers only from home would list its films and play none.
- **The LAN address stays,** and **one device uses one address:** the public one if it ever leaves the house, the LAN one if not. Each address has its own storage in a browser, so for the server each is a device of its own; approved, both show the same library (§5). That also moves an iPhone or a laptop from its old address, with no export.
- **Pictures** on the public address: asked as `https` first, then through home (signed-in devices, pictures only), else the initials.

### 4. What the server keeps, and who can read it

| | The server alone can read | Stolen disk or machine | Stolen backup | Server broken into while running |
|---|---|---|---|---|
| a. Only the devices have the key | Nothing | Nothing | Nothing | What passes, and a changed page can take the key |
| **b. A key file on the server (recommended)** | Everything | **Everything** | **Nothing** | Everything |
| c. A password typed at each start | Everything, once typed | Nothing | Nothing | Everything |

- **Why b.** (a) is possible: a device could hand over the login at each play, as it does today for an index. But it needs cryptography in pages that have none (ADR-0013) and a key carried from device to device, rules out index builds at night, and protects passwords that cross the internet in clear at every call anyway. (c) leaves the household without sharing, and without anything away, after each power cut until someone types. **b's limit is plain: who takes the machine has the accounts.** The machine's security chip could hold the key later, against a stolen disk alone (UNVERIFIED in a container).
- **How.** One SQLite file (`node:sqlite`, a release candidate in Node 26 [13]), written by the companion alone. Each record is sealed with AES-256-GCM by Node's own `crypto`, so no new dependency (ADR-0010 §6 named libsodium). A record's name is an HMAC, because it holds the provider's address. In clear: counts, dates, which device. Measured with 10,000 made-up places: 5 MB on disk, 20 MB of memory.
- **The key file** is made once, readable by the production companion only, and left out of the nightly container backup (06 §3.8 already says so).
- **The backup outside the server (O-26):** each week the sealed file, without its key, is copied out; 5 to 10 MB. **The recovery sheet,** a page printed once, holds the key and the recovery code. File and sheet together give everything back; one alone gives nothing. If both are lost little is lost: every device has its copy, and the first one fills a new server.
- **Staging** has no library of the household's and is never public.

### 5. Sharing between devices

| What | Known from one device to another by |
|---|---|
| Favourite, place, sound and subtitle choice | `ItemKey`: provider's address, kind, number. The same everywhere already |
| Hidden categories, languages, sorts | `LibraryKey`, kind, category. The same too |
| **Account** | **The gap.** Today 16 random bytes per device. The server gives one shared identifier to each pair "same server, same user name" (ADR-0012 §9's rule). A new device takes it as its own; an older one keeps its identifier and notes the shared one in a new store (no field is added to a record, AND-03) |
| Settings | The ones Export carries: sound and subtitle order, next episode, other sources, grouped channels, Salon's categories, the interface's language. The rest stays the device's: last channel, start screen, which account is in use |

- **The account's record also carries its `LibraryKey`,** so a provider that changed its address keeps one library everywhere.
- **Two devices change the same thing:** the last change wins, for the whole record. The time is the device's, corrected by its clock's difference with the server's, measured in the same exchange, and never later than the server's own. With the time of arrival alone, a phone back after a month would win with old changes; with the device's alone, so would a TV whose clock is wrong.
- **A deletion** is a change like another. The server keeps its mark for good (a hundred bytes); a device keeps it 90 days, as now.
- **A device that was off,** a month or a year: it sends what it changed since its last exchange, then takes the server's list; what the server no longer has, and the device hasn't touched, goes.
- **The first joining:** the first device fills the empty server. For the next ones **nothing disappears:** both lists are added up, and for the same item the newest wins. It is the import's rule, already written (`backup-merge.ts`). Of two passwords for one account, the one that last worked.
- **Removing an account** asks: here only, or everywhere.
- **When:** at the start, when Salon is shown, 30 s after a change, and when playback stops. One call, `POST /api/v1/sync`, by cursor; no open connection. A film left on the TV is at the same minute on the phone a few seconds later. On the LAN all of it travels in clear, logins included, as the phone-to-TV code's accounts do today.

### 6. The relay
**It plays an item, never an address.** A device asks for "account, kind, number"; the companion builds the address with the same code as a device and gives back a ticket: 128 random bits, in memory, for that device, until playback ends. The stream is at `/relay/<ticket>/…`. So nobody can send it anywhere else. Provider calls follow the same rule: account, one of the calls we know, its parameters.

| Where it runs | Memory | If it breaks | |
|---|---|---|---|
| Caddy alone | Least | – | No: it can't check where a redirect leads, nor count streams per account |
| In the companion | Shared with the index builds | Takes search and the library down | No |
| **A process of its own, `salon-relay`** | 74 to 92 MB measured | Streams only; it has neither the key nor the library | **Yes** |
| The container for conversions (`INF-5`) | More | Best isolated | Later, if that one is made |

- **Measured** with Node 26 on a small laptop, made-up bytes: 61 MB idle; 3 streams of 8 Mbit/s 78 MB and 8 % of a core; 3 of 25 Mbit/s 87 MB and 10 %; with readers slower than the source, 92 MB. Proposed: `MemoryMax=160M`, and the container from 1,536 to 2,048 MB. Not measured: Caddy's TLS, the real server.
- **HLS:** playlists are rewritten, always: a line that names the provider would be blocked. Each address becomes a number in the ticket; keys and tokens pass untouched. **Live `.ts` and films** pass byte for byte, with `Range`. Nothing is converted and nothing is written to disk.
- **Redirects** are followed on the server by the index builds' guard: public addresses only, checked at every step, never from `https` to `http`.
- **One stream for each account.** The relay opens one at most. A second device is told "another screen is watching with this account", with **Watch here instead**. A seek closes the old connection before the new one. A reader that is gone closes it, and so does one that reads nothing for 60 s; a paused film then opens again where it was (UNVERIFIED in each player). The page's lease and the app's lock stay (ADR-0005, 0021 §4). **Not covered:** a screen at home that plays directly isn't seen by the relay; then the provider's refusal says it, as today, until the screens tell the server what they play (07 §6.5 row 1).
- **No address and no ticket in a log:** Caddy skips `/relay/*`; the relay writes a kind, a count, a status.

**The home's upload decides.** At our guess of 8 Mbit/s for 1080p and 25 for 4K, keeping 20 % free:

| Upload, Mbit/s | 10 | 20 | 40 | 50 | 100 |
|---|---|---|---|---|---|
| 1080p at the same time | 1 | 2 | 4 | 5 | 10 |
| 4K at the same time | 0 | 0 | 1 | 1 | 3 |

Three streams in all at once to start with, a setting.

**PRD §7 L4 and ADR-0001.** The rule forbids "getting around geographic blocks" and "credential sharing". The relay has one exit, the household's own line, for the household's own devices and accounts; no country or exit can be chosen, and no token is changed. **But it does make an account work away whose provider answers only at home; a provider may forbid that and close the account.** It is the owner's to accept (§10, question 3). Wording proposed for L4: "The relay goes out by the household's own connection only, and never offers another." For ADR-0001's "never a public relay": the door gives nothing to a device that isn't approved.

### 7. What the internet reaches
- **Before the login: one small page,** which asks for a code, and its two calls. Everything else, the app's own files included, gets the same neutral refusal: Caddy asks the companion first (`forward_auth` [14]), and if the companion is down nobody comes in. Staging, health, diagnostics and the LAN's rules aren't on that site.
- **Limits count only requests without a valid key,** so nobody can lock the household out: 3 open codes per address (16 in all, 4 kept for the home), 10 asks an hour, 5 tries of the recovery code. There is no password to guess. The firewall limits new connections per address. A flood can still fill the home's line; closing the port is the answer.
- **Headers:** 03 §7.3's, stricter since nothing is direct: `connect-src 'self'`, `media-src 'self' blob:`, `img-src 'self' https: data: blob:`, and HSTS. The code still relies on no secure-context API (ADR-0013).
- **Updates:** Debian, Caddy and Node each day, as today (06 §6.2). New: a known flaw in a package of the login or the relay is mended within two days, or the door is closed: **one command** (`salon-anywhere off`), or the router's rule.
- **Told to the owner,** in Salon and on every approved device: a device was added or removed; the certificate has under 14 days; the last backup is over two weeks old. Not by e-mail: that needs a third party.

| Broken into | It gets | It doesn't get |
|---|---|---|
| The relay | The streams under way, with those accounts' logins | The other accounts, the library |
| The companion | The library and every login | The app's files (another user's), the devices, the home |
| The whole container | All of it, and it can change the page that browsers load | pve1, the router, the home's devices; the Android app's code, which is signed |

**For the last column to be true,** the firewall outside the container must also refuse its way **out** to the home network, which is open on purpose today (06 §4.8). At home, Tailscale may then take a longer way. **After a break-in:** close the door, remove every device, new key, and new passwords at the providers.

### 8. What changes in the documents, once accepted

| Document | Change |
|---|---|
| PRD | L5 ("or at a public address, to approved devices only"); L4's sentence (§6); §5.6 S3, S4, S10; US-58 AC3; `SYNC-01` to `-04`, `-08`, `SRV-09`, `-11`, `-12`, `-15`: wanted, with stories |
| ADR-0001 | Item 3 (the public address, the relay); item 4 (L4's sentence) |
| ADR-0003, 0010 | 0003 §1 and §5 (video through the server when away; logins stored); 0010 §3 (a fifth address, production only), §5 (this relay is a process of CT 110), §6 (Node's `crypto`) |
| ADR-0005, 0007, 0011, 0012 | The route `relay`; sharing (§5); the memory table; the code also approves a device, and its QR code leads to the public address |
| ADR-0018 | Replaced for the public address; its trigger and its LAN part stay |
| ADR-0021 | §3: the key's header; the server's address may be `https`; the three ways |
| 03 §5.5, §5.6, §7; 06 §1.3, §3, §4.2, §4.5 to §4.9, §6.1 | Data, threats, the site, the rules in and out, the backup |
| AGENTS.md | "What Salon is"; rule 4 (the relay's lock); rule 7 (one `https` address) |

**For a household that never turns it on nothing changes:** no login, no stored account, no port. The library and the door are two switches, both off at first. With the library on, search and the phone-to-TV code work at home as today, without a key.

### 9. Delivery
Sizes in agent-days, with tests and review: **UNVERIFIED**. The owner gets them after the features that OD-33 puts first.

| # | Pull request | Lane | Days | The owner's part | What the owner sees |
|---|---|---|---|---|---|
| | **Part 1: at home, nothing open** | | | | |
| 1 | Contract: shared identifiers, `sync`, device keys, the way per account | TL | 1 | | |
| 2 | Companion: sealed file, `sync`, codes, keys, the server's command | L4 | 3.5 | A server window | |
| 3 | Devices: exchange, first joining, clock | L3, L2 | 3.5 | | |
| 4 | Screens: Devices, the code, approve, remove | L6, L5 | 2 | Approves each device | **Favourites and places are the same on every screen at home.** No login is stored yet |
| 5 | Backup, recovery sheet, a restore tried | L1, L4 | 1.5 | Prints the sheet | The last backup's date |
| 6 | Accounts shared, sealed | L4, L3 | 3 | | **A new TV has every account once approved** |
| | **Part 2: the door** | | | | |
| 7 | The public site, the login page, firewall in and out, the switch; **a security review by another agent** | L1, L4 | 4 | Buys the name, opens port 443 | **The app away:** library and search; films from accounts that answer anywhere |
| 8 | `salon-relay`, home or away, the three ways, in the app | L4, L7, L3 | 5.5 | Chooses the way of an account | **An account that answers only from home plays away** |
| 9 | Browsers at the public address: calls, streams and pictures through home | L2, L7 | 4 | Opens the iPhone at the new address, adds it to the Home Screen again | **iPhone and laptop away, without Tailscale** |
| 10 | Messages to the owner, the runbook for a break-in | L4, L1 | 1.5 | | |

About 14.5 days for part 1 and 15 for part 2. Rows 1 to 4 make one delivery; after them each row is one. Part 1 is useful for good, whatever the answer about the door.

## 10. The owner's questions
1. **The door: may we open one port of your router to Salon, under a name that you buy?** *Recommended: yes, if your router is in case 1 (§1).* Costs €15 to 20 a year; in case 2 or 3 and without help from your internet provider, about €85 more. Exposes: an address that the whole internet can see, with a page that asks for a code. We also need your **case number** and your **upload speed**.
2. **May the server open your accounts by itself, without a password typed at each start?** *Recommended: yes.* Otherwise, after each power cut, nothing is shared and nothing works away until someone types it. Exposes: who steals the machine has the accounts.
3. **May an account that answers only from home be watched away, through home?** *Recommended: yes, for your own devices only.* The risk is yours: a provider can forbid it and close the account. The relay can't tell such an account from another, so a no means no relay: away, only the Android app works, with the accounts that answer anywhere.
4. **Where does the copy outside the server go?** *Recommended: to your laptop, each week when it is on, with the recovery sheet printed and put away.* Free. A USB disk beside the server protects less: not from a theft or a fire.
5. **Part 1 first, and the door only after you have used it?** *Recommended: yes.* About half of the work, nothing open, and the door gets its own yes. The price: watching away comes later.

## Consequences
- **Positive:** one library on every device; no more account typed or sent twice; iPhone and laptop away without Tailscale; the first part opens nothing.
- **Negative:** the home becomes visible on the internet, for as long as the door is open; the server holds every login; a public service must be updated without delay; a browser at the public address needs the server for everything; away, the picture is as good as the home's upload; each device is approved once more when it moves to the public address.

## Alternatives considered
- **Tailscale on each device, as now:** works today and opens nothing. OD-33 wants to do without. It may stay for the laptop that deploys.
- **A public address without TLS,** so that a browser could be direct: everything, keys included, in clear on any Wi-Fi.
- **A client certificate on each device:** awkward on an iPhone, impossible on a TV's browser.
- **Merging two changes field by field, or a log of every change:** much code for a case that a household meets rarely.
- **A second container for the door:** better isolated, and a second machine to keep. Taken up with `INF-5` if it is built.

## 11. Sources
Read on 2027-01-02. The date is the page's own.
1. cloudflare.com/service-specific-terms-application-services, "Content Delivery Network", 2026-12-14
2. developers.cloudflare.com, "Delivering videos with Cloudflare", 2026-08-25
3. tailscale.com/kb/1223/funnel, 2026-01-20
4. hetzner.com/cloud/cost-optimized: €5.99 a month without VAT for the smallest, 20 TB; no date, and "currently unavailable" that day. An example, not a choice
5. ovhcloud.com, `.net`: €10.99 the first year, €15.19 after, without VAT; no date (from a search's extract)
6. fritz.com knowledge base, document 1089, no date; the ranges are its own
7. letsencrypt.org/docs/challenge-types, 2026-02-12
8. letsencrypt.org, "Upcoming features" and "From 90 to 45", 2025-12-02
9. letsencrypt.org/docs/caa, 2026-10-04
10. RFC 8628, 2019-08, §5.1 and §5.4
11. MDN browser-compat-data, `PublicKeyCredential`, main branch that day. LG's engines are Chromium 79 (2021) to 132 (2026), by its developer site, which says nothing of WebAuthn
12. MDN, "Mixed content", 2026-08-15
13. nodejs/node, `doc/api/sqlite.md`, branch v26.x that day
14. caddyserver.com/docs/caddyfile/directives/forward_auth, no date

## Amendments
| Date | Change | Reference |
|---|---|---|
