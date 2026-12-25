// AND-00 (never merged): from the app's report and the TV script's samples to the brief's table.
// Pure functions: measure.ts reads the files and prints.

export interface ReportLine {
  readonly t: number;
  readonly token: string;
  readonly step: string;
  readonly what: string;
  readonly [field: string]: unknown;
}

/** A block of samples.txt: `@ <token> <kind> <time or words>` and the raw lines under it. */
export interface Sample {
  readonly token: string;
  readonly kind: string;
  readonly rest: string;
  readonly lines: readonly string[];
}

export interface Row {
  readonly row: string;
  readonly what: string;
  readonly value: string;
  readonly limit: string;
  /** null: recorded, no limit. */
  readonly ok: boolean | null;
}

/** The same line twice is one line: a log reader that was started again reads a little back. */
export function parseReport(text: string): ReportLine[] {
  const lines: ReportLine[] = [];
  for (const line of new Set(text.split('\n'))) {
    // The last line may be cut: the TV was switched off while it was written.
    try {
      if (line !== '') lines.push(JSON.parse(line) as ReportLine);
    } catch {
      continue;
    }
  }
  return lines;
}

export function parseSamples(text: string): Sample[] {
  const samples: { token: string; kind: string; rest: string; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    const head = /^@ (\S+) (\S+) ?(.*)$/.exec(line);
    if (head !== null) {
      samples.push({ token: head[1] ?? '', kind: head[2] ?? '', rest: head[3] ?? '', lines: [] });
    } else if (line.trim() !== '') samples.at(-1)?.lines.push(line);
  }
  return samples;
}

/** Nearest rank: P90 of 100 moves is the 90th smallest. */
export function percentile(values: readonly number[], share: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? null;
}

const NONE = BigInt(0);
const NEVER = BigInt('9223372036854775807');

export interface Presented {
  /** Frames that reached the screen, and frames that should have in the time that was read. */
  readonly shown: number;
  readonly expected: number;
  /** Seconds between two readings that don't overlap: not read, never counted as lost. */
  readonly notRead: number;
  readonly readings: number;
}

/**
 * `dumpsys SurfaceFlinger --latency` keeps the last 128 frames of a layer: the readings are merged
 * by the time each frame was shown (its second column, ns).
 */
export function presentedFrames(readings: readonly (readonly string[])[], fps: number): Presented {
  let shown = 0;
  let expected = 0;
  let notRead = 0;
  let used = 0;
  let piece: bigint[] = [];
  const close = (): void => {
    const [first, last] = [piece[0], piece.at(-1)];
    if (first !== undefined && last !== undefined && piece.length > 1) {
      shown += piece.length;
      expected += Math.max(piece.length, Math.round((Number(last - first) / 1e9) * fps) + 1);
    }
    piece = [];
  };
  for (const lines of readings) {
    const times = lines
      .map((line) => line.trim().split(/\s+/))
      .filter((columns) => columns.length === 3)
      .map((columns) => BigInt(columns[1] ?? '0'))
      .filter((time) => time > NONE && time < NEVER)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const [first] = times;
    if (first === undefined) continue;
    used += 1;
    const last = piece.at(-1);
    if (last !== undefined && first > last) {
      notRead += Number(first - last) / 1e9;
      close();
    }
    const from = piece.at(-1);
    piece.push(...times.filter((time) => from === undefined || time > from));
  }
  close();
  return { shown, expected, notRead, readings: used };
}

/** The film's own rhythm (media.sh). */
const FPS = 50;

/**
 * How much of the film was played: the decoder has seen each of its frames, dropped or shown. A
 * picture that stops, or waits for its data, drops nothing: without this it would look perfect.
 */
function played(line: ReportLine | undefined): number | null {
  const seconds = number(line?.seconds);
  const seen = (number(line?.dropped) ?? 0) + (number(line?.shown) ?? 0);
  return seconds === null || seconds === 0 ? null : Math.min(1, seen / (FPS * seconds));
}
const whole = (line: ReportLine | undefined, least = 0.9): boolean => (played(line) ?? 0) >= least;
/** Rounded down, so that 97.96 never reads as 98. */
const share = (line: ReportLine | undefined, least = 0.9): string => {
  const percent = String(Math.floor(1000 * (played(line) ?? 0)) / 10);
  return whole(line, least)
    ? `; ${percent} % of the film played`
    : `; ONLY ${percent} % OF THE FILM WAS PLAYED`;
};
/** Frames dropped by the decoder, per 1,000 that it was given. */
function lostOf(line: ReportLine | undefined): number | null {
  const [dropped, shown] = [number(line?.dropped), number(line?.shown)];
  return dropped === null || shown === null || dropped + shown === 0
    ? null
    : (1000 * dropped) / (dropped + shown);
}
/** The 2 hours: 2.4 minutes may be missing, no more. */
const LONG_SHARE = 0.98;
/**
 * The share of a run that may go without a reading of its frames: 15 s of 5 minutes. On a 60 Hz
 * screen, if every reading is apart from the next, about half of the lost frames that stand alone are
 * missed; a few gaps change little (simulated: within about 12 % of the truth).
 */
const UNREAD = 0.05;

/** KB of one `dumpsys meminfo`: TOTAL counts the swapped pages already when they are PSS. */
export function memoryOf(lines: readonly string[]): number | null {
  let total: number | null = null;
  let swap = 0;
  for (const line of lines) {
    const pss = /TOTAL(?: PSS)?:\s+([\d,]+)/.exec(line) ?? /^\s*TOTAL\s+([\d,]+)/.exec(line);
    if (pss !== null && total === null) total = Number((pss[1] ?? '').replaceAll(',', ''));
    const raw = /TOTAL SWAP \(KB\):\s+([\d,]+)/.exec(line);
    if (raw !== null) swap = Number((raw[1] ?? '').replaceAll(',', ''));
  }
  return total === null ? null : total + swap;
}

