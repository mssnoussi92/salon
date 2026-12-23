# PRAY-01: Prayer times, the server's part: import a calendar, check it, keep it, serve it

| | |
|---|---|
| Release / milestone | 07 §6 step 2, §6.1.1 row 1 (its server half; the Settings screen is `PRAY-01b`) |
| Priority, size | C (an option, off by default); M |
| Lane, author | L4 Companion; BE-1 or BE-2, with one listed edit in L1 |
| Reviewer | A different agent; the TL also reviews (a new route that writes, the first files the companion stores, a new dependency) |
| Design PR first? | no: ADR-0022 fixes the design. A contract PR comes first (§3) |
| Brief written by, date | TL, 2026-12-23, from ADR-0022, OD-21, OD-22; review: PO |
| Status | Draft: Ready once ADR-0022 is accepted and the contract PR is merged |

## 1. Goal
The companion takes a yearly calendar as text, refuses what it doesn't understand, shows sample days, keeps the calendar once a person confirms, and serves ready-made hours. No screen uses it yet. The option stays off until an installation imports a calendar.

## 2. Acceptance criteria
- **07 §6.1.1 row 1:** "the companion imports a mosque's yearly calendar from a file, checks it (order, jumps, clock changes, maghrib against the sun) and shows sample days to confirm. A calculation only checks it, or stands in for it with the word 'calculated'" (standing in: §10)
- **OD-21:** "the mosque and the city are settings on the home server. They are never in the repository, a build, a log, a fixture or a report."
- **A1** No calendar: `GET` answers 204, and `features.prayerTimes` is `true`.
- **A2** A refused file changes nothing: the calendar in use is served as before, and each problem has its code and line.
- **A3** Nothing is on disk before `confirm`. After it, the hours are served, also after a restart.
- **A4** A calendar made for one year gives the right hours on every day of the next, around both clock changes too.
- **A5** No log line and no refusal holds an hour, a day's hours, the label, the place, the time zone or a piece of the file.

## 3. Contracts and types
**Contract PR first (TL; proposed `CORE-01d`),** `core/ports/companion.ts` with its schemas; ADR-0022 is its ADR. `features.prayerTimes` is optional in the type and the schema, so a page still reads an older server.
```ts
interface PrayerDay {                 // hours as '2027-03-01T05:12-05:00'
  readonly date: string;              // '2027-03-01'
  readonly fajr: string; readonly shuruq?: string; readonly dhuhr: string;
  readonly asr: string; readonly maghrib: string; readonly isha: string;
}
interface PrayerTimes {
  readonly v: 1; readonly source: 'calendar' | 'calculated';
  readonly importedAt: number;        // epoch ms
  readonly hasPrevious: boolean; readonly label?: string;
  readonly days: readonly PrayerDay[];   // 35, from yesterday in the calendar's time zone
}
interface PrayerImport {
  readonly v: 1; readonly text: string;
  readonly timeZone: string;          // IANA; the phone proposes its own
  readonly place?: { readonly lat: number; readonly lon: number };   // rounded to 0.1 on arrival
  readonly label?: string;            // at most 40 characters
}
interface PrayerImportReview {
  readonly draftId: string; readonly expiresAt: number; readonly sunChecked: boolean;
  readonly samples: readonly { readonly day: PrayerDay; readonly why: readonly SampleReason[] }[];
}
```
`SampleReason`: `today`, `tomorrow`, `solstice`, `clock-change`, `ramadan-expected`, `eid-expected`, `jump`, `near-sunset`, `late-maghrib`, `leap-day`.

| Under `/api/v1/prayer-times` | Answer |
|---|---|
| `GET` (the module's root) | 200 `PrayerTimes`, `ETag`, `Cache-Control: private, no-cache` (instead of the app's `no-store`); 304; 204 when off |
| `POST /import` (64 KB; 10 an hour per address) | 200 `PrayerImportReview`; 422 `{ error: 'calendar-refused', problems }`, at most 20 `{ code, line?, day?, column? }`; 400, 413, 429 as elsewhere |
| `POST /confirm` `{ draftId }` | 204; 404 `unknown-draft` (ended, replaced, or a restart) |
| `POST /previous` `{}` | 204, the two calendars change places; 404 `no-previous` |
| `POST /remove` `{}` | 204: both files and the draft are gone, the option is off |

`POST` only: `HttpRequest` has no `DELETE`. One draft per instance, in memory, 30 minutes; a new import replaces it. `draftId` is 128 random bits.

