// What the benchmark judges (QA-15, CMP-03b, US-64; gate G20): each measure against its limit in
// ADR-0011, the memory table of §6, and in §2 the search's two and that of a smart category's page. The
// ADR decides the numbers; bench.test.ts fails when this copy differs. MB as systemd's MemoryMax and
// V8's heap flags count them: 1,048,576 bytes. A KB of an answer is 1,000 bytes, as in the web app's
// budgets.
export const BUDGET = {
  idleMb: 100,
  buildPeakMb: 300,
  residentIndexesMb: 100,
  reloadMs: 1_000,
  searchP95Ms: 200,
  titlesP95Ms: 100,
  answerKb: 50,
} as const;

export type Measures = Readonly<Record<keyof typeof BUDGET, number>>;

const LINES: Readonly<Record<keyof Measures, readonly [name: string, unit: string]>> = {
  idleMb: ['idle, no index', 'MB'],
  buildPeakMb: ['build peak, whole process', 'MB'],
  residentIndexesMb: ['resident indexes, together', 'MB'],
  reloadMs: ['reload and first search', 'ms'],
  searchP95Ms: ['search, P95', 'ms'],
  titlesP95Ms: ['page of titles, P95', 'ms'],
  answerKb: ['largest answer', 'KB'],
};

/** One line per limit, and whether every measure is within its own. One that is NaN is not. */
export function judge(measures: Measures): { readonly ok: boolean; readonly lines: string[] } {
  let ok = true;
  const lines = (Object.keys(BUDGET) as (keyof Measures)[]).map((key) => {
    const [name, unit] = LINES[key];
    const within = measures[key] <= BUDGET[key];
    ok &&= within;
    const measured = `${measures[key].toFixed(0).padStart(5)} ${unit}`;
    return `${name.padEnd(28)}${measured}   limit ${String(BUDGET[key]).padStart(4)} ${unit}   ${within ? 'ok' : 'ABOVE'}`;
  });
  return { ok, lines };
}