/**
 * A memory sample: the app, plus the page's renderer when it is a process of its own. One of them
 * without an answer makes the whole sample worthless: half a sum would look like good news.
 */
export function memorySample(sample: Sample): number | null {
  const processes: string[][] = [];
  for (const line of sample.lines) {
    if (line.startsWith('pid ')) processes.push([]);
    else processes.at(-1)?.push(line);
  }
  const totals = processes.map(memoryOf);
  let sum = 0;
  for (const kb of totals) {
    if (kb === null) return null;
    sum += kb;
  }
  return totals.length === 0 ? null : sum;
}

/** How the video's layer was shown: DEVICE (its own plane) or CLIENT (redrawn by the GPU). */
export function layerKinds(sample: Sample): string[] {
  const kinds: string[] = [];
  let mine = false;
  for (const line of sample.lines) {
    if (line.includes('SurfaceView')) mine = !/background/i.test(line);
    const kind = /\b(DEVICE|CLIENT|SIDEBAND|SOLID_COLOR)\b/.exec(line)?.[1];
    if (kind !== undefined) {
      if (mine) kinds.push(kind);
      mine = false;
    }
  }
  return kinds;
}

const number = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const words = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** `83.0.4103.106` → `83`. */
export const major = (version: string | null): string | null => version?.split('.')[0] ?? null;

/** Row 1: from the key to the frame that shows the focus. */
function focusRow(label: string, moves: readonly ReportLine[]): Row {
  const all = moves.map((line) => number(line.ms));
  const ms = all.filter((value) => value !== null);
  const p50 = percentile(ms, 0.5);
  const p90 = percentile(ms, 0.9);
  const missed = all.length - ms.length;
  return {
    row: '1',
    what: `Focus: ${label}`,
    value:
      p50 === null
        ? 'not measured'
        : `P50 ${String(p50)} ms, P90 ${String(p90)} ms, ${String(ms.length)} moves${missed > 0 ? `, ${String(missed)} never shown` : ''}`,
    limit: 'P50 ≤ 100, P90 ≤ 150 ms',
    ok: p50 === null || p90 === null ? null : p50 <= 100 && p90 <= 150 && missed === 0,
  };
}

/** How smooth a held arrow is: its pictures a second, and the longest wait for one (parts 4 and 5). */
function smooth(holds: readonly ReportLine[]): string {
  const all = holds.map((line) => number(line.pictures)).filter((count) => count !== null);
  const waits = holds.map((line) => number(line.gap)).filter((ms) => ms !== null);
  if (all.length === 0) return '';
  // 100 keys, one every 50 ms.
  const each = (percentile(all, 0.5) ?? 0) / 4.95;
  return `; ${each.toFixed(1)} pictures a second, ${String(Math.max(0, ...waits))} ms at most between two`;
}

/** Row 1b. `soon`: the rows moved 100 ms after the last repeat (from the app of part 3 on). */
function heldRow(label: string, holds: readonly ReportLine[], late = ''): Row {
  const ms = percentile(
    holds.map((line) => number(line.ms) ?? Infinity),
    0.5,
  );
  const moved = holds.map((line) => number(line.rows) ?? 0);
  const soon = holds.map((line) => number(line.soon)).filter((value) => value !== null);
  const then = soon.length === 0 ? '' : `; 100 ms after it: ${soon.join(', ')}`;
  return {
    row: '1b',
    what: `Arrow held: ${label}`,
    value:
      ms === null
        ? 'not measured'
        : `${String(ms)} ms after the last repeat (median); rows moved: ${moved.join(', ')}${then}${smooth(holds)}${late}`,
    limit: '≤ 100 ms, 100 rows each time',
    ok: ms === null ? null : ms <= 100 && late === '' && moved.every((count) => count >= 100),
  };
}

/** The highest of a run's memory samples, in MB. */
function highestMb(samples: readonly Sample[]): { mb: number; readings: number } | null {
  const totals = samples.map(memorySample).filter((kb) => kb !== null);
  return totals.length === 0
    ? null
    : { mb: Math.round(Math.max(...totals) / 1024), readings: totals.length };
}

type Screen = 'list' | 'wall';
/** What a part showed: on which screens without the video, on which over it, and for 5 minutes or not. */
interface Shown {
  readonly kind: string;
  readonly label: string;
  readonly idle: readonly Screen[];
  readonly film: readonly Screen[];
  readonly long: boolean;
}
const BOTH = ['list', 'wall'] as const;
const PART3: readonly Shown[] = [
  { kind: 'page', label: "Salon's page", idle: ['wall'], film: ['wall'], long: false },
  { kind: 'light', label: "Salon's page, lighter look", idle: BOTH, film: BOTH, long: true },
  { kind: 'bare', label: 'bare page', idle: BOTH, film: BOTH, long: true },
  { kind: 'native', label: 'Compose', idle: ['wall'], film: ['wall'], long: false },
];
const PART4: readonly Shown[] = [
  { kind: 'next', label: 'rebuilt page', idle: BOTH, film: BOTH, long: true },
  { kind: 'flat', label: 'rebuilt page, flat', idle: [], film: BOTH, long: false },
  { kind: 'bare', label: 'bare page', idle: ['wall'], film: ['wall'], long: false },
  { kind: 'page', label: 'page of before', idle: ['wall'], film: ['wall'], long: false },
];
/** What the rebuilt page may take: the highest reading, on this TV (UI-21). */
const REBUILT_MB = 350;
const SCREENS = { list: '2,000 channels', wall: '5,000 films' } as const;

/** The rows of a part, or none when nothing of it was measured. */
const measured = (rows: readonly Row[]): Row[] =>
  rows.some(({ value }) => !['not measured', 'not told'].includes(value)) ? [...rows] : [];

export class Results {
  private readonly lines: readonly ReportLine[];
  private readonly samples: readonly Sample[];

