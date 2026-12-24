// The TV's stage behind a list (UI-21; 05 §2.12 to §2.14, §3.2, §3.6): the wall with the lamp's light,
// the table, the wall's words. A first drawing of UI-13b's stage for Live TV, Movies and Series, made so
// that the TV has nothing to draw again when the focus moves: what never changes is one still layer, the
// words are a small one of their own, and a move writes their text, not the page.
import type { LanguageChip } from '@salon/core/domain';
import type { Clock, Unsubscribe } from '@salon/core/ports';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { useLayoutEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import type { StageLight } from '../stage/types.ts';
import styles from './stage.module.css';

export { styles as tvStyles };

export interface TvStageProps {
  readonly light: StageLight;
  /** 05 §3.2: 270 over a poster grid, 376 over a list. */
  readonly tableTop: 270 | 376;
}

/** The wall, its light and the table: one layer, drawn once. */
export function TvStage({ light, tableTop }: TvStageProps) {
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset['light'] = light;
    return () => {
      delete dataset['light'];
    };
  }, [light]);
  return (
    <div class={cx(styles.stage, tableTop === 270 ? styles.grid : styles.list)} aria-hidden="true">
      <div class={styles.wall} data-stage="wall" />
      <div class={styles.light} data-stage="light" />
      <div class={styles.table} data-stage="table" />
    </div>
  );
}

/** What the wall says: one title and one line of facts (05 §3.6), the language chips after them. */
export interface WallWords {
  readonly title: string;
  readonly facts: string;
  readonly chips?: readonly LanguageChip[];
}

const NO_CHIPS: readonly LanguageChip[] = [];

/** The title's sizes, in rem (05 §2.4): the largest that fits its room, else the last one, cut. */
const TITLE_SIZES = [5.25, 3.5] as const;

/** How often a word that waits for a held key looks again whether it was let go. */
const WAIT_MS = 100;

/**
 * The wall's words, written by hand: they change in the frame of the focus (05 §2.9), so they go with the
 * key, on their own small layer, and wait while an arrow is held (05 §4.7).
 */
export class WallBoard {
  readonly node = document.createElement('div');
  private readonly title = document.createElement('p');
  private readonly name = document.createElement('bdi');
  private readonly facts = document.createElement('p');
  private readonly end = document.createElement('div');
  private readonly draw: ((chips: readonly LanguageChip[], into: HTMLElement) => void) | undefined;
  private readonly clock: Pick<Clock, 'after'>;
  private readonly ruler: CanvasRenderingContext2D | null;
  private readonly room: number;
  private readonly family: string;
  private said = { title: '', facts: '', chips: '' };
  private size = 0;
  private waiting: Unsubscribe | undefined;
  private next: (() => WallWords) | undefined;

  /**
   * `room`: how far the title goes, in TV px (05 §3.6). `line`: the facts stand beside it. `draw`: writes
   * the language chips, where the screen has some.
   */
  constructor(
    clock: Pick<Clock, 'after'>,
    room: number,
    line: boolean,
    draw?: (chips: readonly LanguageChip[], into: HTMLElement) => void,
  ) {
    this.clock = clock;
    this.room = room;
    this.draw = draw;
    this.node.className = cx(styles.words, line ? styles.oneLine : styles.twoLines);
    this.node.setAttribute('aria-hidden', 'true');
    this.node.dataset['stage'] = 'words';
    this.name.dir = 'auto';
    this.title.append(this.name);
    this.facts.className = styles.facts ?? '';
    this.end.className = styles.chips ?? '';
    this.node.append(this.title, this.facts, this.end);
    this.ruler = document.createElement('canvas').getContext('2d');
    this.family = getComputedStyle(document.documentElement).fontFamily;
    this.fit('');
  }

  /** Says `words()` now, or when the held key is let go. */
  say(words: () => WallWords): void {
    this.next = words;
    if (this.waiting === undefined) this.write();
  }

  leave(): void {
    this.waiting?.();
    this.waiting = undefined;
    this.next = undefined;
  }

  private write(): void {
    if (this.next === undefined) return;
    if (document.documentElement.hasAttribute(KEY_REPEAT_ATTRIBUTE)) {
      this.waiting = this.clock.after(WAIT_MS, () => {
        this.waiting = undefined;
        this.write();
      });
      return;
    }
    const { title, facts, chips = NO_CHIPS } = this.next();
    const codes = chips.join(' ');
    if (title !== this.said.title) {
      this.name.textContent = title;
      this.fit(title);
    }
    if (facts !== this.said.facts) this.facts.textContent = facts;
    if (codes !== this.said.chips) this.draw?.(chips, this.end);
    this.said = { title, facts, chips: codes };
  }

  /** Measured on a canvas: no layout is asked for in the key's frame. */
  private fit(title: string): void {
    const at = this.ruler === null ? 0 : TITLE_SIZES.findIndex((size) => this.fits(title, size));
    const size = at < 0 ? TITLE_SIZES.length - 1 : at;
    if (size === this.size && this.title.className !== '') return;
    this.size = size;
    this.title.className = cx(styles.title, size > 0 && styles.small);
  }

  private fits(title: string, rem: number): boolean {
    const { ruler } = this;
    if (ruler === null) return true;
    // In TV px: the canvas knows nothing of the root's size, and the proportions are the same.
    ruler.font = `600 ${rem * 16}px ${this.family}`;
    return ruler.measureText(title).width * 0.96 <= this.room;
  }
}
