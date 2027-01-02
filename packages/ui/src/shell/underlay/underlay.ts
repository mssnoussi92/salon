// The page over the Android app's picture (AND-05a; ADR-0021 §1, §4, §6; 05 §3.7). The app draws the film
// under the page: the page is clear where the picture is, tells the app where that is (`player.layout`), and
// keeps clear of what the app says is covered (`insets`). `@salon/ui/underlay`: the Android build alone
// imports it, with its stylesheet, so nothing of it is in the web's.
//
// What covers the window, so that nobody ever sees an empty one:
// - something plays (paused, and while it waits for data, too): the picture, and around it the page's own
//   colour. Until the stream's first picture, and between two of them, the app keeps its place black;
// - anything else, a start, a zap, a new try, a failure, the end: the page, closed again at the render that
//   shows that state, whatever the app does meanwhile.
//
// Measured when something may have moved it (a render of the player's screen, the window, the covered edges,
// the size of the picture or of the table), once per frame at most, and said only when it has changed.
import type { NativePlayerCommand, NativeRect } from '@salon/core/ports';
import type { VideoSlot } from '../types.ts';
import './underlay.css';

/** `player.layout`, without what the bridge adds. */
export type PictureLayout = Omit<
  Extract<NativePlayerCommand, { readonly type: 'player.layout' }>,
  'type' | 'id'
>;

/** What the system's bars and the camera cover, in the window's own pixels (`insets`). */
export interface CoveredEdges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface Underlay {
  /** In place of the slot with the `<video>`, for the shell. */
  readonly video: VideoSlot;
  /** The app's `insets`: the margins of every touch screen follow them (styles/tokens.css). */
  cover(edges: CoveredEdges): void;
  /** What the app holds of the film that plays, for the seek bar; undefined for none. */
  hold(range: { readonly fromSec: number; readonly toSec: number } | undefined): void;
  dispose(): void;
}

/** On the page's root while the picture is to be seen, on the player's screen and on the picture's place. */
const ROOT = 'data-underlay';
const SCREEN = 'data-underlay-screen';
const STAGE = 'data-underlay-stage';

/** The table, where it stands over the foot of the picture, while it shows (table-frame.tsx). */
const TABLE = '[data-covers][data-on]';
/** From it to the subtitles: 34 TV px on the TV (05 §4.11.1), elsewhere as on the web (player.module.css). */
const aboveTableRem = (root: HTMLElement): number => (root.dataset['ui'] === 'tv' ? 2.125 : 0.75);
/** With nothing there: a share of the picture's height, as Android's players have it. */
const FOOT_SHARE = 0.08;

/**
 * The subtitles' letters: the app's usual ones are this share of the height that a 16:9 picture has in the
 * place (Stage.kt `letters`; Media3's `DEFAULT_TEXT_SIZE_FRACTION`), and never smaller than the page's own text, `type-body`, 1 rem on touch. So
 * they grow on an upright phone alone, whose picture is a third of the screen; a TV's are 58 px of 1080.
 */
const LETTERS_SHARE = 0.0533;
/** The contract's limit (`player.layout`). */
const MOST = 300;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** `place` says it to the app, and is called at once: the app has a place before the first load. */
export function createUnderlay(place: (layout: PictureLayout) => void): Underlay {
  const root = document.documentElement;
  let stage: HTMLElement | null = null;
  let table: Element | null = null;
  let edges: CoveredEdges | null = null;
  let held: Parameters<Underlay['hold']>[0];
  let said = '';
  let frame = 0;

  // A box ends on the whole pixel that Chromium paints it to.
  const pixels = (css: number): number => Math.round(css * window.devicePixelRatio);

  const say = (rect: NativeRect | null, lift: number, size = 100): void => {
    const layout: PictureLayout = { rect, fit: 'contain', subtitles: { lift, size } };
    const text = JSON.stringify(layout);
    if (text === said) return;
    said = text;
    place(layout);
  };

  const measure = (): void => {
    if (stage === null) return;
    const box = stage.getBoundingClientRect();
    const [x, y] = [pixels(box.left), pixels(box.top)];
    const rect = { x, y, w: pixels(box.right) - x, h: pixels(box.bottom) - y };
    // The window's own size is cut to whole CSS pixels.
    const whole =
      x <= 0 && y <= 0 && box.right > window.innerWidth - 1 && box.bottom > window.innerHeight - 1;
    const over = table === null ? 0 : box.bottom - table.getBoundingClientRect().top;
    const rem = parseFloat(getComputedStyle(root).fontSize);
    const lift =
      over > 0 ? pixels(over + aboveTableRem(root) * rem) : Math.round(rect.h * FOOT_SHARE);
    const usual = LETTERS_SHARE * Math.min(box.height, (box.width * 9) / 16);
    const size = Math.ceil((100 * rem) / usual);
    say(whole ? null : rect, Math.min(lift, rect.h), Math.max(100, Math.min(size, MOST)));
  };
  const later = (): void => {
    if (frame !== 0 || stage === null) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  };
  const sizes = new ResizeObserver(later);

  const cover = (): void => {
    if (edges === null) return;
    for (const side of SIDES) {
      const css = edges[side] / window.devicePixelRatio;
      root.style.setProperty(`--inset-${side}`, `${css.toFixed(2)}px`);
    }
    later();
  };
  // The Fold's two screens may have pixels of two sizes.
  const resized = (): void => {
    cover();
    later();
  };
  window.addEventListener('resize', resized);

  const show = (
    screen: HTMLElement | null,
    nextStage: HTMLElement | null,
    plays: boolean,
  ): void => {
    const open = nextStage !== null && plays;
    screen?.setAttribute(SCREEN, '');
    nextStage?.setAttribute(STAGE, '');
    root.toggleAttribute(ROOT, open);
    const nextTable = screen?.querySelector(TABLE) ?? null;
    const other = nextStage !== stage;
    if (other || nextTable !== table) {
      sizes.disconnect();
      if (nextStage !== null) sizes.observe(nextStage);
      if (nextTable !== null) sizes.observe(nextTable);
    }
    [stage, table] = [nextStage, nextTable];
    // At once for a new screen, whose film is on its way.
    if (other) measure();
    else later();
  };

  say(null, Math.round(window.innerHeight * window.devicePixelRatio * FOOT_SHARE));
  return {
    video: {
      element: null,
      under: {
        show,
        buffered: {
          get length() {
            return held === undefined ? 0 : 1;
          },
          start: () => held?.fromSec ?? 0,
          end: () => held?.toSec ?? 0,
        },
      },
    },
    hold(range) {
      held = range;
    },
    cover(next) {
      edges = next;
      cover();
    },
    dispose() {
      show(null, null, false);
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resized);
      for (const side of SIDES) root.style.removeProperty(`--inset-${side}`);
    },
  };
}
