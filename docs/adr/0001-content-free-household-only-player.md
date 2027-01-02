# ADR-0001: Content-free, household-only player

- **Status:** Accepted (2026-12-07). The Product Owner decided this in PRD §7; the architect recorded it here. Item 7 amended on 2026-12-22 ([OD-21](../decisions-log.md)), items 1 and 5 on 2026-12-25 ([OD-29](../decisions-log.md)).
- **Related:** PRD §7 (L1–L9), `SEC-01`, `SEC-03`, `SEC-05`, `SEC-08`, ADR-0003, ADR-0010, ADR-0018

## Context
Salon plays IPTV from accounts the household buys elsewhere. Courts draw the line at *selling a player preset with links to infringing sources* (CJEU C-527/15 *Filmspeler*). In 2026, rights holders also had dozens of IPTV players removed from app stores (research §4). The owner wants a neutral player like VLC: it ships with nothing, and only the household's own devices and its own server are involved. This rule limits technical choices too: build contents, server exposure, relay behaviour, what gets logged.

## Decision
1. **Ship nothing.** No playlist, demo account, default or example server that resolves, channel logos or provider names. Placeholders use only the reserved `.example` domain. The build fails if it contains hostnames outside an allowed list, strings that look like credentials, images other than the app's own icons, or catalogue data (`SEC-08`). (amended 2026-12-25, [OD-29](../decisions-log.md): one image more, TMDB's own logo, in About beside its notice, as its terms ask of who uses it. It says whose facts the home server uses. It is no channel's or provider's logo, leads to no content and opens nothing, so the build stays content-free. `SEC-08` allows that one file by its hash, and no other.)
2. **Preset nothing.** No provider list, no "recommended providers", no links or QR codes pointing to sellers. The content-language keyword rules (ADR-0019) describe languages and markers only, never provider or category names copied from a real catalogue.
3. **Household only.**
   - The home server answers only on the LAN and the tailnet: no port forwarding, no public HTTPS, no IPv6 exposure.
   - One account is never fanned out to several viewers.
   - The relay (Later) opens at most **one upstream stream per account** and **stores nothing**.
4. **No circumvention.** No DRM removal, no geo-unblocking, no credential sharing. Provider tokens are followed normally, never stripped or rewritten.
5. **No third parties at run time.** No analytics, crash reporting or CDNs (`SEC-01`, `SEC-05`). (amended 2026-12-25, [OD-29](../decisions-log.md): one exception, the film database TMDB, asked by the home server and never by a device, with the owner's own key. A title, its year or its TMDB number leaves the house, nothing else; without a key nothing is asked: [ADR-0024](0024-salon-categories.md) §9.) (amended 2027-01-02, [OD-36](../decisions-log.md), AM-84: also an actor's number, and the actors' photos, from TMDB's image server; still asked by the home server and never by a device, now when a page opens: ADR-0024 §9.2.)
6. **A disclaimer** on the first-launch screen and in About.
7. **Recording stays parked.** It contradicts "the relay stores nothing". (amended 2026-12-22, [OD-21](../decisions-log.md): films and episodes may be kept on the phone, on the phone only, for the household's own use; nothing is kept on the server. The way is the Android app, on a phone or a tablet: [ADR-0021](0021-android-app.md) §8.)

## Consequences
- **Positive:** a clear legal stance. Privacy by default. An automated build check enforces the rule.
- **Negative:** there are no screenshots with real content and no "try it" demo. Testing needs a mock provider with placeholder data (`packages/test-fixtures`, never bundled).
- **Follow-up:** any feature that touches L1–L9 needs a PO review. Publishing to a store would mean reviewing this ADR again (licences such as the GPLv3 FFmpeg extension, store policies). An HTTPS mode (ADR-0018) keeps this ADR: tailnet only, nothing public.

## Alternatives considered
- **Bundled sample playlists or a demo server:** rejected. It's the exact pattern courts target.
- **A public relay or server:** rejected. It would be a "communication to the public", and a security exposure.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted after the owner's answers. Product name Salon. "R2 relay" becomes "the relay (Later)". Decision 2 now covers the content-language keyword rules. | OD-02, OD-03, OD-04, ADR-0019 |
| 2026-12-22 | Item 7: films and episodes may be kept on the phone, on the phone only (`MOV-13`); recording stays parked. | OD-21 |
| 2026-12-25 | Item 7 names the way: the Android app's downloads, in its private storage, never on a TV (ADR-0021 §8). No rule changes. | `AND-01`; OD-22; ADR-0021; AM-47 |
| 2026-12-25 | Item 5: one exception, TMDB, asked by the home server only. In force when ADR-0024 is accepted. | AM-49; OD-29 item 3; ADR-0024 §9 |
| 2026-12-25 | Item 1: one image besides the app's own icons, TMDB's logo in About, by its hash. | AM-66; OD-29 item 3; `CMP-06` 5b |
| 2027-01-02 | Item 5: the same exception has the actors, their roles and their photos, asked by the home server when a page opens: ADR-0024 §9.2. | AM-84; OD-33, OD-36; `UI-23` |
| 2027-01-02 | No change. Part 1 of ADR-0025, accepted, stays within items 3 and 4: at home, nothing open. Its part 2, a public address and a relay, would change them and is only proposed; until it is accepted they hold whole. | OD-37; ADR-0025; AM-88 |
