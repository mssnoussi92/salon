// The memory benchmark's own rules (QA-15): a gate must not pass by mistake (04 §6.7). The
// measures themselves are `pnpm companion:memory`.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { BUDGET, judge, type Measures } from './budget.ts';
import { nodeOptionsOf } from './processes.ts';
import { readRows, rowOf, writeRows, type Row } from './stub/rows.ts';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

describe('the budget', () => {
  it('is the ADR-0011 table', () => {
    const adr = read('docs/adr/0011-whole-catalogue-search-index.md');
    const limitOf = (row: RegExp) => Number(row.exec(adr)?.[1]);
    expect(BUDGET).toEqual({
      idleMb: limitOf(/^ *\| Companion idle [^|]*\| \*\*≤ (\d+) MB\*\* RSS/m),
      buildPeakMb: limitOf(/^ *\| Index build peak [^|]*\| \*\*≤ (\d+) MB\*\* RSS/m),
      residentIndexMb: limitOf(/^ *\| Resident index \| \*\*≤ (\d+) MB each/m),
      reloadMs: limitOf(/^ *\| Resident index .*\(target < (\d+) s\)/m) * 1_000,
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

describe("the stub's rows file", () => {
  it('gives back every row, over many chunks and in both scripts', async () => {
    const film = (n: number): ItemSummary => ({
      kind: 'movie',
      id: String(n),
      name: `Exámple ${String(n)} | أفلام مثال (2014)`,
      title: `Exámple ${String(n)} | أفلام مثال`,
      year: 2014,
      categoryIds: ['1001', '1002'],
    });
    const rows: Row[] = Array.from({ length: 5_000 }, (_, n) => rowOf('movie', film(n)));
    expect(rows[7]?.slice(0, 7)).toEqual([
      'movie',
      '7',
      'Exámple 7 | أفلام مثال (2014)',
      'Exámple 7 | أفلام مثال',
      'example 7 افلام مثال',
      '1001,1002',
      2014,
    ]);
    const dir = mkdtempSync(join(tmpdir(), 'salon-rows-'));
    try {
      await writeRows(join(dir, 'x.rows.json.gz'), rows);
      expect(await readRows(join(dir, 'x.rows.json.gz'))).toEqual(rows);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