  constructor(report: string, samples: string) {
    this.samples = parseSamples(samples);
    // The TV's log may still hold a former session: only the steps that this one began count.
    const begun = new Set(
      this.samples.filter((one) => one.kind === 'begin').map((one) => one.token),
    );
    this.lines = parseReport(report).filter((line) => begun.size === 0 || begun.has(line.token));
  }

  /** The last complete run of a step (its token without the time): a stopped one doesn't count. */
  token(name: string): string | null {
    const done = this.lines.filter(
      (line) =>
        line.what === 'state' && line.value === 'done' && line.token.replace(/-\d+$/, '') === name,
    );
    return done.at(-1)?.token ?? null;
  }

  of(name: string, what: string): ReportLine[] {
    const token = this.token(name);
    return token === null
      ? []
      : this.lines.filter((line) => line.token === token && line.what === what);
  }

  taken(name: string, kind: string): Sample[] {
    const token = this.token(name);
    return token === null
      ? []
      : this.samples.filter((sample) => sample.token === token && sample.kind === kind);
  }

  /** What went wrong, whatever the step: killed, failed, stopped by the person, a stray key. */
  events(): string[] {
    const events = this.samples
      .filter((sample) => ['killed', 'failed', 'stopped', 'late', 'no-time'].includes(sample.kind))
      .map((sample) => `${sample.token.replace(/-\d+$/, '')}: ${sample.kind}`);
    for (const what of [
      'error',
      'csp',
      'renderer-gone',
      'mock-gone',
      'player-error',
      'stray-key',
    ]) {
      const lines = this.lines.filter((line) => line.what === what);
      const last = lines.at(-1);
      if (last === undefined) continue;
      const why = last.value ?? last.code;
      events.push(
        `${what}: ${String(lines.length)}${why === undefined ? '' : `, the last one in ${last.token.replace(/-\d+$/, '')}: ${words(why)}`}`,
      );
    }
    return events;
  }

  /**
   * `exact`: for the owner's own folder. Without it, for the public repository: major versions
   * only, and no codec's name (it tells the chip).
   */
  rows(exact: boolean): Row[] {
    return [
      ...this.focus(),
      ...this.frames(),
      ...this.memory(),
      ...this.staying(),
      ...this.heat(),
      ...this.start(exact),
      ...this.answers(),
      ...this.facts(exact),
      ...this.person(),
    ];
  }

  private focus(): Row[] {
    const rows: Row[] = [];
    for (const kind of ['page', 'native']) {
      for (const screen of ['list', 'wall']) {
        for (const video of ['false', 'true']) {
          const name = `1-focus-${kind}-${screen}-${video}`;
          const label = `${kind === 'page' ? 'page' : 'Compose'}, ${screen === 'list' ? '2,000 channels' : '5,000 films'}${video === 'true' ? ', over the video' : ''}`;
          // The first message after the five held arrows was answered when the page had handled every
          // key: part 1's app stopped counting 700 ms after the last frame, too early for a slow page.
          const behind = (2 * (number(this.of(name, 'message')[0]?.us) ?? 0)) / 1e6;
          const late =
            behind < 0.2 ? '' : `; STILL MOVING ${behind.toFixed(1)} S AFTER THE FIVE RUNS`;
          rows.push(focusRow(label, this.of(name, 'move')));
          rows.push(heldRow(label, this.of(name, 'hold'), late));
        }
      }
    }
    const page = this.of('1-focus-page-list-false', 'message').map(
      (line) => (number(line.us) ?? 0) / 1000,
    );
    const cost = percentile(page, 0.5);
    if (cost !== null) {
      rows.push({
        row: '1',
        what: "The page's message to the app (in its figures, not in Compose's)",
        value: `${cost.toFixed(1)} ms`,
        limit: '',
        ok: null,
      });
    }
    for (const kind of ['page', 'native']) {
      const input = this.of(`1-agree-${kind}`, 'move').map((line) => number(line.ms));
      const p50 = percentile(
        input.filter((value) => value !== null),
        0.5,
      );
      if (p50 === null) continue;
      rows.push({
        row: '1',
        what: `The same with adb's own keys: ${kind === 'page' ? 'page' : 'Compose'}`,
        value: `P50 ${String(p50)} ms`,
        limit: '',
        ok: null,
      });
    }
    return rows;
  }

  private frames(): Row[] {
    const rows: Row[] = [];
    const lost: Record<string, number | null> = {};
    const unread: Record<string, number> = {};
    for (const kind of ['none', 'page', 'native']) {
      const name = `1-steady-${kind}`;
      const read = presentedFrames(
        this.taken(name, 'latency').map((sample) => sample.lines),
        FPS,
      );
      const counted = this.of(name, 'frames').at(-1);
      lost[kind] =
        read.expected < 1_000 || !whole(counted)
          ? null
          : (1000 * (read.expected - read.shown)) / read.expected;
      unread[kind] = Math.max(read.notRead, (number(counted?.seconds) ?? 0) - read.expected / FPS);
      const decoder =
        counted === undefined
          ? 'not measured'
          : `decoder: ${String(counted.dropped)} dropped of ${String((number(counted.dropped) ?? 0) + (number(counted.shown) ?? 0))}${share(counted)}`;
      const screen =
        lost[kind] === null
          ? read.expected < 1_000
            ? "the TV doesn't give --latency"
            : 'screen: not judged'
          : `screen: ${lost[kind].toFixed(1)} per 1,000 of ${String(read.expected)}, not read ${unread[kind].toFixed(0)} s`;
      rows.push({
        row: '2',
        what: `Frames lost, ${kind === 'none' ? 'video alone' : kind === 'page' ? 'page over it' : 'Compose over it'}`,
        value: counted === undefined ? decoder : `${screen}; ${decoder}`,
        limit: '',
        ok: null,
      });
    }
    for (const kind of ['page', 'native']) {
      const [with_, alone] = [lost[kind] ?? null, lost.none ?? null];
      const more = with_ === null || alone === null ? null : with_ - alone;
      // Alone the film is played whole, and under this it isn't: that is an answer.
      const under = this.of(`1-steady-${kind}`, 'frames').at(-1);
      const guilty =
        whole(this.of('1-steady-none', 'frames').at(-1)) && under !== undefined && !whole(under);
      // What wasn't read can't be called good; what was read and is bad stays bad.
      const blind = Math.max(unread[kind] ?? 0, unread.none ?? 0);
      const unsure = more !== null && more <= 1 && blind > UNREAD * (number(under?.seconds) ?? 0);
      const note = unsure
        ? ` (NOT SURE: ${blind.toFixed(0)} s weren't read)`
        : more !== null && more > 0.5 && more < 2
          ? ' (near the limit: do it again)'
          : '';
      rows.push({
        row: '2',
        what: `Lost because of the ${kind === 'page' ? 'page' : 'Compose screens'}`,
        value: guilty
          ? `the film stops under it${share(under)}`
          : more === null
            ? 'not known'
            : `${more.toFixed(1)} per 1,000 more${note}`,
        limit: '≤ 1 per 1,000 more',
        ok: guilty ? false : more === null || unsure ? null : more <= 1,
      });
    }
    const kinds = this.taken('1-steady-page', 'composer').flatMap(layerKinds);
    rows.push({
      row: '3',
      what: "The video's layer",
      value:
        kinds.length === 0
          ? 'not found in dumpsys SurfaceFlinger'
          : `${[...new Set(kinds)].join(', ')} (${String(kinds.length)} readings)`,
      limit: 'DEVICE each time',
      ok: kinds.length === 0 ? null : kinds.every((kind) => kind === 'DEVICE'),
    });
    return rows;
  }

