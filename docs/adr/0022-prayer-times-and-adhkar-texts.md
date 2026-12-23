# ADR-0022: Prayer times from an imported calendar, and where the adhkar's texts come from

- **Status:** Proposed (2026-12-23)
- **Related:** OD-21, OD-22 ("How"), O-35; 07 §6.1.1; 05 §7.8; 03 §3.4.8, §7.5; 06 §3.3, §6.1; ADR-0001, 0007, 0010, 0012, 0016. First item: [`PRAY-01`](../briefs/PRAY-01.md)

## Context
- OD-21 plans an option, **off until a household turns it on**. Salon ships none of its data, as it ships no channels (ADR-0001): an installation brings its own, and it stays on its home server.
- The times come from a mosque's yearly calendar, saved as a file from the app OD-21 names. It has no open API, and Salon calls none. **UNVERIFIED: the file's format, and whether its terms allow loading it into another app.** OD-21 asks this ADR to settle both; without a file it can't, so nothing below depends on the answer.
- Such a calendar has no year. The clocks change on other dates each year, so around a change its hours can be an hour off.
- A raw calculation can put maghrib 3 to 4 minutes **early**, the error to avoid above all.
- The companion has no login: the LAN and the tailnet are its only guards (ADR-0010 §3).

## Decision
1. **A companion module, `prayer-times`.** A confirmed calendar turns the option on for the household; removing it turns it off. The server sends ready-made hours, and devices compute nothing. `features.prayerTimes` says that the module runs, not that the option is on.
2. **The file comes through Settings, in two steps.** A person picks it on a phone or a laptop; the device sends its text (never its name) as JSON; the server checks it and answers with sample days; **nothing changes until the person confirms them.** The calendar before it is kept and can be put back. Anyone on the LAN or the tailnet could replace it: accepted, because every file passes the same checks and Settings shows the date of the import.
3. **One small adapter per format, and no guessing.** An adapter knows its format by its exact header. The first is **Salon's own CSV**, into which any calendar can be typed or converted; the app's format gets its own once somebody has seen a file. Anything else is refused whole, with the line and the reason in plain words, and the calendar in use stays.
4. **The checks** (exact limits: `PRAY-01` §3):

   | Check | Refused | Shown to the person among the sample days |
   |---|---|---|
   | 366 days | One missing, twice or impossible | 29 February missing: it takes the hours of the 28th |
   | Order in a day | Any other than fajr, shuruq, dhuhr, asr, maghrib, isha (isha may pass midnight) | — |
   | Jumps between days | More than 20 | Each jump the sun can't explain |
   | Clock changes | Missing, unexpected, or over 7 days from the time zone's own | The day before and the day of each change |
   | Maghrib against the calculated sunset | Over 3 minutes before it | Any time before it, or over 10 minutes after |

   The person also sees today, tomorrow, both solstices, and the expected first days of Ramadan and of Eid, and compares them all with the calendar itself.
5. **Hours are kept in standard time.** The import takes the file's two clock changes out; the server puts each year's real ones back. So the last calendar imported stays usable in the years after, and is the fallback when a new file is refused.
6. **A calculation checks an import; it never speaks as a calendar.** `adhan` (adhan-js: MIT, no dependency; 4.4.6 of 2026-08-31 passes the 14-day rule, checked again when it is pinned) runs on the server only. Standing in where there is no calendar is a later item: the answer then says `source: 'calculated'`, the screen shows that word, and **the hour of iftar is never announced from it.**
7. **Storage:** `/var/lib/salon/<instance>/prayer-times/` on CT 110, inside the companion's own state folder, so no owner window (folder 0700, files 0600, the instance's user).
   - Kept: the hours, the time zone, the place rounded to 0.1 degree (optional), a label only if the person typed one, two dates. The file itself isn't kept; an unconfirmed import is in memory only, for 30 minutes.
   - **Production and staging each have their own,** and a promote copies nothing: the file is imported again on production. Agents use invented calendars only.
   - **In the nightly backup,** which holds the whole container: a removed calendar stays there for up to three months.
