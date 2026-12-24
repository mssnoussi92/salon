// "Show report as text" (US-52 AC4; 05 §4.13): everything Diagnostics knows, as plain text in the
// interface language, for the owner to select and copy by hand (no Clipboard API, AGENTS.md rule
// 6; nothing uploaded). Built from the page's facts and its masked view, so it holds nothing the
// screen doesn't (US-52 AC3). The logs run oldest first, as a log reads; exact values in ms.
import { PERF_EVENT_TYPES, type PerfSummary } from '@salon/core/app';
import type { FormatLine } from '@salon/core/capabilities';
import type { ErrorCode } from '@salon/core/domain';
import type { Translator } from '../../i18n/types.ts';
import type { DiagnosticsView, Fact } from './types.ts';
import {
  PERF_TYPE_NAME,
  errorParts,
  errorTitle,
  formatFacts,
  joined,
  keyAction,
  keyName,
  keyParts,
  millis,
  stamp,
  timingParts,
  utcOffset,
} from './words.ts';

export interface ReportInput {
  readonly facts: readonly Fact[];
  /** What the browser says it plays (US-52b); empty: it didn't answer. */
  readonly formats: readonly FormatLine[];
  readonly view: DiagnosticsView;
  /** Epoch ms. */
  readonly takenAt: number;
}

/** A section: its heading, then its lines, or "(none)". */
function section(title: string, lines: readonly string[], words: Translator): string[] {
  return ['', title, ...(lines.length === 0 ? [words.t('diagnostics.report.empty')] : lines)];
}

function summaryLine(line: PerfSummary | undefined, name: string, words: Translator): string {
  const none = words.t('diagnostics.none');
  const ms = (value: number | undefined): string =>
    value === undefined ? none : millis(value, words);
  const count = line === undefined ? '0' : words.format.number(line.count);
  const failed =
    line === undefined || line.failed === 0
      ? []
      : [words.t('diagnostics.perf.failed', words.format.number(line.failed))];
  return [
    name,
    joined([count, ...failed]),
    ms(line?.total?.p50),
    ms(line?.total?.p90),
    ms(line?.app?.p50),
    ms(line?.network?.p50),
  ].join(' | ');
}

/** "PROVIDER_DOWN 2, STREAM_FAILED 1". */
function codes(counts: Readonly<Partial<Record<ErrorCode, number>>>, words: Translator): string {
  const listed = Object.keys(counts).map(
    (code) => `${code} ${words.format.number(counts[code as ErrorCode] ?? 0)}`,
  );
  return listed.length === 0 ? words.t('diagnostics.report.empty') : listed.join(', ');
}

/** The report's text. */
export function buildReport(input: ReportInput, words: Translator): string {
  const { t } = words;
  const { view, takenAt } = input;
  const { snapshot } = view;
  const oldestFirst = <T>(rows: readonly T[]): T[] => [...rows].reverse();

  const head = [
    t('diagnostics.report.heading'),
    t('diagnostics.report.taken', `${stamp(takenAt)} (${utcOffset(takenAt)})`),
    t('diagnostics.report.private'),
    '',
    ...input.facts.map((fact) =>
      t('diagnostics.report.line', fact.label, fact.value ?? t('diagnostics.none')),
    ),
  ];

  // The words, then the question and each answer as they were: what a developer reads.
  const formats = formatFacts(input.formats, words).map((fact) => {
    const line = t('diagnostics.report.line', fact.label, fact.value ?? t('diagnostics.none'));
    const raw = input.formats.find((format) => format.id === fact.id)?.raw;
    return raw === undefined ? line : `${line} [${raw}]`;
  });

  const byType = new Map(snapshot.summary.map((line) => [line.type, line]));
  const perf = [
    [
      t('diagnostics.perf.event'),
      t('diagnostics.perf.count'),
      t('diagnostics.perf.p50'),
      t('diagnostics.perf.p90'),
      t('diagnostics.perf.app'),
      t('diagnostics.perf.network'),
    ].join(' | '),
    ...PERF_EVENT_TYPES.map((type) =>
      summaryLine(byType.get(type), t(PERF_TYPE_NAME[type]), words),
    ),
  ];

  const timings = oldestFirst(view.timings).map(({ event }) =>
    joined([
      stamp(event.at),
      t(PERF_TYPE_NAME[event.type]),
      millis(event.totalMs, words),
      ...timingParts(event, words, (ms) => millis(ms, words)),
    ]),
  );

  const { counters } = snapshot;
  const plays = [
    t('diagnostics.report.started', words.format.number(counters.started)),
    t('diagnostics.report.line', t('diagnostics.report.failed'), codes(counters.failed, words)),
    t('diagnostics.report.line', t('diagnostics.report.dropped'), codes(counters.dropped, words)),
  ];

  const keys = oldestFirst(view.keys).map((row) =>
    joined([
      stamp(row.event.at),
      keyName(row, words),
      keyAction(row, words),
      ...keyParts(row, words),
    ]),
  );

  const errors = oldestFirst(view.errors).map((row) =>
    joined([stamp(row.at), errorTitle(row), ...errorParts(row, words)]),
  );

  return [
    ...head,
    ...section(t('diagnostics.formats'), formats, words),
    ...section(t('diagnostics.perf.title'), perf, words),
    ...section(t('diagnostics.tab.timings'), timings, words),
    ...section(t('diagnostics.report.counters'), plays, words),
    ...section(t('diagnostics.tab.keys'), keys, words),
    ...section(t('diagnostics.tab.errors'), errors, words),
    '',
  ].join('\n');
}
