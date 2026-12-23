# PRAY-01: Prayer times, the server's part: import a calendar, check it, keep it, serve it

| | |
|---|---|
| Release / milestone | 07 §6 step 2, §6.1.1 row 1 (its server half; the Settings screen is `PRAY-01b`) |
| Priority, size | C (an option, off by default); M |
| Lane, author | L4 Companion; BE-1 or BE-2, with one listed edit in L1 |
| Reviewer | A different agent; the TL also reviews (a route that writes, the first files the companion stores) |
| Design PR first? | no: ADR-0022 fixes the design. A contract PR comes first (§3) |
| Brief written by, date | TL, 2026-12-23, from ADR-0022, OD-21, OD-22 and the reviews of #88; review: PO |
| Status | Draft: Ready once ADR-0022 is accepted and the contract PR is merged |

## 1. Goal
The companion takes a yearly calendar as text, refuses what it doesn't understand, shows sample days, keeps the calendar once a person confirms, and serves ready-made hours. No screen uses it yet. The option stays off until an installation imports a calendar.

## 2. Acceptance criteria
- **07 §6.1.1 row 1:** "the companion imports a mosque's yearly calendar from a file, checks it (order, jumps, clock changes, maghrib against the sun) and shows sample days to confirm. A calculation only checks it, or stands in for it with the word 'calculated'" (standing in: §10)
- **OD-21:** "the mosque and the city are settings on the home server. They are never in the repository, a build, a log, a fixture or a report."
- **A1** No calendar: `GET` answers 204, and `features.prayerTimes` is `true`.
- **A2** A refused file changes nothing: the calendar in use is served as before, and each problem has its code and, when it has one, its line.
- **A3** Nothing is on disk before `confirm`. After it, the hours are served, also after a restart.
- **A4** In the calendar's year, every hour served is the file's own (but for a clock change the file has a day off). In the four years after it, shuruq, dhuhr, asr and maghrib are within 3 minutes up to 61° of latitude, and fajr and isha up to 48° with an angle of 18° or less, around the clock changes too.
- **A5** No log line and no refusal holds an hour, the place, the time zone or a piece of the file.

## 3. Contracts and types
**Contract PR first (TL; proposed `CORE-01d`),** `core/ports/companion.ts` with its schemas; ADR-0022 is its ADR. `features.prayerTimes` is optional in the type and the schema, so a page still reads an older server.
```ts
interface PrayerDay {                 // hours as '2027-03-01T05:12-05:00'
  readonly date: string;              // '2027-03-01'
  readonly fajr: string; readonly shuruq?: string; readonly dhuhr: string;
  readonly asr: string; readonly maghrib: string; readonly isha: string;
}
interface PrayerTimes {
  readonly v: 1; readonly source: 'calendar';   // any other value is refused by the schema
  readonly year: number;              // the calendar's
  readonly importedAt: number;        // epoch ms
  readonly days: readonly PrayerDay[];   // 35, from yesterday in the calendar's time zone
}
interface PrayerImport {              // every field is required
  readonly v: 1; readonly text: string; readonly year: number; readonly timeZone: string;   // IANA name
  readonly place: { readonly lat: number; readonly lon: number };   // rounded to 0.1 on arrival
}
interface PrayerPrevious {            // the one calendar that can be put back
  readonly v: 1; readonly year: number; readonly importedAt: number;
  readonly until?: number;            // a removed one: when it is deleted
}
interface PrayerRemove { readonly forGood?: true }   // any other value: 400
interface PrayerImportReview {
  readonly draftId: string; readonly expiresAt: number; readonly year: number;
  readonly timeZone: string; readonly timeThere: string;   // now, written like an hour above
  readonly samples: readonly { readonly day: PrayerDay;
    readonly why: readonly { readonly reason: SampleReason; readonly count?: number }[] }[];
}
```
`SampleReason`: `today`, `tomorrow` (when they are in that year), `solstice`, `clock-change`, `ramadan-expected`, `eid-expected`, and, for the worst day only with the `count` of such days, `jump`, `before-sunset`, `late-maghrib`. The days are the calendar's year's, with the hours Salon will show.

