// A held key's race through a list (US-14b; DESIGN.md §17): what race.ts's steps do to the
// virtualiser's core, and what is drawn meanwhile. In a chunk of its own, which the first list on a TV
// asks for: the screens with a list are close to their 60 KB. It imports no code of the list's chunk,
// which hands it `LineTools` instead: the browser would be told to preload all that chunk came with,
// and that list of names costs a third of what the split saves.
import type { Clock, InputEvent, Unsubscribe } from '@salon/core/ports';
import type { ArrowAction, FocusEngine, FocusTarget } from '@salon/focus';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import type { Geometry } from './geometry.ts';
import { PILL_MIN_COUNT } from './pill.ts';
import type { SlotMap } from './pool.ts';
import { keepPool, linesAround } from './race-window.ts';
import { BRISK, Race, RACE, raceLines, type Remote } from './race.ts';
import type { IndexRange } from './window.ts';

/** What a race needs of its list: the virtualiser's core (virtual-view.tsx). */
export interface RacedList {
  readonly engine: FocusEngine;
  readonly clock: Pick<Clock, 'monotonic' | 'after'>;
  readonly images: ImagePipeline | undefined;
  readonly props: {
    readonly type: 'grid' | 'column' | 'row';
    readonly pillText?: unknown;
    readonly brisk?: boolean;
  };
  readonly items: readonly unknown[];
  readonly geometry: Geometry | null;
  readonly lines: IndexRange | null;
  readonly offset: number;
  /** The one frame the core waits for. */
  frame: number;
  focusedIndex(): number | undefined;
  refresh(): void;
  render(): void;
}

/** What a race uses of the code of the list's own chunk. */
export interface LineTools {
  readonly lineCount: (count: number, g: Geometry) => number;
  readonly lineOf: (index: number, g: Geometry) => number;
  readonly visibleLines: (offset: number, count: number, g: Geometry) => IndexRange;
  readonly holds: (window: IndexRange, lines: IndexRange) => boolean;
  /** The lines a whole window has beyond the visible ones. */
  readonly overscan: (g: Geometry) => number;
  /** The attribute of a repeating key (05 §2.9). */
  readonly repeating: string;
}

/** What each app's remote has shown, whichever list saw it. */
const remotes = new WeakMap<FocusEngine, Remote>();

function remoteOf(engine: FocusEngine): Remote {
  const known = remotes.get(engine) ?? { repeats: false, ups: false };
  remotes.set(engine, known);
  return known;
}

export class ListRace {
  /** From the first step until the focus rests. */
  racing = false;
  private readonly list: RacedList;
  private readonly tools: LineTools;
  private readonly race: Race;
  /**
   * The lines rendered beyond the visible ones: none during the race, one more at a time after it.
   * Undefined: the window of §6.
   */
  private room: number | undefined;
  /** The items first shown during the race: their tiles draw their words only. */
  private readonly passing = new Set<number>();
  /** While it lasts: the pictures wait. */
  private unhold: Unsubscribe | undefined;
  private resting: Unsubscribe | undefined;
  private readonly unwatch: Unsubscribe;

  constructor(list: RacedList, tools: LineTools) {
    this.list = list;
    this.tools = tools;
    const { clock, engine } = list;
    this.race = new Race(
      {
        clock,
        step: (action, heldMs, sinceMs) => this.step(action, heldMs, sinceMs),
        rest: () => {
          this.resting = clock.after(RACE.restMs, () => this.rested());
        },
      },
      remoteOf(engine),
      list.props.brisk === true ? BRISK : undefined,
    );
    // Whatever takes the focus away: a key, a dialog, a list that is empty now.
    this.unwatch = engine.focused.subscribe(() => {
      if (list.focusedIndex() === undefined) this.race.forget();
    });
  }

  /** Each key the list sees, before the feature. True: an arrow's repeat, which moves nothing itself. */
  see(event: InputEvent): boolean {
    const along = event.action === 'up' || event.action === 'down';
    return this.race.see(event, along && this.long());
  }

