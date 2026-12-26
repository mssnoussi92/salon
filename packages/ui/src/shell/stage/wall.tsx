// The words on the wall (UI-13b; 05 §2.4, §3.6; DESIGN.md §2, §5, §7): the title, what stands under it
// and the wall's own keys, from what the screen says with `useWall`. The TV's frame and the laptop's draw it
// (shell/tv, shell/desktop). How far each line goes is the frame's (`--title-w`, `--line-w`): the
// words stop where the lamp's light begins.
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { Skeleton } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { lineDir } from '../../i18n/bidi.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import type { Stage, WallSays, YieldingLine } from './types.ts';
import styles from './wall.module.css';

/** Between the notice (-0.5) and the screen (0) in the engine's root column (DESIGN.md §5). */
const WALL_ORDER = -0.25;

/**
 * A `reveal` for what stands over the table (05 §5.3 rule 4): reached by the keys it shows the page from
 * its top, the whole wall and not the one key. A TV's page never scrolls.
 */
export function toTop(_at: FocusTarget, source: FocusSource): void {
  if (source === 'keys') window.scrollTo(0, 0);
}

/**
 * The sizes a title takes, the largest first, and whether it keeps to one line there (05 §2.4): two lines
 * at most, but one in a section (`size: 2`) and, until its smallest, on a series' page (05 §4.9). The last
 * is for a wall so full that even two of the smallest would push its keys onto the table.
 */
const ONE_TITLE = [
  [styles.wall1, false],
  [styles.wall2, false],
  [styles.display, false],
  [styles.display, true],
] as const;
const SERIES_TITLE = [
  [styles.wall1, true],
  [styles.wall2, true],
  [styles.display, false],
  [styles.display, true],
] as const;
const SECTION_TITLE = [
  [styles.wall2, true],
  [styles.display, true],
] as const;

/** Between the lowest thing on the wall and the table, in px: a key's ring is whole there. */
const CLEAR = 8;

/**
 * One title per screen. It takes the first size that holds it whole and that leaves what stands under it
 * over the table (DESIGN.md §7); at its smallest it ends with an ellipsis.
 */