| Under `/api/v1/prayer-times` | Answer |
|---|---|
| `GET` (the module's root) | 200 `PrayerTimes`; 204 when off. The app's `no-store` stays |
| `POST /import` (64 KB; 30 an hour per address) | 200 `PrayerImportReview`; 422 `{ error: 'calendar-refused', problems }`, at most 20 `{ code, line?, day?, column? }`; 400, 413, 429 as elsewhere |
| `POST /confirm` `{ draftId }` | 204; 404 `unknown-draft` (ended, replaced, or a restart) |
| `GET /previous` | 200 `PrayerPrevious`, also while the option is off; 404 `no-previous` |
| `POST /previous` `{}` | 204: the two calendars change places, or the removed one comes back (its `removedAt` is cleared); 404 `no-previous` |
| `POST /remove` `{}` | 204: the option is off, the draft is gone, and the calendar becomes the previous one for 30 days. When the option is already off, it changes nothing: neither what is kept nor its 30 days |
| `POST /remove` `{ "forGood": true }` | 204: the option is off, and the calendar, the previous one and the draft are deleted at once, whatever the state was |

`POST` only: `HttpRequest` has no `DELETE`. One draft per instance, in memory, 30 minutes; a new import replaces it. `draftId` is 128 random bits.

**The pipeline,** in this order; the first step that finds a problem ends it:
1. **What came with the file.** The year is last year, this one or the next: `bad-year`. The zone is a name `Intl` knows: an unknown one throws `RangeError`, caught as `zone-unknown`, and so is a bare offset such as `+01:00`, which `Intl` accepts. That year it has no clock change, or two of 60 minutes: `zone-not-supported`. The place is within 61° of the equator: `place-not-supported`.
2. **Adapter.** `interface CalendarAdapter { id; matches(text): boolean; read(text): Rows | Problems }`. The first, `salon-csv`: the header `month,day,fajr,shuruq,dhuhr,asr,maghrib,isha` exactly (`shuruq` may be absent), comma or semicolon, `H:MM` or `HH:MM`, digits 0 to 9; a BOM, CRLF and empty last lines are fine. Else `unknown-format`, `bad-line`, `bad-day`, `bad-hour`.
3. **Days.** Each day of that year once: `day-missing`, `day-twice`. A 29 February is accepted in a common year too.
4. **Order.** fajr < shuruq < dhuhr < asr < maghrib < isha; an isha before 03:00 counts as after midnight: `order`.
5. **Clock changes.** In the file, a change is a day whose dhuhr moves by 57 to 63 minutes and whose other hours move the same way: `clock-change-missing`, `clock-change-unexpected`, `clock-change-far` (over a day from the zone's date that year). Then each row becomes **minutes from 00:00 UTC of its date** (negative, or over 1,440, in far zones), with the offset in force by the file's own change dates. A common year's file without a 29 February gets one here: the 28th's row, with the earlier fajr and the later maghrib of 28 February and 1 March.
6. **Jumps,** 31 December to 1 January included. Over 10 minutes for dhuhr, shuruq, asr or maghrib: `jump`. Over 5 for these, or over 30 for fajr or isha: the sample `jump`; over 20 such days: `too-many-jumps`.
7. **The sun,** each day, against the calculated sunset and sunrise. Maghrib over 3 minutes before: `maghrib-early`; over 25 after: `maghrib-late`. Fajr under 40 minutes before sunrise: `fajr-late`. Maghrib before by less, or over 10 minutes after: the samples `before-sunset`, `late-maghrib`.

**The formula** (`sun.ts`, about 15 lines, its source cited in the file): the equations of NOAA's solar calculator, after Meeus, *Astronomical Algorithms* ([calculation details](https://gml.noaa.gov/grad/solcalc/calcdetails.html), read on 2026-12-23: within a minute up to 72° of latitude; 0.833° at sunrise and sunset), taken at the hour of the event, not at noon. **Not** NOAA's shorter "General Solar Position Calculations": it ignores the leap-year cycle, and in a model it was up to 5 minutes off at 61°, more than the limit it would check.

**Serving:** instant = the date at 00:00 UTC + the row's minutes, written with the zone's offset at that instant, from one function `offsetAt(zone, instant)` that the tests replace. Expected days: `Intl` with `islamic-umalqura`, never `islamic`.

**On disk,** `<SALON_STATE_DIR>/prayer-times/` (0700): `calendar.json`, `previous.json` (0600), `{ v: 1, adapter, year, timeZone, place, importedAt, confirmedAt, removedAt?, rows }`. Written to a temporary file, synced, renamed. At start: `calendar.json`; if it is missing or damaged, `previous.json` unless it has `removedAt`; else off. A file that fails its schema is skipped, with one log line. The 30 days are checked at start and once a day.

## 4. Doc sections that apply
ADR-0022 (all but §12); ADR-0010 §3, §4 (guards, logs); [the companion's README](../../server/companion/README.md) ("Adding a module"); 06 §3.5 (the unit: `StateDirectory`, `UMask=0077`).

## 5. Files and lane
- **May write:** `server/companion/**`. New: `src/modules/prayer-times/{module,calendar,clock,sun,store,salon-csv}.ts` with tests. Edits: `src/config.ts` (`SALON_STATE_DIR`, an absolute path, required; both env files on the server have it), `src/errors.ts` (`ErrorBody` gains `problems`; the codes `calendar-refused`, `unknown-draft`, `no-previous`), `src/{limits,log}.ts`, `src/modules/{index,module}.ts`, `dev/dev.ts` (a temporary folder), `README.md` (routes, the CSV, what each code means in plain words).
- **Listed edit (L1):** `tools/check-companion-build.ts` (the new variable).
- **Must not touch:** `core/**` (the contract PR does), `packages/ui`, `apps/web`, `infra/**`.

## 6. Dependencies
ADR-0022 accepted; the contract PR; `CMP-01` (Done). No new package.

## 7. Test plan
- **Invented data only,** made by a function in the tests: hours calculated for a point in the open ocean, moved by a few minutes; the zones `EST5EDT` and `Etc/GMT+3`, which name no town. No file that anybody publishes, whole or in part.
- **The formula:** against sunrises and sunsets of the source's own calculator, to the minute, at the equator, 45° and 61°, in all four seasons, three years apart.
- **Unit:** each adapter error; each check at its limit and one minute past; a zone an hour off, both ways, and half an hour west; a fajr column that holds the sunrise; two months swapped; both hemispheres' order of changes; isha after midnight; A4 on every day of five years: all six hours at 48° with an angle of 18°, the other four at 52° and 61° (no limit there for fajr and isha: §11); a zone that stops changing its clocks (with `offsetAt` replaced); 29 February; the expected days of 2027 (8 February, 9 March).
- **`inject()`:** every row of the table; the 31st import; 64 KB and one byte more; a draft that ends, is replaced, or is confirmed twice; an unknown zone answers 422, never 500; the guards still first.
- **Disk:** modes; a write cut between its two renames; a damaged file; a restart; a removed calendar put back on day 29 and still there on day 31; one left alone, gone on day 31; a second plain `remove` changes neither file nor date; `forGood` leaves no file, with the option on and off. **Log (A5):** an accepted and a refused import, then none of it in any line.
- **On staging:** first `GET` must answer 204 and `health` count no kept calendar (`counts.prayerCalendars`, new); **else stop, and touch nothing.** Then an invented calendar, imported with `curl`, confirmed, removed, then removed with `forGood`, and the same two answers again: nothing is left. An agent never puts a real calendar there.

## 8. Budgets
The answer under 8 KB; an import checked in under 200 ms on the laptop; under 1 MB of memory (ADR-0011 §6's idle limit holds). Web budgets: not affected.

## 9. Privacy and safety notes
Rules 1, 2, 12 and 14. The hours alone tell the place, so they are treated like it: never in a log, a fixture, a PR or a screenshot. `text`, `place`, `timeZone`, `timeThere`, `rows` and `samples` join `NEVER_LOGGED`. No outbound request, no new host. No text of a prayer or a verse, in any file.

## 10. Out of scope
The Settings screen and the device's client (`PRAY-01b`; the rules for every device are in ADR-0022); a calculation that stands in for a calendar; confirming Ramadan or Eid; Home's line, the notice, the adhkar; the app's own format; a name for the calendar; an iqama or Friday column.

## 11. Open points
- **UNVERIFIED:** the app's file format and its terms (the owner, ADR-0022 questions 2 and 3); the limits of steps 6 and 7 on a real calendar. Calculated for 2027 up to 61° (2026-12-23): from one day to the next at most 0.5 minutes for noon, 3.2 for sunrise and sunset, 2.3 for asr; fajr at least 40 minutes before sunrise, also where it is set at a seventh of the night. Over the four years after, at 52° with an 18° angle, the latest fajr is 9 to 21 minutes late by the longitude, 13 to 25 where nights without that twilight take the middle of the night (27 in the reviewer's model), and 171 on a day when the calendar goes from the angle to a seventh of the night. Two swapped months can pass step 6 within 5° of the equator only; what then passes step 7 has a maghrib at most 3 minutes early, and shows as `before-sunset`.
- **UNVERIFIED:** the companion writing in its state folder under the unit's sandboxing; nothing has written there yet.