  /** The focus went elsewhere in the list by itself. */
  stop(): void {
    this.race.stop();
  }

  /** The list goes: nothing of the race is left to run. */
  leave(): void {
    this.unwatch();
    this.race.stop();
    this.resting?.();
    this.unhold?.();
  }

  /** The lines to render, during the race and until the window is whole again; else undefined. */
  window(count: number, g: Geometry): IndexRange | undefined {
    const { list, room, tools } = this;
    if (room === undefined) return undefined;
    const visible = tools.visibleLines(list.offset, count, g);
    if (room === 0 && list.lines !== null && tools.holds(list.lines, visible)) return list.lines;
    return linesAround(visible, tools.lineCount(count, g), room);
  }

  /** In render: the indexes to render for the ones `shown`. */
  pool(before: SlotMap, shown: readonly number[], count: number): readonly number[] {
    if (this.room === undefined) return shown;
    if (this.racing) shown.forEach((index) => before.has(index) || this.passing.add(index));
    return keepPool(before, shown, count);
  }

  passes(index: number): boolean {
    return this.passing.has(index);
  }

  /** A list to race through: long, and able to say where it is. */
  private long(): boolean {
    const { items, props } = this.list;
    return props.pillText !== undefined && props.type !== 'row' && items.length > PILL_MIN_COUNT;
  }

  /** A line, a screen or more, in the same column; never out of the list. */
  private step(action: ArrowAction, heldMs: number, sinceMs: number): boolean {
    const { list, tools } = this;
    const { geometry: g, engine } = list;
    const at: FocusTarget | null = engine.focused.get();
    const index = list.focusedIndex();
    if (at === null || index === undefined || g === null || !this.long()) return false;
    const count = list.items.length;
    const lines = tools.lineCount(count, g);
    const by = raceLines(heldMs, lines, Math.floor(g.viewport / g.pitch), sinceMs);
    const line = tools.lineOf(index, g);
    const to = Math.min(lines - 1, Math.max(0, action === 'up' ? line - by : line + by));
    if (to === line) return false;
    this.resting?.();
    if (!this.racing) {
      this.racing = true;
      this.room = 0;
      cancelAnimationFrame(list.frame);
      list.frame = 0;
      this.unhold ??= list.images?.hold();
      // The input source sets it on a repeat, and takes it off after the key-up, ours too (05 §2.9).
      document.documentElement.setAttribute(tools.repeating, '');
    }
    const next = Math.min(count - 1, index + (to - line) * g.columns);
    engine.focus(at.id, { index: next, source: 'keys' });
    return true;
  }

  /**
   * The focus rests: the pictures may come, and the tiles that raced past are drawn whole, the focused
   * line's first, then the rest of the screen's, then one line more either side a time (§6).
   */
  private rested(): void {
    this.unhold?.();
    this.unhold = undefined;
    this.racing = false;
    this.fill();
    this.grow();
  }

  /** The next tiles to draw whole; false when none is left. */
  private fill(): boolean {
    const { list, passing, tools } = this;
    const { geometry: g } = list;
    if (g === null || passing.size === 0) return false;
    const index = list.focusedIndex();
    const line = index === undefined ? -1 : tools.lineOf(index, g);
    const own = [...passing].filter((at) => tools.lineOf(at, g) === line);
    if (own.length > 0) own.forEach((at) => passing.delete(at));
    else passing.clear();
    list.render();
    return true;
  }

  private grow(): void {
    const { list } = this;
    const { geometry: g } = list;
    if (this.room === undefined || g === null) return;
    list.frame = requestAnimationFrame(() => {
      list.frame = requestAnimationFrame(() => {
        list.frame = 0;
        if (this.room === undefined) return;
        if (!this.fill()) {
          this.room += 1;
          list.refresh();
          if (this.room >= this.tools.overscan(g)) this.room = undefined;
        }
        this.grow();
      });
    });
  }
}