function Title({ says, top }: { readonly says: WallSays; readonly top: Stage['tableTop'] }) {
  const { title, size } = says;
  const ref = useRef<HTMLHeadingElement>(null);
  // On every change of the words, not of the title's alone: a plot or a thread takes its room.
  useLayoutEffect(() => {
    const el = ref.current;
    const column = el?.parentElement;
    // The frame's block, which ends where the table begins: it holds the words, and they the column.
    const wall = column?.parentElement?.parentElement;
    if (!el || !column || !wall || size === 'code') return undefined;
    const steps = size === 2 ? SECTION_TITLE : top === 660 ? SERIES_TITLE : ONE_TITLE;
    /** The words' box as the last fit left it: measured again only when something else changed it. */
    let fitted = '';
    const sizeOf = (box: DOMRect): string => `${String(box.width)} ${String(box.height)}`;
    const fit = (): void => {
      // Arabic letters go higher and lower, and are joined (05 §7.8). `:dir()` is too new for the floor.
      const tall = getComputedStyle(el).direction === 'rtl' && styles.arabic;
      for (const [step, one] of steps) {
        el.className = cx(styles.title, step, one && styles.oneLine, tall);
        // By whole lines: a glyph's own box (1.185 em in Rubik) is taller than these line heights.
        const line = parseFloat(getComputedStyle(el).lineHeight);
        const whole = step === styles.display || el.scrollHeight - el.clientHeight < line / 2;
        const box = column.getBoundingClientRect();
        // Kept from this read: the box is not read again once the size is chosen.
        fitted = sizeOf(box);
        const room = wall.getBoundingClientRect().bottom - box.bottom;
        if (whole && room >= CLEAR) break;
      }
    };
    fit();
    // The font may come after the first paint, and the window changes its size.
    if (document.fonts?.status === 'loading') void document.fonts.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => {
      // It calls once as it begins, with the size just fitted.
      if (sizeOf(column.getBoundingClientRect()) !== fitted) fit();
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, [says, size, top]);
  return (
    <h1 ref={ref} dir={lineDir(title)} class={cx(styles.title, size === 'code' && styles.small)}>
      {title}
    </h1>
  );
}

/** One stop for the keys, which opens the whole of it (05 §4.8). */
function Plot({ plot }: { readonly plot: NonNullable<WallSays['plot']> }) {
  const ref = useControl('plot', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.plot,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      onClick={plot.onOpen}
    >
      {/* `dir` on the box that cuts it: its ellipsis falls at the text's own end. */}
      <span class={cx(styles.plotText, plot.lines === 3 && styles.three)} dir="auto">
        {plot.text}
      </span>
    </button>
  );
}

/** The plot's lines while the details load (05 §4.8): the room they will take. */
function PlotWaiting({ lines }: { readonly lines: 2 | 3 }) {
  return (
    <div class={cx(styles.plot, styles.waiting)} aria-hidden="true">
      {lines === 3 && <Skeleton shape="text" class={styles.waitingLine} />}
      <Skeleton shape="text" class={styles.waitingLine} />
      <Skeleton shape="text" short class={styles.waitingLine} />
    </div>
  );
}

/** The thread, and its words beside it: they carry the value, the thread says nothing to a reader. */
function Progress({ progress }: { readonly progress: NonNullable<WallSays['progress']> }) {
  const { at, words } = progress;
  return (
    <div class={cx(styles.progress, words !== undefined && styles.hasWords)}>
      <Thread at={at} size="player" class={styles.thread} />
      {words !== undefined && (
        <p class={styles.threadWords} dir={lineDir(words)}>
          {words}
        </p>
      )}
    </div>
  );
}

/** A part cut shorter than this says nothing any more ("D…"): it goes. */
const STUMP_EM = 4;

/** A line whose middle gives way (types.ts). */
function Yielding({ line }: { readonly line: YieldingLine }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const middle = ref.current;
    const column = middle?.parentElement?.parentElement;
    if (!middle || !column) return undefined;
    const parts = [...middle.children].filter((each) => each instanceof HTMLElement);
    const fit = (): void => {
      for (const part of parts) part.hidden = false;
      for (const part of [...parts].reverse()) {
        if (middle.scrollWidth <= middle.clientWidth) return;
        const least = STUMP_EM * parseFloat(getComputedStyle(middle).fontSize);
        if (part === parts[0] && middle.clientWidth >= least) return;
        part.hidden = true;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(column);
    return () => observer.disconnect();
  }, [line]);
  return (
    <>
      <span class={styles.before}>{line.before}</span>
      <span ref={ref} class={styles.gives}>
        {line.gives.map((part, i) => (
          <span key={i}>{part}</span>
        ))}
      </span>
      <span class={styles.after}>{line.after}</span>
    </>
  );
}

export interface WallProps {
  readonly says: WallSays;
  readonly top: Stage['tableTop'];
  /** The top screen's: the wall's own is inside it, so that Back gives its keys their focus back. */
  readonly scope: string;
  /** A dialog is over it. */
  readonly covered: boolean;
}

export function Wall({ says, top, scope, covered }: WallProps) {
  const { facts, sentence, chips, plot, progress, keys } = says;
  // Over a poster grid everything stands on the title's line (05 §4.7).
  const inline = top === 270;
  const lines = facts === undefined ? [] : [facts].flat();
  // Over a series' two lines of facts, under a film's one (05 §4.8, §4.9).
  const first = inline || lines.length > 1;
  const chipLine = chips !== undefined && <div class={styles.chips}>{chips}</div>;
  return (
    <FocusScope scope={`${scope}/wall`} order={WALL_ORDER}>
      <div
        class={cx(styles.words, inline && styles.inline, plot !== undefined && styles.full)}
        aria-hidden={covered ? true : undefined}
      >
        <FocusZone
          id="says"
          layout="column"
          rememberLast={false}
          defaultChild={keys === undefined ? 'plot' : 'keys'}
          reveal={toTop}
          class={styles.column}
        >
          <Title says={says} top={top} />
          {says.size === 'code' && <p class={styles.code}>{says.code}</p>}
          {sentence !== undefined && (
            <p class={styles.sentence} dir={lineDir(sentence)}>
              {sentence}
            </p>
          )}
          {first && chipLine}
          {lines.map((line, i) => (
            <p
              key={i}
              class={cx(
                styles.facts,
                sentence !== undefined && styles.smallPrint,
                typeof line !== 'string' && styles.yields,
              )}
              {...(typeof line === 'string' ? { dir: lineDir(line) } : {})}
            >
              {typeof line === 'string' ? line : <Yielding line={line} />}
            </p>
          ))}
          {!first && chipLine}
          {plot?.waiting === true && <PlotWaiting lines={plot.lines} />}
          {plot !== undefined && plot.waiting !== true && <Plot plot={plot} />}
          {progress !== undefined && <Progress progress={progress} />}
          {keys !== undefined && (
            <FocusZone id="keys" layout="row" order={1} class={styles.keys}>
              {keys}
            </FocusZone>
          )}
        </FocusZone>
      </div>
    </FocusScope>
  );
}