8. **The route:** `GET /api/v1/prayer-times` answers 35 days from yesterday, under 8 KB, version 1, with an `ETag`; each hour carries its UTC offset. 204 means off. It never holds the place or the time zone's name.
9. **When the server is off,** a device uses the answer it kept until its 35 days run out, then shows nothing of the option: no guess, no calculation. With no companion (404, 502) and nothing kept, the option doesn't appear, like the handoff (ADR-0012 §11).
10. **Limits:** 64 KB a file, 10 imports an hour per address, one unconfirmed import at a time.
11. **Logs:** the adapter, the outcome, a reason's code, counts. Never an hour, a day, the label, the place or the time zone. **The hours alone are enough to find the place,** so they stay out of reports, fixtures and screenshots too.
12. **The adhkar's texts** (07 §6.1.1 row 5 builds this; nothing of it is in `PRAY-01`):
    - **Sources.** Verses: the **Tanzil Project** (tanzil.net, licence page read on 2026-12-23: CC BY 3.0, verbatim copies only, the source named, a link, its notice kept). Adhkar: a printed Arabic collection that may be copied unmodified; proposed, *Hisn al-Muslim* by Sa'id al-Qahtani. **UNVERIFIED:** its terms. The pages read on 2026-12-23 don't state them, so row 5 first records them from the printed edition, or takes another collection.
    - **A program copies them,** compares two digital copies character by character, and stops on any difference. Nobody and no agent types, completes, corrects or translates one. Then **a person compares each card with the printed edition.**
    - The approved file's SHA-256 goes into the repository (it shows no text), and the companion serves only a file that matches. The file stays on CT 110, written by root in an owner window: **no route can change a text.**

## What the later items need from this
- **Home's line** (row 2): the kept days, and the server's clock (`serverTime`) when a device's own is wrong. It adds the first days of Ramadan and Eid, expected then confirmed by the household, as a new field that older clients drop. Expected days come from Node's calendar `islamic-umalqura`, never `islamic`: in Node 26.13.1 they put Ramadan 2027 on 8 and on 7 February.
- **The player's notice** (row 3): the same days; its three choices belong to each device.
- **The adhkar** (row 5): the hours that bound morning and evening, and a route of its own for §12's file.

## Consequences
- **Positive:** no outside service; one place that knows about clocks; a month without the server; a wrong file doesn't pass quietly.
- **Negative:** somebody fetches a file and compares ten days or so for each new calendar. Without the place, maghrib isn't checked against the sun, and the sample page says so.
- **The date.** Ramadan 2027 is expected on 8 February. Production has no companion until its first promote, and staging takes only the QA account (OD-02 D-8): **on staging alone, the option would show where nobody watches with a household account.** So it needs `GZ-09` (an owner window) and the first promote, proposed **by 25 January 2027**. If that slips, the option misses the date.
- **On acceptance,** one docs PR brings ADR-0010 §2, 03 §3.4.8 and §7.5, 06 §3.3 and 07 §6.1.1 in line (row 1 becomes `PRAY-01`, the server, and `PRAY-01b`, the Settings screen).

## What the owner gives or decides

| # | Question | Recommended |
|---|---|---|
| 1 | Accept this ADR, with the upload through Settings | Yes |
| 2 | One sample of the app's file, from anyone who can save one, seen outside the repository | Start without it, on Salon's CSV; its adapter is a small PR later |
| 3 | The file's terms: read its notice, or ask its publisher | An installation keeps one private copy and never passes it on. If they say no: a calendar that allows it, or "calculated" |
| 4 | Does the import ask for the place, to 0.1 degree? | Yes, and it may stay empty: it is what guards maghrib |
| 5 | A window for `GZ-09`, then a first promote ahead of the TVs' release checks (07 §4.6) | Yes: the window in the week of 11 January, the promote by 25 January 2027 |
| 6 | The printed edition, and who compares the cards | *Hisn al-Muslim*; a fluent reader who didn't run the program; after 8 February if need be |

## Alternatives considered
- **Calling or reading the app's service:** its notice refuses it (OD-21).
- **The owner copies the file onto the server:** closed to the LAN, but it is root in the container: a window for each calendar (AGENTS.md rule 14).
- **A PIN on the import:** the companion's first login, for data that two minutes put back.
- **Calculated hours only:** no file, but early at maghrib.
- **Each device imports or calculates:** as many copies to keep right as screens, and a TV has no file to pick.
- **The texts in the repository, or uploaded like the calendar:** OD-21 refuses the first; the second lets anyone on the LAN change one.
- **Out of the backup:** a change to the host's backup job, for a file without secrets.

## Amendments
| Date | Change | Reference |
|---|---|---|