  private memory(): Row[] {
    const total = number(this.of('setup-facts', 'memory').at(-1)?.totalMb);
    const small = total !== null && total < 1_300;
    return [
      ['1-steady-page', 'page over the video'],
      ['1-steady-native', 'Compose over the video'],
      ['2-long', 'page, 2 hours'],
    ].map(([name = '', label = '']) => {
      const highest = highestMb(this.taken(name, 'memory'));
      return {
        row: '4',
        what: `Memory: ${label}`,
        value:
          highest === null
            ? 'not measured'
            : `${String(highest.mb)} MB at most (${String(highest.readings)} readings)`,
        limit: small ? '≤ 280 MB' : '≤ 280 MB on a 1 GB TV',
        ok: highest === null || !small ? null : highest.mb <= 280,
      };
    });
  }

  /** An app that doesn't know a look must never be taken for it: the page says which one it is. */
  private seen(step: string, kind: string, what: string): ReportLine[] {
    return kind === 'native' || this.of(step, 'page').at(-1)?.look === kind
      ? this.of(step, what)
      : [];
  }

  /** Rows 1 and 1b of a part's looks, on each list, without and over the video. */
  private arrows(part: string, looks: readonly Shown[]): Row[] {
    const rows: Row[] = [];
    for (const screen of BOTH) {
      for (const video of [false, true]) {
        for (const { kind, label, idle, film } of looks) {
          if (!(video ? film : idle).includes(screen)) continue;
          const step = `${part}-${video ? 'film' : 'idle'}-${kind}`;
          const of = (what: string): ReportLine[] =>
            this.seen(step, kind, what).filter((line) => line.screen === screen);
          const name = `${label}, ${SCREENS[screen]}${video ? ', over the video' : ''}`;
          rows.push(focusRow(name, of('move')), heldRow(name, of('hold')));
          const told = this.costs(name, of('move'), of('costs').at(-1)?.value);
          if (told !== null) rows.push(told);
        }
      }
    }
    return rows;
  }

  /** Part 3: how fast can a page be on this TV? Empty as long as nothing of it was measured. */
  floor(): Row[] {
    const rows = this.arrows('3', PART3);
    for (const { kind, label } of PART3.filter((look) => look.long)) {
      const step = `3-film-${kind}`;
      const highest =
        this.seen(step, kind, 'frames').length === 0 ? null : highestMb(this.taken(step, 'memory'));
      rows.push({
        row: '4',
        what: `Memory: ${label} over the video, 5 minutes`,
        value:
          highest === null
            ? 'not measured'
            : `${String(highest.mb)} MB at most (${String(highest.readings)} readings)`,
        limit: '≤ 280 MB on a 1 GB TV',
        ok: null,
      });
      const dropped = (lines: readonly ReportLine[]): string => {
        const sum = (field: string): number =>
          lines.reduce((total, line) => total + (number(line[field]) ?? 0), 0);
        return `${String(sum('dropped'))} dropped of ${String(sum('dropped') + sum('shown'))}`;
      };
      const over = this.seen(step, kind, 'frames');
      rows.push({
        row: '2',
        what: `Frames dropped by the decoder under the ${label}`,
        value:
          over.length === 0
            ? 'not measured'
            : `${dropped(over)}; of them, while the arrow came every 400 ms: ${dropped(this.seen(step, kind, 'frames-walk'))}`,
        limit: '',
        ok: null,
      });
    }
    return measured(rows);
  }

