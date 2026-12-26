// What the film's and the series' pages share on the phone and the Fold (UI-16 b; 05 §2.14, §3.5, §4.8,
// §4.9): the title under the window and the line that takes its name once it has gone up, one line of
// facts, the plot's lines that open About, and the small keys of the slot.
import type { LanguageChip } from '@salon/core/domain';
import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { PlayabilityBadgeProps } from '../../components/badges.tsx';
import { cx, useControl } from '../../components/control.ts';
import { Skeleton } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useUiMode } from '../../shell/context.ts';
import { useTitleLine } from '../../shell/stage/use-stage.ts';
import { useMediaQuery, useTouchLayout, type TouchLayout } from '../../shell/touch-layout.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { MetaParts } from './meta.ts';
import styles from './page-parts.module.css';
import { genresOf, shortLength, WallChips } from './wall-words.tsx';

const KEY = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];

/** The Fold opened: two pages (05 §3.5). A narrower tablet has one, in the phone's order. */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';

/** How a page lies: the laptop's (`null`), one of touch's, and whether it is two pages. */
export function usePageLayout(): { readonly touch: TouchLayout | null; readonly pages: boolean } {
  const touch = useTouchLayout(useUiMode());
  const pages = useMediaQuery(touch === 'tablet' ? PAGES_QUERY : null, false);
  return { touch, pages };
}

/** Where the title's line ends, in px (05 §3.6). */
const LINE_END = { phone: 76, tablet: 88, landscape: 56 } as const;

/**
 * The line at the top (05 §4.8): ‹ Back and ⋯, over the window on an upright phone; it says the title only
 * once the page's own, `heading`, has gone up under it.
 */
