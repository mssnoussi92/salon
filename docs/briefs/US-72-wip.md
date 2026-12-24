# US-72 / CMP-06 / ADR-0024: working notes (WIP, to delete before the pull request)
Reading is done; nothing else is written yet. Language order: a NEW setting, starting Arabic, French, English (only audio and subtitle tracks have an order today).

## Decisions so far
1. **A Salon category = group x theme, for one kind.** Groups in rail order: `all`, then the household's languages (`ar`, `fr`, `en`, `sub`), `unsaid` (no language read), `other`. ID `<kind>/<group>/<theme or year>`, e.g. `live/ar/sport`, `movie/all/2026`.
2. **It is a `CategoryGroup` whose key is that ID** (core/app/sources): grouped Live TV, zap lists, title cards take it as they are. Members = provider categories read as that group and theme, visible ones only: a hidden category never comes back. Invariant to test: every visible provider category is in at least one Salon category, a hidden one in none.
3. **Reading** works on the words `classifyCategory` leaves (`unclaimed`): year, longest phrase, neutral words (kind words, quality words, countries). Only a language left = `general`; unknown words left = `other`. Genre words come from `GENRE_RULES`, not copied. No word in two themes of one kind.
4. **Themes.** Live: general, news, sport, cinema, kids, documentary, music, religion, events, other. Films/series: new, general, action (+war, western), comedy, drama (+romance, history), crime (+thriller), horror, science-fiction (+fantasy), kids (family, animation), documentary, saga, uhd, music (shows, plays), sport, religion, dubbed (Arabic), other; series also ramadan, shows. `top` and the years (films only) are in `all`. Added to the accepted list: ramadan, shows, music, religion, sport, dubbed.
5. **US-64's presets fold in: one table, not two.** No screen wrote `smart.categories` yet, so it can grow: `hidden` takes Salon IDs, plus the view (Salon or provider) and the language order. The household's own filters stay.
6. **Live never needs the index** (largest list measured: 901 channels, 295 KB). All lists read once the entry stays open, one per account at a time, with a bound; the zap list is what was read when the channel is chosen. Ornament headings are no rows and never in a zap list; the measure counts the themes they carry.
7. **Films/series without the companion:** one list at a time, one from each account in turn, only when the grid nears its end; 10,000 copies on the TV as US-71. Sort only when all is there. Years only where a provider names them.
8. **With an index:** `/titles` pages, newest first; contract adds `alsoIn` (category IDs the device read by name) and genre counts for the filter inside. Category names fill the genre bits at build. An account without an index gives its lists at the end. OD-27's build rule then applies to nearly every visit to Movies: tell the owner.
9. **Survives:** favourites, hide/show, switches, sort. No category order is stored today (PERS-02 is Later). Hiding a Salon category only takes it off the rail. Provider's categories: last entry of the rail, and each Salon category lists its sources.
10. **Measure:** `measureReading(names, rules)` gives numbers and our own rule words only (test: no input word in the report); unread names go to a file outside the repository. The companion's build log can say the same counts.

## CMP-06 (TMDB)
- Read: key goes as `Authorization: Bearer` (the documented default; `api_key` query also works), so never in a URL. One search answer has `genre_ids`, `release_date`, votes: 1 request a title.
- 85,000 titles at 4 a second = 5 h 54: one night 01:00-07:00, two if each needs a second request. Cache about 20 bytes a title, 1.7 MB; expiry 150 days; refresh about 700 a night.
- Order: last three years without a genre, then newest added first (what people see), so nothing about habits is recorded. Provider's ID first; else title AND year equal, exactly one; no year and no ID = nothing.
- TMDB's facts stay in the server's number lists, never in an item: a favourite's snapshot on a device would keep them over 6 months. No key: the cache and the index files that hold its facts go.
- Amends ADR-0001 item 5 and PRD L7/L8; ADR-0019's rejection stands (devices, language of the provider's copy). SEC-08 needs an exception for the logo. Tests use a hand-written mock, never TMDB content.
- Contract: `ItemSummary.tmdbId`, server role only. Key file as `index-hmac.key`, by a new runbook step.

## Pull requests planned
1 rules + measure (now; language results wait for CORE-18c) · 2 entries + setting · 3 paced reading · 4 contract · 5 companion · 6 device with index, presets folded · 7 Live rail (UI-17) · 8 films/series rails (UI-15). CMP-06: contract, client + match + cache on a mock, night job, key + About.

## Owner's questions (draft, with my recommendation)
1. L'ordre arabe, français, anglais vaut-il aussi pour le son des films (aujourd'hui français d'abord) ? Non : deux réglages séparés.
2. Chaînes générales arabes : une liste avec un filtre par pays, ou une catégorie par pays ? Une liste avec le filtre.
3. « Films 2026 » : toutes les langues ensemble, ou une par langue ? Ensemble, avec le filtre par genre.

## UNVERIFIED
How many real names the rules read; TMDB answer sizes, genre IDs and search by translated title; share of titles without genre or year; all times on the TV.

## To do
ADR-0024 + README line; PRD US-72 and CMP-06's story; both briefs; a bullet in UI-15 and UI-17; `core/domain/salon` (types, themes, shape tests, table of invented names) and `core/app/salon` types; try a throw-away reader on the table; check CORE-18c's diff once pushed.