  /**
   * Parts 4 and 5: the lists and walls drawn again for the TV (UI-21). Frames are judged by the
   * decoder's count, against the same film with the page hidden, a few minutes later.
   */
  rebuilt(): Row[] {
    const alone = this.of('4-film-none', 'frames').at(-1);
    const own = lostOf(alone);
    const rows = this.arrows('4', PART4);
    for (const [kind, label] of [
      ['next', 'rebuilt page'],
      ['page', 'page of before'],
    ] as const) {
      const name = `${label}, 1,800 categories, over the video`;
      const step = `4-rail-${kind}`;
      rows.push(
        focusRow(name, this.seen(step, kind, 'move')),
        heldRow(name, this.seen(step, kind, 'hold')),
      );
    }
    for (const [step, label] of [
      ['4-film-next', '5 minutes'],
      ['5-long', '2 hours'],
    ] as const) {
      const run = this.seen(step, 'next', 'frames').at(-1);
      const lost = lostOf(run);
      const more = lost === null || own === null ? null : lost - own;
      rows.push({
        row: '2',
        what: `Frames dropped by the decoder under the rebuilt page, ${label}`,
        value:
          run === undefined || lost === null
            ? 'not measured'
            : `${String(run.dropped)}, ${lost.toFixed(1)} per 1,000${share(run)}; ` +
              (own === null
                ? 'the film alone was not measured'
                : `the film alone: ${String(alone?.dropped)}, ${own.toFixed(1)} per 1,000${share(alone)}`),
        limit: '≤ 1 per 1,000 more',
        // A film that stops drops nothing: that is no good result.
        ok:
          run !== undefined && !whole(run)
            ? false
            : more === null || !whole(alone)
              ? null
              : more <= 1,
      });
      const readings = run === undefined ? [] : this.taken(step, 'memory');
      const highest = highestMb(readings);
      const half = Math.ceil(readings.length / 2);
      const halves = [readings.slice(0, half), readings.slice(half)].map(
        (some) => `${String(highestMb(some)?.mb ?? '?')} MB`,
      );
      rows.push({
        row: '4',
        what: `Memory: rebuilt page over the video, ${label}`,
        value:
          highest === null
            ? 'not measured'
            : `${String(highest.mb)} MB at most (${String(highest.readings)} readings; the first half ${halves.join(', the second ')})`,
        limit: `≤ ${String(REBUILT_MB)} MB on the 2 hours`,
        ok: highest === null || step !== '5-long' ? null : highest.mb <= REBUILT_MB,
      });
    }
    const [long, heat] = [this.longRun('5-long'), this.heat('5-long')];
    return measured([...rows, long, ...heat]);
  }

