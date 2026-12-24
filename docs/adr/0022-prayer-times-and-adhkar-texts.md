# ADR-0022: Prayer times from an imported calendar, and where the adhkar's texts come from

- **Status:** Proposed (2026-12-23)
- **Related:** OD-21, OD-22 ("How"), O-35; 07 §6.1.1; 05 §7.8; 03 §3.4.8, §7.5; 06 §3.3, §6.1; ADR-0001, 0010, 0012, 0013, 0016. First item: [`PRAY-01`](../briefs/PRAY-01.md)

## Context
- OD-21 plans an option, **off until a household turns it on**. Salon ships none of its data (ADR-0001): an installation brings its own, and it stays on its home server.
- The times come from a mosque's yearly calendar, saved as a file from the app OD-21 names; Salon calls no service. **UNVERIFIED: the file's format, and whether its terms allow loading it into another app.** OD-21 asks this ADR to settle both; without a file it can't, so nothing below depends on the answer.
- Such a calendar doesn't say its year, and the clocks change on other dates each year: around a change its hours can be an hour off.
- **The errors to avoid above all are a fajr too late and a maghrib too early.** A raw calculation can put maghrib 3 to 4 minutes early.
- The companion has no login: the LAN and the tailnet are its only guards (ADR-0010 §3).

