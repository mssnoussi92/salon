// The words on the wall (UI-13b; 05 §2.4, §3.6; DESIGN.md §2, §5, §7): the title, what stands under it
// and the wall's own keys, from what the screen says with `useWall`. The laptop's frame draws it
// (shell/desktop); the TV's will. How far each line goes is the frame's (`--title-w`, `--line-w`): the
// words stop where the lamp's light begins.
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { Thread } from '../../components/thread.tsx';
import { lineDir } from '../../i18n/bidi.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import type { Stage, WallSays } from './types.ts';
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

/** The title's sizes, the largest first (05 §2.4): the first it holds in is its own (DESIGN.md §7). */
const STEPS = [styles.wall1, styles.wall2, styles.display];

/**
 * One title per screen. It steps down until it holds: one line at its first size, then two, but for a
 * section's (`size: 2`) and a series', which keep to one line until their last size (05 §4.9).
 */
function Title({ says, series }: { readonly says: WallSays; readonly series: boolean }) {
  const { title, size } = says;
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || size === 'code') return undefined;
    const steps = size === 1 ? STEPS : STEPS.slice(1);
    const fit = (): void => {
      // Arabic letters go higher and lower, and are joined (05 §7.8). `:dir()` is too new for the floor.
      const tall = getComputedStyle(el).direction === 'rtl' && styles.arabic;
      for (const [i, step] of steps.entries()) {
        const last = i === steps.length - 1;
        const one = size === 2 || i === 0 || (series && !last);
        el.className = cx(styles.title, step, one && styles.oneLine, tall);
        // By whole lines: a glyph's own box (1.185 em in Rubik) is taller than these line heights.
        const line = parseFloat(getComputedStyle(el).lineHeight);
        if (el.scrollHeight - el.clientHeight < line / 2) break;
      }
    };
    fit();
    // The font may come after the first paint, and the window changes its size.
    void document.fonts?.ready.then(fit);
    const { parentElement } = el;
    if (typeof ResizeObserver !== 'function' || parentElement === null) return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(parentElement);
    return () => observer.disconnect();
  }, [title, size, series]);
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
      class={cx(styles.plot, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
      onClick={plot.onOpen}
    >
      {/* `dir` on the box that cuts it: its ellipsis falls at the text's own end. */}
      <span class={cx(styles.plotText, plot.lines === 3 && styles.three)} dir="auto">
        {plot.text}
      </span>
    </button>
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
  const lines = typeof facts === 'string' ? [facts] : (facts ?? []);
  // Over a series' two lines of facts, under a film's one (05 §4.8, §4.9).
  const first = inline || lines.length > 1;
  const chipLine = chips !== undefined && <div class={styles.chips}>{chips}</div>;
  return (
    <FocusScope scope={`${scope}/wall`} order={WALL_ORDER}>
      <div
        class={cx(styles.words, inline && styles.inline)}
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
          <Title says={says} series={top === 660} />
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
              class={cx(styles.facts, sentence !== undefined && styles.smallPrint)}
              dir={lineDir(line)}
            >
              {line}
            </p>
          ))}
          {!first && chipLine}
          {plot !== undefined && <Plot plot={plot} />}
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