  /** When something stood still for more than 200 ms, and who: the ones of one moment together. */
  private stood(step: string): string {
    const late = this.of(step, 'late')
      .map((line) => ({
        at: number(line.at) ?? 0,
        ms: number(line.ms) ?? 0,
        where: words(line.where),
      }))
      .sort((a, b) => a.at - b.at);
    const moments: { at: number; ms: number; who: Map<string, number> }[] = [];
    for (const { at, ms, where } of late) {
      const last = moments.at(-1);
      // Each tells the end of its own wait: the same moment when the two waits overlap.
      const same = last !== undefined && at - ms <= last.at;
      const moment = same ? last : { at, ms: 0, who: new Map<string, number>() };
      if (!same) moments.push(moment);
      moment.at = Math.max(moment.at, at);
      moment.ms = Math.max(moment.ms, ms);
      moment.who.set(where, Math.max(moment.who.get(where) ?? 0, ms));
    }
    const each = [...moments]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 6)
      .map(({ who }) => [...who].map(([where, ms]) => `${where} ${String(ms)}`).join(' + '));
    return moments.length === 0 ? 'none' : `${String(moments.length)}: ${each.join('; ')}`;
  }

  /** Part 6: what parts 4 and 5 left open (UI-21b). */
  open(): Row[] {
    const rows: Row[] = [];
    const alone = this.of('6-over-none', 'frames').at(-1);
    const own = lostOf(alone);
    for (const [name, look, label] of [
      ['none', 'next', 'the film alone, nothing read'],
      ['quiet', 'next', 'rebuilt page over it, nothing read'],
      ['read', 'next', 'rebuilt page over it, with every reading'],
    ] as const) {
      const step = `6-over-${name}`;
      const run = name === 'none' ? alone : this.seen(step, look, 'frames').at(-1);
      const lost = lostOf(run);
      rows.push({
        row: '2',
        what: `Frames dropped by the decoder, 5 minutes: ${label}`,
        value:
          run === undefined || lost === null
            ? 'not measured'
            : `${String(run.dropped)}, ${lost.toFixed(1)} per 1,000${share(run)}`,
        limit: name === 'none' ? '' : '≤ 1 per 1,000 more',
        ok:
          name === 'none' || lost === null || own === null || !whole(run) ? null : lost - own <= 1,
      });
      if (run !== undefined) {
        const trims = this.of(step, 'trim').map((line) => String(line.level));
        rows.push({
          row: '2',
          what: `Stood still for more than 200 ms, ms: ${label}`,
          value: `${this.stood(step)}${trims.length === 0 ? '' : `; memory asked back: ${trims.join(', ')}`}`,
          limit: '',
          ok: null,
        });
      }
    }
    for (const [name, label] of [
      ['fast', 'a press every 400 ms'],
      ['slow', 'every 1,500 ms, so that each category opens'],
    ] as const) {
      const of = (what: string): ReportLine[] => this.seen(`6-rail-${name}`, 'next', what);
      const of_ = `rebuilt page, 1,800 full categories, over the video, ${label}`;
      rows.push(focusRow(of_, of('move')));
      if (name === 'fast') rows.push(heldRow(of_, of('hold')));
    }
    for (const screen of BOTH) {
      for (const [look, label] of [
        ['next', 'with its pictures'],
        ['nopics', 'whose pictures never come'],
      ] as const) {
        const step = `6-pictures-${look}`;
        const of = (what: string): ReportLine[] =>
          this.seen(step, look, what).filter((line) => line.screen === screen);
        const name = `rebuilt page ${label}, ${SCREENS[screen]}, over the video`;
        rows.push(focusRow(name, of('move')));
        const told = this.costs(name, of('move'), of('costs').at(-1)?.value);
        if (told !== null) rows.push(told);
      }
    }
    const flags = this.of('6-rail-fast', 'flags').at(-1)?.value;
    if (flags !== undefined && flags !== null) {
      const { down, repeat, up } = flags as Readonly<Record<string, number>>;
      rows.push({
        row: '1b',
        what: 'How the web view gives the keys to the page',
        value: `${String(down)} presses, ${String(repeat)} flagged as repeats, ${String(up)} key-ups`,
        limit: '',
        ok: null,
      });
    }
    return measured(rows);
  }

  /** Where a page's time goes, in medians: by the app's clock, then by the page's own. */
  private costs(name: string, moves: readonly ReportLine[], value: unknown): Row | null {
    if (value === undefined || value === null) return null;
    const own = value as Readonly<Record<string, number | null>>;
    const median = (field: string): string =>
      String(
        percentile(
          moves.map((line) => number(line[field])).filter((ms) => ms !== null),
          0.5,
        ),
      );
    const said = (field: string): string => String(own[field] ?? '?');
    return {
      row: '1',
      what: `Its time, after the key: ${name}`,
      value:
        `focus changed ${median('told')} ms, ready to be drawn ${median('ready')}, on the screen ${median('ms')}; ` +
        `the page's own clock (${said('keys')} keys): handler from ${said('waited')} for ${said('handled')} ms, picture at ${said('shown')}; ` +
        `${said('frames')} frames over 50 ms: script ${said('script')} (layout it forced ${said('forced')}), style to paint ${said('painted')}`,
      limit: '',
      ok: null,
    };
  }

  private staying(): Row[] {
    const zaps = this.of('1-zaps', 'zap').map((line) => number(line.ms));
    const good = zaps.filter((ms) => ms !== null);
    const trips = this.of('1-trips', 'trip').filter((line) => line.way === 'back');
    const same = trips.filter((line) => line.sameProcess === true).length;
    const killed = this.samples.filter((sample) => sample.kind === 'killed').length;
    const gone = this.lines.filter((line) => line.what === 'renderer-gone').length;
    return [
      {
        row: '5',
        what: 'Zaps to the first picture',
        value:
          zaps.length === 0
            ? 'not measured'
            : `${String(good.length)} of ${String(zaps.length)}, P50 ${String(percentile(good, 0.5))} ms, P90 ${String(percentile(good, 0.9))} ms`,
        limit: 'each one shows a picture',
        ok: zaps.length === 0 ? null : good.length === zaps.length,
      },
      {
        row: '5',
        what: 'Trips Home',
        value:
          trips.length === 0
            ? 'not measured'
            : `${String(trips.length)} back on the same screen, ${String(same)} in the same process`,
        limit: '3, on the same screen',
        ok:
          trips.length === 0
            ? null
            : trips.length >= 3 && trips.every((line) => (number(line.index) ?? -1) >= 0),
      },
      this.longRun('2-long'),
      {
        row: '5',
        what: 'Killed while in front',
        value: `app ${String(killed)}, renderer ${String(gone)}`,
        limit: 'never',
        ok: killed + gone === 0,
      },
    ];
  }

  private longRun(step: string): Row {
    const long = this.of(step, 'frames').at(-1);
    const errors = this.of(step, 'player-error').length;
    return {
      row: '5',
      what: 'The long run',
      value:
        long === undefined
          ? 'not measured'
          : `${String(Math.round((number(long.seconds) ?? 0) / 60))} min, ${String(long.dropped)} frames dropped by the decoder; the player failed ${String(errors)} times${share(long, LONG_SHARE)}`,
      limit: '2 hours, 98 % of the film or more, no failure',
      ok:
        long === undefined
          ? null
          : (number(long.seconds) ?? 0) >= 7_190 && errors === 0 && whole(long, LONG_SHARE),
    };
  }

  /** The same work at the beginning and at the end of the 2 hours: is the hot TV slower? */
  private heat(step = '2-long'): Row[] {
    const [first, last] = [
      this.of(step, 'frames-first').at(-1),
      this.of(step, 'frames-last').at(-1),
    ];
    const [cold, hot] = [lostOf(first), lostOf(last)];
    const status = this.taken(step, 'heat')
      .map((sample) => /Status: (\d+)/.exec(sample.lines.join(' '))?.[1])
      .filter((value) => value !== undefined)
      .map(Number);
    return [
      {
        row: '5',
        what: 'Frames dropped by the decoder, first then last 5 minutes',
        value:
          cold === null || hot === null
            ? 'not measured'
            : `${cold.toFixed(1)} then ${hot.toFixed(1)} per 1,000 (${String(first?.dropped)} and ${String(last?.dropped)} frames)${[first, last].map((line) => (whole(line) ? '' : share(line))).join('')}`,
        limit: '≤ 1 per 1,000 more at the end (proposed)',
        ok: cold === null || hot === null ? null : hot - cold <= 1 && whole(first) && whole(last),
      },
      {
        row: '5',
        what: "Android's word on the heat (0: none, 3 and above: slowed down)",
        value: status.length === 0 ? 'not told' : `${String(Math.max(...status))} at most`,
        limit: '',
        ok: null,
      },
    ];
  }

  private start(exact: boolean): Row[] {
    const webview = this.of('setup-facts', 'webview').at(-1);
    const told = typeof webview?.version === 'string' ? webview.version : null;
    const version = exact ? told : major(told);
    const cold = Array.from({ length: 10 }, (_, at) => this.of(`1-cold-${String(at + 1)}`, 'cold'))
      .flat()
      .map((line) => number(line.ms))
      .filter((ms) => ms !== null);
    const p50 = percentile(cold, 0.5);
    const p90 = percentile(cold, 0.9);
    return [
      {
        row: '6',
        what: 'WebView',
        value:
          version === null
            ? 'not known'
            : `${version}, renderer ${webview?.separateProcess === true ? 'in its own process' : webview?.separateProcess === false ? "in the app's process" : 'process not known'}`,
        limit: '≥ 83',
        ok: version === null ? null : Number.parseInt(version, 10) >= 83,
      },
      {
        row: '7',
        what: 'Cold start',
        value:
          p50 === null
            ? 'not measured'
            : `P50 ${String(p50)} ms, P90 ${String(p90)} ms, ${String(cold.length)} starts`,
        limit: 'P50 ≤ 2,500, P90 ≤ 4,000 ms (recorded)',
        ok: p50 === null || p90 === null ? null : p50 <= 2_500 && p90 <= 4_000,
      },
    ];
  }

  private answers(): Row[] {
    const checks = this.of('setup-checks', 'checks').at(-1)?.value as
      | {
          big?: { status: number; real: string; final: boolean; bytes: number };
          missing?: { status: number; real: string; retry: string };
          redirectRefused?: boolean;
          ownFile?: boolean;
        }
      | undefined;
    const reason = this.of('setup-checks', 'redirect').map((line) => words(line.error));
    const none = checks === undefined;
    const big = checks?.big;
    const read = big?.status === 200 && big.real === '200' && big.final && big.bytes === 12_000_000;
    const real =
      checks?.missing?.status === 200 &&
      checks.missing.real === '404' &&
      checks.missing.retry === '7';
    const refused = checks?.redirectRefused === true && checks.ownFile === true;
    const ours = reason.length > 0 && reason.every((text) => text.includes('CLEARTEXT'));
    const yes = (value: boolean): string => (value ? 'yes' : 'no');
    return [
      {
        row: '8',
        what: "The page's own data worker is served from the APK",
        value: none ? 'not checked' : yes(this.of('setup-signin', 'worker').length > 0),
        limit: 'yes',
        ok: none ? null : this.of('setup-signin', 'worker').length > 0,
      },
      {
        row: '8',
        what: 'A worker reads 12 MB from /native/, with a header sent and three read',
        value: none ? 'not checked' : `${yes(read && real)} (${String(big?.bytes ?? 0)} bytes)`,
        limit: 'yes',
        ok: none ? null : read && real,
      },
      {
        row: '8',
        what: "A redirect to the app's own host is refused, its files still load",
        value: none ? 'not checked' : `${yes(refused)}: ${reason.join(', ') || 'no reason given'}`,
        limit: 'yes, by the cleartext rule',
        ok: none ? null : refused && ours,
      },
    ];
  }

  private facts(exact: boolean): Row[] {
    const fact = (what: string): ReportLine[] => this.of('setup-facts', what);
    const row = (what: string, value: string): Row => ({
      row: '9',
      what,
      value,
      limit: '',
      ok: null,
    });
    const rows: Row[] = [];
    const android = fact('android').at(-1);
    if (android === undefined) return rows;
    const memory = fact('memory').at(-1);
    const screen = fact('screen').at(-1);
    rows.push(
      row('Android', exact ? words(android.release) : (major(words(android.release)) ?? '')),
    );
    rows.push(
      row(
        'Memory',
        `${String(memory?.totalMb)} MB, ${String(memory?.freeMb)} free, low RAM: ${String(memory?.lowRam)}, heap ${String(memory?.heapMb)} MB`,
      ),
    );
    rows.push(
      row(
        'Screen',
        `${words(screen?.now)}, ${String(screen?.widthDp)} dp wide; modes ${words(screen?.modes)}; HDR ${words(screen?.hdr)}`,
      ),
    );
    rows.push(...this.sound());
    for (const group of ['video', 'sound']) {
      for (const line of fact('decoder').filter((entry) => entry.group === group)) {
        const found = line.found as {
          name: string;
          hardware?: boolean;
          '1080p50'?: boolean;
          '2160p50'?: boolean;
          channels?: number;
        }[];
        const value = found.map((codec) => {
          const notes = [
            ...(codec.hardware === undefined ? [] : [codec.hardware ? 'hardware' : 'software']),
            ...(codec['2160p50'] === true
              ? ['4K 50']
              : codec['1080p50'] === true
                ? ['1080p 50']
                : []),
            ...(codec.channels === undefined ? [] : [`${String(codec.channels)} channels`]),
          ];
          if (!exact) return notes.join(', ') || 'yes';
          return `${codec.name}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`;
        });
        rows.push(
          row(
            `${group === 'video' ? 'Video' : 'Sound'} ${words(line.kind)}`,
            value.length === 0 ? 'NO DECODER' : value.join('; '),
          ),
        );
      }
    }
    rows.push(
      row(
        'Sound outputs (2: built-in speaker, 9 and 10: HDMI)',
        fact('output')
          .map((line) => `type ${String(line.type)}`)
          .join(', '),
      ),
    );
    return rows;
  }

  /**
   * The three film sounds, in one line each. Without a soundbar the TV must turn them into sound
   * itself: with an Android decoder, or by taking them undecoded (its own sound chip does it).
   */
  private sound(): Row[] {
    return ['AC-3', 'E-AC-3', 'DTS'].map((kind) => {
      const found = this.of('setup-facts', 'decoder').find((line) => line.kind === kind)?.found;
      const decoder = Array.isArray(found) && found.length > 0;
      const taken =
        this.of('setup-facts', 'passed-on').find((line) => line.kind === kind)?.supported === true;
      return {
        row: '9',
        what: `Can this TV play ${kind} sound by itself`,
        value: `${decoder || taken ? 'YES' : 'NO'} (Android decoder: ${decoder ? 'yes' : 'no'}; taken undecoded by its own output: ${taken ? 'yes' : 'no'})`,
        limit: '',
        ok: null,
      };
    });
  }

  /**
   * The try-out's lines. A key that opened another app stops it after the answers: they still count.
   */
  private tried(what: string): ReportLine[] {
    const tokens = this.lines.filter(
      (line) => line.what === 'better' && line.token.startsWith('feel-feel-'),
    );
    const token = this.token('feel-feel') ?? tokens.at(-1)?.token;
    return this.lines.filter((line) => line.token === token && line.what === what);
  }

  private person(): Row[] {
    const row = (what: string, value: string): Row => ({
      row: 'You',
      what,
      value,
      limit: '',
      ok: null,
    });
    const rows: Row[] = [];
    const better = this.tried('better').at(-1)?.value;
    const hole = this.tried('hole').at(-1)?.value;
    if (better !== undefined)
      rows.push(
        row(
          'Which answers better',
          better === '=' ? 'the same' : better === 'page' ? 'the page' : 'Compose',
        ),
      );
    if (hole !== undefined) rows.push(row('A hole, a flash, a shifted picture', words(hole)));
    const keys = this.tried('key');
    if (keys.length > 0) {
      rows.push(
        row(
          'Keys of the remote',
          keys
            .map(
              (line) =>
                `${words(line.asked)}: ${line.code === null ? '—' : `${words(line.code)}${line.same === true ? '' : ' (another code)'}`}`,
            )
            .join(', '),
        ),
      );
    }
    for (const kind of ['page', 'native']) {
      const ms = this.tried('move')
        .filter((line) => line.kind === kind && line.repeat === 0)
        .map((line) => number(line.ms))
        .filter((value) => value !== null);
      if (ms.length > 0)
        rows.push(
          row(
            `Focus with the real remote: ${kind === 'page' ? 'page' : 'Compose'}`,
            `P50 ${String(percentile(ms, 0.5))} ms, P90 ${String(percentile(ms, 0.9))} ms, ${String(ms.length)} moves`,
          ),
        );
    }
    return rows;
  }
}

