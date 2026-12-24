// The memory benchmark's own rules (QA-15): a gate must not pass by mistake (04 §6.7). The
// measures themselves are `pnpm companion:memory`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUDGET, judge, type Measures } from './budget.ts';
import { nodeOptionsOf } from './processes.ts';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

describe('the budget', () => {
  it('is the ADR-0011 table, and the limits of a search and of a page of titles', () => {
    const adr = read('docs/adr/0011-whole-catalogue-search-index.md');
    const limitOf = (row: RegExp) => Number(row.exec(adr)?.[1]);
    expect(BUDGET).toEqual({
      idleMb: limitOf(/^ *\| Companion idle [^|]*\| \*\*≤ (\d+) MB\*\* RSS/m),
      buildPeakMb: limitOf(/^ *\| Index build peak [^|]*\| \*\*≤ (\d+) MB\*\* RSS/m),
      residentIndexesMb: limitOf(/^ *\| Resident indexes \| \*\*≤ (\d+) MB together/m),
      reloadMs: limitOf(/^ *\| Resident indexes .*\(target < (\d+) s\)/m) * 1_000,
      searchP95Ms: limitOf(/^ *It returns grouped results in under (\d+) ms on the server/m),
      titlesP95Ms: limitOf(/^ *It returns a page of titles in under (\d+) ms on the server/m),
      answerKb: limitOf(/^ *It returns grouped results .* and under (\d+) KB\./m),
    });
  });

  it('passes at the limits, and fails above any one of them or without a measure', () => {
    expect(judge(BUDGET).ok).toBe(true);
    for (const key of Object.keys(BUDGET) as (keyof Measures)[]) {
      for (const value of [BUDGET[key] + 0.1, Number.NaN]) {
        const { ok, lines } = judge({ ...BUDGET, [key]: value });
        expect(ok, key).toBe(false);
        expect(lines.filter((line) => line.endsWith('ABOVE'))).toHaveLength(1);
      }
    }
  });
});

describe('the companion under test', () => {
  it('gets the Node flags of the production unit', () => {
    const unit = 'infra/ct/salon/etc/systemd/system/salon-companion@prod.service.d/limits.conf';
    expect(nodeOptionsOf(read(unit))).toMatch(/^--max-old-space-size=\d+$/);
    expect(() => nodeOptionsOf('[Service]\nMemoryMax=640M\n')).toThrow('no NODE_OPTIONS');
  });
});
