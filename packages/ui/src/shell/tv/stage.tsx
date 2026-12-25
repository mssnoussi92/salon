// The words on the wall over a list of the TV (UI-21; 05 §3.2, §3.6, §4.6, §4.7), and where such a screen's
// parts stand on the frame (tv-frame.tsx, whose still layer is behind them). The words are a small layer of
// their own, and a move writes their text, not the page.
import type { LanguageChip } from '@salon/core/domain';
import type { Clock, Unsubscribe } from '@salon/core/ports';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { cx } from '../../components/control.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import styles from './tv.module.css';

/** Where the screens stand on the stage (05 §3.2): the page, its two columns, Sort and ⋯. */
export const TV_PLACES = {
  page: styles.page,
  rail: styles.rail,
  main: styles.main,
  inList: styles.inList,
  inGrid: styles.inGrid,
  tools: styles.tools,
  choices: styles.choices,
};

/** What the wall says: one title and one line of facts (05 §3.6), the language chips after them. */
export interface WallWords {
  readonly title: string;
  readonly facts: string;
  readonly chips?: readonly LanguageChip[];
}

const NO_CHIPS: readonly LanguageChip[] = [];

/** Arabic letters, and the forms they are joined in. */
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/;

/** The title's sizes on one line, in rem (05 §2.4): the largest that fits its room, else two small lines. */
const TITLE_SIZES = [5.25, 3.5] as const;

/** Between the title, the facts and the chips on one line, in TV px (.facts and .chips' margins). */
const BETWEEN = 60;

/** How often a word that waits for a held key looks again whether it was let go. */
const WAIT_MS = 100;

/**
 * The wall's words, written by hand: they change in the frame of the focus (05 §2.9), so they go with the
 * key, on their own small layer, and wait while an arrow is held (05 §4.7).
 */
export class WallBoard {
  readonly node = document.createElement('div');
  private readonly title = document.createElement('p');
  private readonly name = document.createTextNode('');
  private readonly facts = document.createTextNode('');
  private readonly end = document.createElement('div');
  private readonly draw: ((chips: readonly LanguageChip[], into: HTMLElement) => void) | undefined;
  private readonly clock: Pick<Clock, 'after'>;
  private readonly ruler: CanvasRenderingContext2D | null;
  private room: number;
  private readonly sizes: ResizeObserver | undefined;
  private said = { title: '', facts: '', chips: '' };
  private waiting: Unsubscribe | undefined;
  private next: (() => WallWords) | undefined;

  /**
   * `room`: how far the words go, in TV px (05 §3.6). `line`: the facts stand beside the title, so it has
   * what they leave. `draw`: writes the language chips, where the screen has some.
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
    const name = document.createElement('bdi');
    name.dir = 'auto';
    name.className = UTILITY_CLASSES.truncate;
    name.append(this.name);
    this.title.append(name);
    const facts = document.createElement('p');
    facts.className = styles.facts ?? '';
    facts.append(this.facts);
    this.end.className = styles.chips ?? '';
    this.node.append(this.title, facts, this.end);
    // In TV px: the canvas knows nothing of the root's size, and the proportions are the same.
    this.ruler = document.createElement('canvas').getContext('2d');
    if (this.ruler !== null) {
      this.ruler.font = `600 100px ${getComputedStyle(document.documentElement).fontFamily}`;
    }
    this.fit('');
    if (line && typeof ResizeObserver === 'function') this.sizes = this.watch(facts, room);
  }

  /**
   * On one line, what the facts and the chips leave of it: the widths as the browser has just laid them
   * out, told before it draws, so nothing is asked for in the key's frame.
   */
  private watch(facts: Element, most: number): ResizeObserver {
    const widths = new Map<Element, number>();
    const width = (of: Element): number => widths.get(of) ?? 0;
    const observer = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) widths.set(target, contentRect.width);
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const left = ((width(this.node) - width(facts) - width(this.end)) / rem) * 16 - BETWEEN;
      this.room = Math.min(most, left);
      this.fit(this.said.title);
    });
    for (const each of [this.node, facts, this.end]) observer.observe(each);
    return observer;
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
    this.sizes?.disconnect();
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
      this.name.data = title;
      this.fit(title);
    }
    if (facts !== this.said.facts) this.facts.data = facts;
    if (codes !== this.said.chips) this.draw?.(chips, this.end);
    this.said = { title, facts, chips: codes };
  }

  /** Measured on a canvas, once: no layout is asked for in the key's frame. */
  private fit(title: string): void {
    const arabic = ARABIC.test(title);
    // The width of a title of 1 TV px, with the look's tracking, which Arabic letters don't have.
    const width =
      this.ruler === null ? 0 : this.ruler.measureText(title).width * (arabic ? 0.01 : 0.0096);
    const at = TITLE_SIZES.findIndex((rem) => width * rem * 16 <= this.room);
    const step = at === 0 ? undefined : at === 1 ? styles.small : styles.inTwo;
    const look = cx(styles.title, step, arabic && styles.arabic);
    if (this.title.className !== look) this.title.className = look;
  }
}