/** What the figures don't say. */
const LIMITS = [
  'One film only: H.264, 1920 × 1080, 50 frames a second, about 4 Mbit/s. HEVC, 4K and interlaced channels are not measured.',
  "Row 1 ends when the picture is given to the screen: the panel's own delay is left out, for both.",
  "The zaps open files of the app: the network's and the provider's time comes on top.",
  'AC-3, E-AC-3 and DTS: what the TV says of itself. Nobody has heard them.',
  '"Video alone": the page is there, hidden, and gets no arrow.',
  "Compose has the page's paint, Android's own font, and nothing of what Salon does behind its screens.",
];

const FLOOR_LIMITS = [
  'Lighter look: one style sheet over today’s page, and pictures made at the size shown by the app. Its code is the same.',
  'Bare page: nothing of Salon; flat colours, the focus first, the rest of the picture one frame later, no picture asked for while an arrow is held. A real page has more to do; that none can be faster is not proven.',
  'Arrow held: counted until the page has handled every key. Part 1 stopped 700 ms after the last frame.',
  '5 minutes over the video: 100 arrows, five held ones, then an arrow every 400 ms, on each list. Part 1 held none in its 5 minutes.',
  'Salon’s page: three held arrows, not five. The page’s own clock is the browser’s Event Timing (steps of 8 ms). On the second list of a step it counts each key and each long frame twice; the medians are the same.',
];

