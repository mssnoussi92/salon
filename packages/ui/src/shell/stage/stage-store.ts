// The stage's stores (UI-13b design; docs/briefs/UI-13b.md §3; 05 §3.2, §3.6): one per part a screen
// fills, and what stands now. The table's edge is known at the navigation, from the route, before the
// screen's chunk is there (DESIGN.md §3). Framework-free.
import { derived, type ReadableStore } from '@salon/core/ports';
import { createClaims } from './claims.ts';
import type { Stage, StageControl, StageLight, StageSpec } from './types.ts';

/** `--table-top: 134`: a screen that nobody has redrawn yet, and the forms (05 §3.2). */
export const PLAIN_STAGE: StageSpec = { tableTop: 134 };

/** The header's sections by the name of their light; the rest keep Home's (05 §2.12). */
const LIGHT_OF: Readonly<Partial<Record<string, StageLight>>> = {
  live: 'live',
  movies: 'films',
  series: 'series',
};

export interface StageOptions {
  /** The top route's `stage` (RouteDef); null: it names none. Set at the navigation. */
  readonly route: ReadableStore<StageSpec | null>;
  /** The top route's section (NavigationController.section). */
  readonly section: ReadableStore<string | null>;
}

const same = (a: Stage, b: Stage): boolean =>
  a.tableTop === b.tableTop && a.light === b.light && a.lamp === b.lamp;

export function createStage(options: StageOptions): StageControl {
  const parts: StageControl['parts'] = {
    stage: createClaims(),
    wall: createClaims(),
    choices: createClaims(),
    notice: createClaims(),
    titleLine: createClaims(),
    slot: createClaims(),
  };
  return {
    parts,
    now: derived(
      [parts.stage, options.route, options.section],
      ([said, route, section]) => {
        const spec = said ?? route ?? PLAIN_STAGE;
        return {
          tableTop: spec.tableTop,
          light: spec.light ?? route?.light ?? LIGHT_OF[section ?? ''] ?? 'home',
          lamp: spec.lamp ?? 'full',
        };
      },
      same,
    ),
  };
}