**The pipeline,** in this order; the first step that finds a problem ends it:
1. **Adapter.** `interface CalendarAdapter { id; matches(text): boolean; read(text): Rows | Problems }`. The first, `salon-csv`: the header `month,day,fajr,shuruq,dhuhr,asr,maghrib,isha` exactly (`shuruq` may be absent), comma or semicolon, `H:MM` or `HH:MM`, digits 0 to 9; a BOM, CRLF and empty last lines are fine. Else `unknown-format`, `bad-line`, `bad-day`, `bad-hour`.
2. **Days.** 366, each once: `day-missing`, `day-twice`. Only 29 February missing: it takes the 28th's hours.
3. **Order.** fajr < shuruq < dhuhr < asr < maghrib < isha; an isha before 03:00 counts as after midnight: `order`.
4. **Clock changes.** The time zone has none this year, or two of 60 minutes (else `zone-not-supported`). In the file, a change is a day whose dhuhr moves by 57 to 63 minutes and whose other hours move the same way: `clock-change-missing`, `clock-change-unexpected`, `clock-change-far` (over 7 days from this year's). Then summer days lose their hour: rows are kept in **standard time.**
5. **Jumps,** the 31 December to 1 January included: over 3 minutes for dhuhr, 5 for shuruq, asr and maghrib, 30 for fajr and isha is a sample day; over 20 such days, `too-many-jumps`.
6. **The sun,** with a place: each day's maghrib against `adhan`'s sunset. Over 3 minutes before: `before-sunset`. Any time before, or over 10 minutes after: a sample day.

**Serving:** instant = the date at 00:00 UTC + the row's minutes − the zone's standard offset that year; then written with the zone's offset at that instant. Expected days: `Intl` with `islamic-umalqura`, never `islamic`.

**On disk,** `<SALON_STATE_DIR>/prayer-times/` (0700): `calendar.json`, `previous.json` (0600), `{ v: 1, adapter, importedAt, confirmedAt, timeZone, place?, label?, rows }`. Written to a temporary file, synced, renamed. At start: `calendar.json`, else `previous.json`, else off; a file that fails its schema is skipped, with one log line.

## 4. Doc sections that apply
ADR-0022 (all but §12); ADR-0010 §3, §4 (guards, logs); [the companion's README](../../server/companion/README.md) ("Adding a module"); 06 §3.5 (the unit: `StateDirectory`, `UMask=0077`).

## 5. Files and lane
- **May write:** `server/companion/**`. New: `src/modules/prayer-times/{module,calendar,clock,sun,store,salon-csv}.ts` with tests. Edits: `src/config.ts` (`SALON_STATE_DIR`, an absolute path, required; both env files on the server have it), `src/{errors,limits,log}.ts`, `src/modules/{index,module}.ts`, `dev/dev.ts` (a temporary folder), `README.md` (routes, the CSV, what each code means in plain words).
- **Listed edits (L1):** `tools/check-companion-build.ts` (the new variable); the catalog, the lockfile and `toolchain-lock.md` for `adhan`.
- **Must not touch:** `core/**` (the contract PR does), `packages/ui`, `apps/web`, `infra/**`.

## 6. Dependencies
ADR-0022 accepted; the contract PR; `CMP-01` (Done). `adhan` 4.4.6 (MIT, 2026-08-31, no dependency): the newest release at least 14 days old on the day it is pinned; the TL signs.

## 7. Test plan
- **Invented data only,** made by a function in the tests: hours calculated for a point in the open ocean, moved by a few minutes; the zones `EST5EDT` and `Etc/GMT+3`, which name no town. No file that anybody publishes, whole or in part.
- **Unit:** each adapter error; each check at its limit and one minute past; both hemispheres' order of changes; isha after midnight; a calendar of one year served on every day of the next two (A4); 29 February; the expected days of 2027 (8 February, 9 March).
- **`inject()`:** every row of the table; the 11th import; 64 KB and one byte more; a draft that ends, is replaced, or is confirmed twice; `ETag` and 304; the guards still first.
- **Disk:** modes; a write cut between its two renames; a damaged file; a restart. **Log (A5):** an accepted and a refused import with a label and a place, then none of it in any line.
- **On staging:** an invented calendar, imported with `curl`, confirmed, removed.

## 8. Budgets
The answer under 8 KB; an import checked in under 200 ms on the laptop; under 1 MB of memory (ADR-0011 §6's idle limit holds). Web budgets: not affected.

## 9. Privacy and safety notes
Rules 1, 2, 12 and 14. The hours alone tell the place, so they are treated like it: never in a log, a fixture, a PR or a screenshot. `text`, `label`, `place`, `timeZone` and `rows` join `NEVER_LOGGED`. No outbound request, no new host. No text of a prayer or a verse, in any file.

## 10. Out of scope
The Settings screen and the device's client (`PRAY-01b`); a calculation that stands in for a calendar; confirming Ramadan or Eid; Home's line, the notice, the adhkar; the app's own format; an iqama or Friday column.

## 11. Open points
- **UNVERIFIED:** the app's file format and its terms (the owner, ADR-0022 questions 2 and 3); the limits of steps 5 and 6 on a real calendar. They come from a calculation up to 60° of latitude (2026-12-23): from one day to the next at most 0.5 minutes for noon, 3.1 for sunrise and sunset, 2.3 for asr, 26 for fajr and isha.
- **UNVERIFIED:** the companion writing in its state folder under the unit's sandboxing on CT 110; nothing has written there yet.
