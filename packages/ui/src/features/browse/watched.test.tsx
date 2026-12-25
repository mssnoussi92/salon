// Watched and progress markers on the posters (US-31; PRD MOV-10; 05 §2.3, §4.7) in the real shell,
// focus engine, kit and virtualiser, over CORE-11b's real LibraryService and fixture progress
// records: CORE-09a's edges (60 s, 61 s, 94 %, 95 %, the end, no duration), a position saved while
// the grid is open (PLY-01b's seam), the words on the TV's wall, French. Placeholders only.
import {
  itemKeyOf,
  type Category,
  type ItemSummary,
  type Progress,
  type ProgressInput,
} from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  ACCOUNT,
  cached,
  categories,
  fakeCatalogue,
  films,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  testLibrary,
  type Browse,
  type FakeCatalogue,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

function lists(
  cats: readonly Category[] = categories(2),
  list: readonly ItemSummary[] = films(8),
): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...cats]));
  catalogue.items.mockResolvedValue(cached([...list]));
  return catalogue;
}

const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'movie', id);

/** A film's record as the repository keeps it: `positionSec` of `durationSec` (omitted: unknown). */
function played(id: string, positionSec: number, durationSec?: number, watched = false): Progress {
  return {
    itemKey: key(id),
    libraryKey: ACCOUNT.libraryKey,
    kind: 'movie',
    positionSec,
    ...(durationSec === undefined ? {} : { durationSec }),
    snapshot: { title: `Film ${id}` },
    watched,
    updatedAt: 1,
  };
}

/** CORE-09a's edges, one film each (6,000 s long where the duration is known). */
const EDGES: readonly Progress[] = [
  played('1', 60, 6000), // 60 s: not started
  played('2', 61, 6000), // just over 60 s: a bar
  played('3', 5640, 6000), // 94 %: still a bar
  played('4', 5700, 6000), // 95 %: watched, by the rule itself (the flag isn't set)
  played('5', 300, 6000, true), // the end was reached (stamped watched) early in the file
  played('6', 900), // no duration: no bar to scale
  // Film 7: no record. Film 8: recorded during the test.
];

const WATCHED = '[aria-label="Watched"]';
const BAR = '[style*="--at"]';

function poster(b: Browse, index: number): HTMLElement {
  const found = b.posters()[index];
  if (found === undefined) throw new Error(`no poster ${String(index)}`);
  return found;
}

/** The words of the TV's wall, its no-break spaces (the duration format's) as plain ones. */
const wall = (b: Browse): string => (b.wall()?.textContent ?? '').replace(/\s/g, ' ');

async function start(o: { readonly uiMode?: 'tv' | 'desktop' | 'touch'; readonly fr?: boolean }) {
  const library = testLibrary({ progress: EDGES });
  const b = await startBrowse({
    catalogue: lists(),
    library: library.service,
    ...(o.uiMode === undefined ? {} : { uiMode: o.uiMode }),
    ...(o.fr === true ? { locale: 'fr-FR' as const } : {}),
  });
  await settle();
  return { b, library };
}

describe('CORE-09a’s rule on the posters (US-31 AC1)', () => {
  it('nothing at 60 s, a bar from 61 s to 94 %, the tick at 95 % or at the end', async () => {
    const { b } = await start({});
    expect(b.posters()).toHaveLength(8);
    // 60 s: nothing.
    expect(poster(b, 0).querySelector(`${WATCHED}, ${BAR}`)).toBeNull();
    expect(poster(b, 0).textContent).not.toContain('In progress');
    // 61 s of 6,000: a bar to scale (1 %), "In progress" for screen readers.
    expect(poster(b, 1).querySelector('[style*="--at: 0.01;"]')).not.toBeNull();
    expect(poster(b, 1).textContent).toContain('In progress');
    expect(poster(b, 1).querySelector(WATCHED)).toBeNull();
    // 94 %: still in progress.
    expect(poster(b, 2).querySelector('[style*="--at: 0.94;"]')).not.toBeNull();
    // 95 %, and an item played to its end: the Watched tick, with no bar.
    for (const index of [3, 4]) {
      expect(poster(b, index).querySelector(WATCHED)).not.toBeNull();
      expect(poster(b, index).querySelector(BAR)).toBeNull();
    }
    // No duration: no bar can be drawn to scale, so the poster shows nothing.
    expect(poster(b, 5).querySelector(`${WATCHED}, ${BAR}`)).toBeNull();
    // No record.
    expect(poster(b, 6).querySelector(`${WATCHED}, ${BAR}`)).toBeNull();
  });

  it('a position saved while the grid is open changes its poster at once (PLY-01b’s seam)', async () => {
    const { b, library } = await start({});
    const input: ProgressInput = {
      itemKey: key('8'),
      libraryKey: ACCOUNT.libraryKey,
      kind: 'movie',
      positionSec: 1200,
      durationSec: 6000,
      snapshot: { title: 'Film 8' },
    };
    sync(() => library.service.recordProgress(input));
    expect(poster(b, 7).querySelector('[style*="--at: 0.2;"]')).not.toBeNull();
    sync(() => library.service.recordProgress({ ...input, positionSec: 2400 }, { ended: true }));
    expect(poster(b, 7).querySelector(WATCHED)).not.toBeNull();
    expect(poster(b, 7).querySelector(BAR)).toBeNull();
  });
});

describe('the TV’s wall (05 §2.3: the words where there is room)', () => {
  it('says "6 min left", "Watched", "In progress", or nothing, for the focused poster', async () => {
    const { b } = await start({ uiMode: 'tv' });
    b.press('ok');
    await settle();
    expect(b.focused()).toMatch(/^grid-/);
    // Film 1, 60 s: no marker words.
    expect(wall(b)).toBe('Film 1');
    b.press('right');
    expect(wall(b)).toMatch(/^Film 2.*1 h 38 min left$/);
    b.press('right');
    expect(wall(b)).toMatch(/^Film 3.*6 min left$/);
    b.press('right');
    expect(wall(b)).toMatch(/^Film 4.*Watched$/);
    b.press('right');
    b.press('right');
    expect(wall(b)).toMatch(/^Film 6.*In progress$/);
  });

  it('follows a position saved meanwhile', async () => {
    const { b, library } = await start({ uiMode: 'tv' });
    b.press('ok');
    await settle();
    sync(() =>
      library.service.recordProgress({
        itemKey: key('1'),
        libraryKey: ACCOUNT.libraryKey,
        kind: 'movie',
        positionSec: 1200,
        durationSec: 6000,
        snapshot: { title: 'Film 1' },
      }),
    );
    expect(wall(b)).toMatch(/^Film 1.*1 h 20 min left$/);
  });

  it('in French: « Il reste 6 min », « Vu », « En cours »', async () => {
    const { b } = await start({ uiMode: 'tv', fr: true });
    b.press('ok');
    await settle();
    b.press('right');
    b.press('right');
    expect(wall(b)).toMatch(/Il reste 6 min$/);
    b.press('right');
    expect(wall(b)).toMatch(/Vu$/);
    expect(poster(b, 1).getAttribute('aria-label')).toContain('En cours');
    expect(poster(b, 3).querySelector('[aria-label="Vu"]')).not.toBeNull();
  });
});