## Decision
1. **A companion module, `prayer-times`.** A confirmed calendar turns the option on for the household, removing it turns it off. The server sends ready-made hours; devices compute none. `features.prayerTimes` says that the module runs, not that the option is on.
2. **The file comes through Settings, in two steps.** A person picks it on a phone or a laptop and gives **the calendar's year, time zone and place** (to 0.1 degree, typed: a page over plain HTTP can't ask for a position, ADR-0013), all required. The server checks it and answers with sample days; **nothing changes until the person confirms them.**
3. **One small adapter per format, and no guessing.** The first is **Salon's own CSV**, into which any calendar can be typed; the app's format gets its own once somebody has seen a file. Anything else is refused whole, with the line and the reason in plain words, and the calendar in use stays.
4. **The checks** (details: `PRAY-01` §3; sunrise and sunset by NOAA's equations, a few lines on the server):

   | Check | Refused | Shown among the sample days |
   |---|---|---|
   | Days of that year | One missing, twice or impossible | — |
   | Order in a day | Any other than fajr, sunrise, noon, asr, maghrib, isha | — |
   | Clock changes | Missing, unexpected, or over a day from the time zone's own that year | The day before and the day of each |
   | Day to day | Noon, sunrise, asr or maghrib moves by over 10 minutes; over 20 smaller jumps | The largest smaller jump |
   | Maghrib and the sunset | Over 3 minutes before, or over 25 after | The earliest if before; the latest if over 10 after |
   | Fajr and the sunrise | Less than 40 minutes before | — |

   The page names the time zone and **the time it is there now**, and adds today, tomorrow, both solstices and the expected first days of Ramadan and Eid. That is 14 days at most, all of the calendar's year, with the hours Salon will show, to compare with the calendar itself.
5. **Hours are kept in UTC,** worked out with the file's own clock changes; the server puts each year's real ones back. So the last calendar is the fallback, but it ages. Over four years sunrise, noon, asr and maghrib stay within 3 minutes, fajr and isha too up to 48° of latitude with an angle of 18° or less. Nearer the poles, set by the sun's angle, they don't: at 52° with 18°, **fajr can be 10 to nearly 30 minutes late at worst,** by the longitude, and over 3 minutes late on some 20 days a year. **On a day when the calendar changes its summer rule** (the angle, then a seventh of the night) **it can be over 2 h 30 late.** Hours that follow the lunar months move too. So the answer carries the calendar's **year**, the screens say it once that year is over, and Settings asks for the new calendar from December on. A 29 February the file doesn't have takes the earlier fajr and the later maghrib of the days around it.
6. **A calculation only checks.** One that stands in for a calendar is a later item, in a new version of the answer that older devices refuse: it says "calculated" and never announces the hour of iftar.
7. **Storage:** `/var/lib/salon/<instance>/prayer-times/`, in the companion's own state folder (folder 0700, files 0600).
   - Kept: the hours, year, time zone, place and import dates. Not the file. An unconfirmed import is in memory only, for 30 minutes.
   - **One step back:** the calendar before the last import can be put back, and a removed one for 30 days; Settings can read which, and until when. **Deleting for good is a separate, explicit request;** a second plain removal changes nothing. Two imports in a row leave only the first to go back to: the person keeps the file.
   - Production and staging each have their own; a promote copies nothing. **An agent never puts a real calendar on staging.**
   - It is in the nightly backup, with the whole container: a deleted calendar stays there for up to three months.
8. **The route:** `GET /api/v1/prayer-times` answers 35 days from yesterday, under 8 KB, version 1, each hour with its UTC offset. 204 means off. It never holds the place or the time zone's name.
9. **What having no login means.** Anyone on the LAN or the tailnet can **read** the hours, and **the hours alone are enough to find the place.** They can also replace the calendar, or remove it for good: the checks stop a broken file, not a wilful one. Accepted for a household: Settings shows the import's date, and the file can be imported again.
10. **Limits:** 64 KB a file, 30 imports an hour per address, one unconfirmed import at a time.
11. **Logs:** the adapter, the outcome, a reason's code, counts. Never an hour, a day, the place or the time zone. The hours stay out of reports, fixtures and screenshots too.
12. **The adhkar's texts** (07 §6.1.1 row 5, not in `PRAY-01`):
    - **Verses:** the **Tanzil Project** (tanzil.net, licence page read on 2026-12-23: CC BY 3.0, verbatim copies only, the source named, a link, its notice kept).
    - **Adhkar:** a printed Arabic collection that may be copied unmodified; proposed, *Hisn al-Muslim* by Sa'id al-Qahtani. **UNVERIFIED:** its terms, which the pages read on 2026-12-23 don't state. Row 5 first records them from the printed edition, or takes another collection.
    - **A program copies them,** compares two digital copies character by character, and stops on any difference. Nobody and no agent types, completes, corrects or translates one. Then **a person compares each card with the printed edition.**
    - The approved file's SHA-256 goes into the repository (it shows no text), and the companion serves only a file that matches. Only root can write it: **no route can change a text.**

## Rules for every device
- **An hour is shown as written in the answer,** never converted to the device's time zone; a device in another offset says so.
- **The time left counts from the instant.** No countdown and no "now" when the device's and the server's clocks differ by over 2 minutes, or were never compared: nothing proves which is right.
- **Once the calendar's year is over, the hours come with it** ("calendar of 2027"), and also on days before it begins.
- **204 deletes the kept answer.** A page left open asks again each day. An answer the device refuses, such as a later version, counts as no answer.
- **Server off:** the kept answer until its days run out, then nothing: no guess. No companion (404, 502) and nothing kept: the option doesn't appear, as in ADR-0012 §11.

## What the later items add
- **Home's line** (row 2): the first days of Ramadan and Eid, expected, then confirmed by the household, as a new field. Expected days come from Node's calendar `islamic-umalqura`, never `islamic`: they put Ramadan 2027 on 8 and on 7 February.
- **The player's notice** (row 3): its three choices, kept by each device.
- **The adhkar** (row 5): a route of their own for §12's file. The hours give morning and evening.

## Consequences
- **Positive:** no outside service; a month without the server; the usual wrong files are refused.
- **Negative:** somebody fetches a file and compares up to 14 days for each calendar. A fajr column 25 minutes late passes: only that comparison finds it. Places beyond 61° of latitude are refused: the checks don't hold there.
- Production needs the companion first (07 §6.1.1).
- **On acceptance,** one docs PR brings ADR-0010 §2, 03 §3.4.8 and §7.5, 06 §3.3 and 07 §6.1.1 in line (row 1 becomes `PRAY-01`, the server, and `PRAY-01b`, the Settings screen).

## What the owner gives or decides

| # | Question | Recommended |
|---|---|---|
| 1 | Accept this ADR, with the upload through Settings (§2, §9) | Yes |
| 2 | A sample of the app's file, from anyone who can save one, seen outside the repository | Start without it, on Salon's CSV; its adapter is a small PR later |
| 3 | The file's terms: read its notice, or ask its publisher | One private copy per installation, never passed on. If they say no: a calendar that allows it |
| 4 | The printed edition, and who compares the cards | *Hisn al-Muslim*; a fluent reader who didn't run the program |

## Alternatives considered
- **Calling or reading the app's service:** its notice refuses it (OD-21).
- **Copying the file onto the server by hand:** closed to the LAN, but root in the container for each calendar (AGENTS.md rule 14).
- **A PIN on the import:** the companion's first login, and the hours would still be readable.
- **The place left optional:** it hides nothing (§9), and an hour's error would pass.
- **Calculated hours only:** no file, but early at maghrib.
- **`adhan` (adhan-js, MIT) for the check:** two numbers a day don't need a package. It is the candidate for §6's later item.
- **The texts in the repository, or uploaded:** OD-21 refuses the first; the second lets anyone on the LAN change one.
- **Out of the backup:** a change to the host's backup job, for a file without secrets.

## Amendments
| Date | Change | Reference |
|---|---|---|
