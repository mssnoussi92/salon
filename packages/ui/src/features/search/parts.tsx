// What Search's looks share (US-37, UI-10; 05 §4.10): the page's (search-screen.tsx) and the TV's
// (tv-search.tsx). The words of a card, the line that says what isn't searched whole, what stands in the
// results' place, and where a list starts when its cards change.
import type { SearchCard } from '@salon/core/app';
import {
  foldWords,
  languageChips,
  type CatalogueKind,
  type LanguageChip,
} from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { EmptyState, Notice, type EmptyStateProps } from '../../components/feedback.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { takenOff } from '../browse/raw-name.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { twinsOf } from './groups.ts';
import type { SearchModel } from './search-model.ts';
import styles from './search.module.css';
import type { SearchPart } from './types.ts';
import { lineWords } from './words.ts';

export const PART_WORDS = {
  all: 'search.part.all',
  live: 'search.part.live',
  movie: 'search.part.movie',
  series: 'search.part.series',
} as const;

const NONE_WORDS = {
  live: 'search.none.live',
  movie: 'search.none.movie',
  series: 'search.none.series',
} as const;

export const ONE_ACCOUNT = writable(false);
export const cardKey = (card: SearchCard): string => card.key;

/** The cards that name their account: none with one account shown (US-69 AC8). */
export function useTwins(cards: readonly SearchCard[]): ReadonlySet<string> {
  const together = useStore(useApp().accounts?.together ?? ONE_ACCOUNT);
  return useMemo(() => twinsOf(together ? cards : []), [together, cards]);
}

const chips = new WeakMap<SearchCard, readonly LanguageChip[]>();

/** The languages of all the card's copies, from their categories and their own names (05 §4.10). */
export function chipsOf(card: SearchCard): readonly LanguageChip[] {
  let found = chips.get(card);
  if (found === undefined) {
    found = languageChips(
      card.sources.flatMap(({ item, langHint }) => [...langHint, ...takenOff(item).langTags]),
    );
    chips.set(card, found);
  }
  return found;
}

/** One line under the field, only when a part of the household isn't searched whole (05 §4.10). */
export function Status({ model }: { readonly model: SearchModel }) {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const { line, room } = useStore(model.status);
  const said = useRef('');
  if (!room) return null;
  if (line !== null) said.current = lineWords(line, t, nickname);
  // With nothing left to say, its words keep their room, unseen, until the person is in the field again.
  return (
    <div class={cx(styles.status, line === null && styles.unsaid)}>
      <Notice text={said.current} live />
    </div>
  );
}

/** Somebody is among the results once the focus is on one, by keys or by Back; the field says so itself. */
export function useAmong(model: SearchModel): void {
  const { engine, scoped } = useFocusEngine();
  useEffect(
    () =>
      engine.focused.subscribe((target) => {
        if (target?.id.startsWith(scoped('row.')) === true) model.among(true);
      }),
    [engine, scoped, model],
  );
}

/**
 * With nobody among the results the best ones come first, however late (05 §4.10). A list keeps the card
 * that was first on screen in its place when others come before it, and a new one opens at the card last
 * focused: right for a person among them, but else the best ones are off its start. Such a list is made
 * anew, before anything is painted: a scroll to its start would snap to the cards drawn so far.
 */
export function useFirstCards(
  model: SearchModel,
  kind: CatalogueKind,
  cards: readonly SearchCard[],
) {
  const { engine, scoped } = useFocusEngine();
  const [made, makeAnew] = useState(0);
  const isScrolled = useRef(false);
  // After the list's own effects: it has placed these cards, and said where it stands.
  useLayoutEffect(() => {
    if (model.isAmong()) return;
    engine.forget(scoped(`row.${kind}`));
    if (!isScrolled.current) return;
    isScrolled.current = false;
    makeAnew((n) => n + 1);
  }, [model, kind, cards, engine, scoped]);
  const onScrolled = useRef((scrolled: boolean): void => {
    isScrolled.current = scrolled;
  });
  return { key: made, onScrolled: onScrolled.current };
}

/** The Android app without a home server: what one would add, and the way to its address (AND-03). */
function withoutServer(
  { typeServer }: SearchModel,
  t: Translator['t'],
): Partial<Pick<EmptyStateProps, 'secondary' | 'action'>> {
  if (typeServer === undefined) return {};
  return {
    secondary: t('server.search'),
    action: { id: 'server', label: t('server.type'), onPress: typeServer },
  };
}

/** In the results' place: what to do first, why there is nothing, or what failed. */
export function Nothing({
  model,
  part,
}: {
  readonly model: SearchModel;
  readonly part: SearchPart;
}) {
  const { t } = useTranslator();
  const text = useStore(model.text);
  const { query, busy, error, cards } = useStore(model.view);
  const { line } = useStore(model.status);
  if (error !== undefined && !busy) {
    return (
      <AppErrorPanel
        id="panel"
        error={error}
        title={t('search.failed')}
        on={{ retry: () => model.submit() }}
      />
    );
  }
  if (query === '') {
    // Words that nothing answered yet; signs alone ("!!!") are never asked.
    if (foldWords(text).length > 0) return null;
    return (
      <div class={styles.start}>
        <span class={styles.startIcon}>
          <Icon name="search" size="feature" />
        </span>
        <EmptyState
          text={t('search.start')}
          {...(import.meta.env.SALON_ANDROID && withoutServer(model, t))}
        />
      </div>
    );
  }
  // Never while an account still answers (05 §4.10).
  if (busy) return null;
  const others = cards.live.length + cards.movie.length + cards.series.length > 0;
  // With a part not searched whole, the spelling isn't what to look at first.
  const none = line === null ? 'search.none' : 'search.none.yet';
  return (
    <EmptyState
      text={t(part === 'all' || !others ? none : NONE_WORDS[part], query)}
      {...(import.meta.env.SALON_ANDROID && withoutServer(model, t))}
    />
  );
}

/** How many there are, for screen readers, once every account has answered (05 §7.3). */
export function Found({ model }: { readonly model: SearchModel }) {
  const { t } = useTranslator();
  const { query, busy, cards } = useStore(model.view);
  const { live, movie, series } = cards;
  const total = live.length + movie.length + series.length;
  return (
    <p class={UTILITY_CLASSES.visuallyHidden} role="status">
      {query !== '' && !busy && total > 0
        ? t('search.found', live.length, movie.length, series.length)
        : ''}
    </p>
  );
}