export function usePageLine(props: {
  readonly title: string | undefined;
  readonly touch: TouchLayout;
  readonly heading: RefObject<HTMLElement>;
  readonly onMore: () => void;
}): void {
  const { title, touch, heading } = props;
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const el = heading.current;
    if (el === null || typeof IntersectionObserver !== 'function') return undefined;
    const end = LINE_END[touch];
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (last === undefined) return;
        setGone(!last.isIntersecting && last.boundingClientRect.top < end);
      },
      { rootMargin: `-${String(end)}px 0px 0px 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [heading, touch, title]);
  useTitleLine({
    title: gone && title !== undefined ? isolate(title) : '',
    over: touch === 'phone' && !gone,
    onMore: props.onMore,
  });
}

/** The title: `type-wall-1` on two lines at most; a longer one `type-display`, then an ellipsis (05 §2.4). */
export function PageTitle(props: {
  readonly text: string | undefined;
  readonly heading: RefObject<HTMLHeadingElement>;
}) {
  const { text, heading } = props;
  useLayoutEffect(() => {
    const el = heading.current;
    if (el === null || text === undefined) return undefined;
    const fit = (): void => {
      // Arabic letters go higher and lower, and are joined (05 §7.8). `:dir()` is too new for the floor.
      const tall = getComputedStyle(el).direction === 'rtl' && styles.arabic;
      el.className = cx(styles.title, tall);
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (el.scrollHeight - el.clientHeight >= line / 2) {
        el.className = cx(styles.title, styles.long, tall);
      }
    };
    fit();
    // The font may come after the first paint, and folding changes the room.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, [heading, text]);
  if (text === undefined) return <Skeleton shape="text" short class={styles.titleWaits} />;
  return (
    <h1 ref={heading} class={styles.title} dir="auto">
      {text}
    </h1>
  );
}

/**
 * One line of facts, apart from each other: the year, the length, two genres, the rating with its star, then
 * the account when there are several. The chips go before them (a series, its star not lit) or under them (a film).
 */
export function Facts(props: {
  readonly meta: MetaParts;
  readonly chips: readonly LanguageChip[];
  readonly badge?: PlayabilityBadgeProps | null;
  readonly chipsFirst?: boolean;
}) {
  const translator = useTranslator();
  const { t, format } = translator;
  const account = useAccountName();
  const { meta, chips, badge = null, chipsFirst = false } = props;
  const { year, durationMs, genre, rating } = meta;
  const some = [year, durationMs, genre, rating].some((part) => part !== undefined);
  const marks = (chips.length > 0 || badge !== null) && <WallChips chips={chips} badge={badge} />;
  const known = some || account !== null;
  return (
    <>
      {(known || (chipsFirst && marks !== false)) && (
        <p class={styles.facts}>
          {chipsFirst && marks !== false && <span class={styles.chips}>{marks}</span>}
          {year !== undefined && <span>{String(year)}</span>}
          {durationMs !== undefined && <span>{shortLength(durationMs, translator)}</span>}
          {genre !== undefined && <bdi dir="auto">{genresOf(genre, 2)}</bdi>}
          {rating !== undefined && (
            <span class={cx(styles.rating, !chipsFirst && styles.starred)}>
              <span aria-hidden="true">
                <Icon name="star-filled" size="inline" />
                {format.number(rating)}
              </span>
              <span class={UTILITY_CLASSES.visuallyHidden}>
                {t('movie.rating.name', format.number(rating))}
              </span>
            </span>
          )}
          {account !== null && <bdi dir="auto">{account}</bdi>}
        </p>
      )}
      {!chipsFirst && marks !== false && <p class={cx(styles.facts, styles.chips)}>{marks}</p>}
    </>
  );
}

/** The plot, cut after its lines: a tap opens the whole of it (05 §4.8). Their skeleton while it loads. */
export function Plot(props: {
  readonly text: string;
  readonly lines: 2 | 3;
  readonly waits: boolean;
  readonly onOpen: () => void;
}) {
  const { text, lines, waits } = props;
  if (waits) {
    return (
      <div class={cx(styles.plot, styles.waits)} aria-hidden="true">
        {lines === 3 && <Skeleton shape="text" class={styles.waitLine} />}
        <Skeleton shape="text" class={styles.waitLine} />
        <Skeleton shape="text" short class={styles.waitLine} />
      </div>
    );
  }
  return <PlotKey text={text} lines={lines} onOpen={props.onOpen} />;
}

function PlotKey(props: {
  readonly text: string;
  readonly lines: 2 | 3;
  readonly onOpen: () => void;
}) {
  const ref = useControl('plot', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.plot, ...KEY)}
      aria-haspopup="dialog"
      onClick={props.onOpen}
    >
      <span class={cx(styles.plotText, props.lines === 3 && styles.three)} dir="auto">
        {props.text}
      </span>
    </button>
  );
}

/** A small key of the slot's second line: its icon over its word (05 §4.8). */
export function SlotSmall(props: {
  readonly id: string;
  readonly order: number;
  readonly icon: IconName;
  readonly label: string;
  /** A switch, and whether it is on. */
  readonly pressed?: boolean;
  readonly onPress: () => void;
}) {
  const { pressed } = props;
  const ref = useControl(props.id, { order: props.order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.small, pressed === true && styles.lit, ...KEY)}
      aria-pressed={pressed === undefined ? undefined : pressed ? 'true' : 'false'}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
      <span>{props.label}</span>
    </button>
  );
}

/** The page's two halves on the Fold, one after the other elsewhere. */
export function Halves(props: {
  readonly pages: boolean;
  readonly first: ComponentChildren;
  readonly second: ComponentChildren;
  /** The first page stays in sight while the second goes by: a series' episodes. */
  readonly still?: boolean;
}) {
  const { pages, first, second } = props;
  if (!pages) {
    return (
      <>
        {first}
        {second}
      </>
    );
  }
  return (
    <div class={styles.halves}>
      <div class={cx(styles.first, props.still === true && styles.still)}>{first}</div>
      <div class={styles.second}>{second}</div>
    </div>
  );
}