const REBUILT_LIMITS = [
  'Rebuilt page: the list and the wall drawn without Preact at a move, the look whole: the lamp’s light, the arch window, the halo, the slide. The words over the list change in the frame of the focus; the bare page’s come one frame later, and its figure doesn’t count them.',
  'Its pictures are made at the size shown by the app, as the bare page’s: a browser alone gets the provider’s. They come 200 ms after the last arrow, so no figure here counts them.',
  'Over the video the wall behind the page is left out, so that the film is seen; the light, the window and the table stay.',
  'Rebuilt page, flat: without the light, the window, the halo and the slide. The difference is what they cost.',
  'Page of before: today’s, the switch off, with the provider’s own pictures; three held arrows, not five. In a list of more than 100 a held arrow goes faster and faster on both of Salon’s pages (US-14b): more rows than keys.',
  'Arrow held, steps a second at the most: 8 on the page of before; on the rebuilt one 8 for half a second, then 20, longer ones after 2 s on both. Among the categories the page of before moves one row a repeat; the rebuilt one runs as in its lists, reads nothing while the arrow is held and opens the one it stops on 300 ms after the key is up.',
  'Memory: the app and its renderer. In the 2 hours it is read every 2 minutes and a half, in turn on the list and on the wall.',
];

const OPEN_LIMITS = [
  '5 minutes each: an arrow every 400 ms, on the rows of the channels, then on the films. One run of each: a freeze that comes twice in 5 minutes can miss one of them.',
  '"Every reading": the frames of the film’s layer every 2 s, the composer every 30, the memory every 60, as in parts 4 and 5.',
  '"Stood still": page, worker and app beat ten times a second; "task" is a piece of work of the page. The page late without a task: it was kept waiting.',
  'Each made-up category has the same 60 channels; those of part 4 were empty.',
  'Pictures that never come: nothing is asked for, decoded or drawn; the plate and the poster stay flat.',
];

const text = (rows: readonly Row[]): string[] =>
  rows.map(
    ({ row, what, value, limit, ok }) =>
      `${ok === null ? ' · ' : ok ? 'OK ' : 'NO '} ${row.padEnd(3)} ${what}: ${value}${limit === '' ? '' : `   [${limit}]`}`,
  );

/** Part 3's table, after the first one. */
export const printFloor = (rows: readonly Row[]): string =>
  [
    'Part 3: how fast can a page be on this TV?',
    '',
    ...text(rows),
    '',
    'Limits:',
    ...FLOOR_LIMITS.map((limit) => `  ${limit}`),
  ].join('\n');

/** Parts 4 and 5's, after it. */
export const printRebuilt = (rows: readonly Row[]): string =>
  [
    'Parts 4 and 5: the lists and walls drawn again for the TV (UI-21)',
    '',
    ...text(rows),
    '',
    'Limits:',
    ...REBUILT_LIMITS.map((limit) => `  ${limit}`),
  ].join('\n');

/** Part 6's. */
export const printOpen = (rows: readonly Row[]): string =>
  [
    'Part 6: what parts 4 and 5 left open (UI-21b)',
    '',
    ...text(rows),
    '',
    'Limits:',
    ...OPEN_LIMITS.map((limit) => `  ${limit}`),
  ].join('\n');

/** The table as text, for the terminal and result.txt. */
export function print(rows: readonly Row[], events: readonly string[]): string {
  const lines = text(rows);
  if (events.length > 0) lines.push('', 'Events:', ...events.map((event) => `  ${event}`));
  lines.push('', 'Limits:', ...LIMITS.map((limit) => `  ${limit}`));
  return lines.join('\n');
}
