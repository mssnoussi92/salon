// Previous film and Next film (US-70; 05 §4.11.8): the buttons beside the film on screen, each only
// while there is a film that way, so none leads nowhere. On TV and the desktop "|‹ Previous" and
// "Next ›|", after the track menus and before ⋯; where the row has no room for their words (French,
// with both menus) they keep their icons (`useWordsFit`). On the phone and the tablet, round buttons
// just before Full screen, as the swipe does. Each names the film it opens for screen readers.
import { writable, type PlaybackTracks, type ReadableStore } from '@salon/core/ports';
import { useLayoutEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import type { FilmsBeside } from './films.ts';
import type { PlayerModel } from './player-model.ts';
import styles from './player.module.css';

const ALONE: ReadableStore<FilmsBeside> = writable<FilmsBeside>({ previous: null, next: null });

/** The films beside the one on screen; none for an episode, a channel, or with no list. */
export const useFilmsBeside = (model: PlayerModel): FilmsBeside =>
  useStore(model.films?.beside ?? ALONE);

/** The local focus ID of each button. */
export const STEP_IDS = { previous: 'previous-film', next: 'next-film' } as const;

const WAYS = {
  previous: {
    step: -1,
    icon: 'previous-film',
    word: 'player.film.previous',
    name: 'player.film.previous.to',
  },
  next: { step: 1, icon: 'next-episode', word: 'player.film.next', name: 'player.film.next.to' },
} as const;

type Way = keyof typeof WAYS;

interface StepButtonProps {
  readonly model: PlayerModel;
  readonly way: Way;
  readonly title: string;
  readonly order: number;
}

function StepButton({ model, way, title, order }: StepButtonProps) {
  const { t } = useTranslator();
  const ref = useFocusItem(STEP_IDS[way], { order });
  const { step, icon, word, name } = WAYS[way];
  const words = model.uiMode !== 'touch';
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.button,
        words && styles.pill,
        words && styles.step,
        words && way === 'next' && styles.stepNext,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-label={t(name, title)}
      onClick={() => model.stepFilm(step)}
    >
      <Icon name={icon} size="feature" />
      {words && <span class={styles.pillWord}>{t(word)}</span>}
    </button>
  );
}

/** Both buttons, at `order` and just after it by keys. */
export function FilmSteps(props: { readonly model: PlayerModel; readonly order?: number }) {
  const { model, order = 0 } = props;
  const { previous, next } = useFilmsBeside(model);
  return (
    <>
      {previous !== null && (
        <StepButton model={model} way="previous" title={previous.item.title} order={order} />
      )}
      {next !== null && (
        <StepButton model={model} way="next" title={next.item.title} order={order + 1} />
      )}
    </>
  );
}

/**
 * Whether Previous and Next keep their words in a film's button row (05 §4.11.8): while the end of
 * the row (the menus, the two, ⋯) fits beside the transport, which stays in the middle. Measured,
 * as the words differ by language and the menus by what they say, at each one's full width
 * (`data-measuring`: a menu's value is cut when short of room); `data-tight` on the row drops the
 * words (player.module.css). `part` is the end of the row, its last part.
 */
export function useWordsFit(
  model: PlayerModel,
  part: { readonly current: HTMLElement | null },
): void {
  const { locale } = useTranslator();
  const { previous, next } = useFilmsBeside(model);
  const tracks: PlaybackTracks = useStore(model.tracks);
  const beside = `${String(previous !== null)} ${String(next !== null)}`;
  useLayoutEffect(() => {
    const end = part.current;
    const host = end?.parentElement ?? null;
    const middle = host?.querySelector<HTMLElement>(`.${styles.buttons ?? ''}`) ?? null;
    if (end === null || host === null || middle === null) return undefined;
    const measure = (): void => {
      host.removeAttribute('data-tight');
      host.setAttribute('data-measuring', '');
      const first = end.firstElementChild?.getBoundingClientRect();
      const last = end.lastElementChild?.getBoundingClientRect();
      host.removeAttribute('data-measuring');
      if (first === undefined || last === undefined) return;
      const needs = Math.max(first.right, last.right) - Math.min(first.left, last.left);
      const { marginLeft, marginRight } = getComputedStyle(middle);
      const taken =
        middle.offsetWidth + (parseFloat(marginLeft) || 0) + (parseFloat(marginRight) || 0);
      if (needs > (host.clientWidth - taken) / 2) host.setAttribute('data-tight', '');
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [part, beside, tracks, locale]);
}
