// The cards of "Continue" on the phone, the Fold and the laptop (UI-14; 05 §2.16, §4.5): the picture in
// 16:9, its chips on it, and under it the name with its ⋯, then one line for the thread and the hour it
// ends, or the next episode's place. A tap plays; the ⋯, or a long press on touch, opens its sheet.
import type { ItemKey } from '@salon/core/domain';
import type { ComponentChildren, JSX } from 'preact';
import { useContext } from 'preact/hooks';
import { Slot } from '../../components/artwork.tsx';
import { CARD_CHIPS, LanguageChipNames, LanguageChips } from '../../components/badges.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EndsAt } from '../../components/ends-at.tsx';
import { usePicture } from '../../components/picture.tsx';
import { Plate } from '../../components/plate.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { openActionMenu, type ActionMenuSpec } from '../movie-detail/more-menu.tsx';
import { clockOf } from '../player/time.ts';
import { NextContext, useCardAccount, useHomeModel } from './cards.tsx';
import type { HomeModel } from './home-model.ts';
import styles from './page.module.css';
import { cardFacts, cardKey, chipsOf, isNext, type CardFacts } from './rows.ts';
import type { ContinueItem } from './types.ts';

/** The menu's focus ID: its trap, and the prefix of its actions'. */
const CARD_MENU = 'home-continue';

/** What a card, the window or the main key does: goes on with something begun, or plays the next episode. */
export function goOn(model: HomeModel, item: ContinueItem): void {
  if (isNext(item)) model.playNext(item);
  else model.resume(item);
}

/** A card's sheet (05 §4.5): Resume, From the start, Remove from Continue; a next episode has its series. */
export function useCardMenu(model: HomeModel): (item: ContinueItem) => void {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  return (item) => {
    const actions: ActionMenuSpec['actions'] = isNext(item)
      ? [
          {
            key: 'play',
            label: t('movie.play'),
            icon: 'play',
            onPress: () => model.playNext(item),
          },
          {
            key: 'series',
            label: t('home.card.series'),
            icon: 'series',
            onPress: () => model.openSeries(item),
          },
        ]
      : [
          {
            key: 'resume',
            label: t('movie.resume', clockOf(item.positionSec)),
            icon: 'play',
            onPress: () => model.resume(item),
          },
          {
            key: 'startover',
            label: t('home.card.startover'),
            icon: 'refresh',
            onPress: () => model.startOver(item),
          },
          {
            key: 'remove',
            label: t('home.card.remove'),
            icon: 'close',
            onPress: () => void model.remove(item),
          },
        ];
    openActionMenu(overlays, {
      id: CARD_MENU,
      title: cardFacts(item).title,
      sheet: mode === 'touch',
      actions,
    });
  };
}

/** The visible ⋯ at the end of a name (05 §2.16): a control of its own, beside the card's. */
export function More(props: {
  readonly id: string;
  readonly title: string;
  readonly from?: string;
  readonly class?: string | undefined;
  readonly onOpen: () => void;
}) {
  const { t } = useTranslator();
  const ref = useControl(props.id, { order: 1 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.more,
        props.class,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-label={t('home.card.actions', props.title) + (props.from ?? '')}
      aria-haspopup="menu"
      onClick={props.onOpen}
    >
      <Icon name="more" />
    </button>
  );
}

/** 05 §2.14's order in 16:9: the backdrop, else the poster cut above its middle, else the ornament. */
function WideArt({ facts, next }: { readonly facts: CardFacts; readonly next: boolean }) {
  const mode = useUiMode();
  const wide = usePicture(facts.backdrop, mode === 'desktop' ? 'still' : 'backdrop');
  // The window's own file, and as wide as the card needs it.
  const tall = usePicture(facts.poster, 'detail-poster');
  return (
    <Slot
      name={facts.title}
      shape="wide"
      width={320}
      height={180}
      picture={wide.missing ? tall : wide}
      class={wide.missing ? styles.poster : undefined}
      next={next}
    />
  );
}

/** Under a name: the thread and the hour it ends, or the next episode's place (05 §2.16). */
export function CardLine({ facts }: { readonly facts: CardFacts }): JSX.Element | null {
  const { t } = useTranslator();
  const { place, share, leftMs } = facts;
  if (share === undefined) {
    return (
      <span class={styles.cardLine}>
        {place === undefined
          ? t('components.inprogress')
          : t('home.episode.short', place.season, place.episode)}
      </span>
    );
  }
  return (
    <span class={styles.cardLine}>
      <Thread at={share} size="card" class={styles.lineThread} />
      {place !== undefined && (
        <span class={UTILITY_CLASSES.visuallyHidden}>
          {t('home.episode.place', place.season, place.episode)}
        </span>
      )}
      {leftMs !== undefined && (
        <span class={styles.lineEnd}>
          <EndsAt leftMs={leftMs} paused />
        </span>
      )}
    </span>
  );
}

interface CardProps {
  readonly id: string;
  readonly order: number;
  readonly title: string;
  readonly art: ComponentChildren;
  /** Said and seen under the name. */
  readonly line: ComponentChildren;
  readonly account?: string | undefined;
  readonly from?: string | undefined;
  readonly more?: ComponentChildren;
  readonly class?: string | undefined;
  /** Its place in the row, for the long press. */
  readonly index?: number;
  readonly onPress: () => void;
}

/** The card's frame, whatever it shows: one control for its picture and its words, then its ⋯. */
function Card(props: CardProps) {
  return (
    <FocusZone
      id={`${props.id}.card`}
      layout="column"
      order={props.order}
      rememberLast={false}
      class={cx(styles.card, props.class)}
    >
      <CardKey {...props} />
      {props.more}
    </FocusZone>
  );
}

/** Its own component: a control belongs to the zone it is drawn in. */
function CardKey(props: CardProps) {
  const ref = useControl(props.id, { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      data-card={props.index}
      class={cx(styles.cardKey, FOCUS_RING_CLASSES.ring)}
      onClick={props.onPress}
    >
      <span class={cx(styles.cardWords, props.more !== undefined && styles.hasMore)}>
        <ProviderText as="span" text={props.title} class={styles.cardName} />
        {props.account !== undefined && (
          <span class={styles.cardAccount} aria-hidden="true">
            <ProviderText as="span" text={props.account} class={UTILITY_CLASSES.truncate} />
          </span>
        )}
        {props.line}
      </span>
      <span class={styles.cardArt}>
        {props.art}
        {props.from !== undefined && (
          <span class={UTILITY_CLASSES.visuallyHidden}>{props.from}</span>
        )}
      </span>
    </button>
  );
}

interface ContinueCardProps {
  readonly item: ContinueItem;
  readonly index: number;
  readonly class?: string | undefined;
}

/** A film or an episode begun, or a series' next episode. */
export function ContinueCard({ item, index, class: className }: ContinueCardProps) {
  const model = useHomeModel();
  const open = useCardMenu(model);
  const { from, account } = useCardAccount(item);
  const facts = cardFacts(item);
  const key = cardKey(item);
  const next = useContext(NextContext).has(key);
  const chips = chipsOf(isNext(item) ? item.last : item);
  return (
    <Card
      id={`continue.${key}`}
      order={index}
      index={index}
      class={className}
      title={facts.title}
      account={account}
      from={from}
      art={
        <>
          <WideArt facts={facts} next={next} />
          <span class={styles.cardChips}>
            <LanguageChips chips={chips} max={CARD_CHIPS} spoken={false} wrap />
          </span>
        </>
      }
      line={
        <>
          <LanguageChipNames chips={chips} />
          <CardLine facts={facts} />
        </>
      }
      more={
        <More
          id={`more.${key}`}
          title={facts.title}
          {...(from === undefined ? {} : { from })}
          class={styles.cardMore}
          onOpen={() => open(item)}
        />
      }
      onPress={() => goOn(model, item)}
    />
  );
}

/** The channel watched last, on the laptop (J1): its plate, and the programme on now when it is known. */
export function LastChannelCard(props: {
  readonly itemKey: ItemKey;
  readonly name: string;
  readonly logo: string | undefined;
  readonly from: string | undefined;
  /** What it is, when nobody says what it shows: "Live TV". */
  readonly kind: string;
  /** What it shows now: how far it has got, and when it ends. */
  readonly on: { readonly share: number; readonly end: number } | null;
  readonly onPress: () => void;
}) {
  const { on } = props;
  return (
    <Card
      id={`last.${props.itemKey}`}
      order={-1}
      title={props.name}
      from={props.from}
      art={<Plate name={props.name} logo={props.logo} />}
      line={
        <span class={styles.cardLine}>
          {on === null ? (
            props.kind
          ) : (
            <>
              <Thread at={on.share} size="card" class={styles.lineThread} />
              <span class={styles.lineEnd}>
                <EndsAt endsAt={on.end} />
              </span>
            </>
          )}
        </span>
      }
      onPress={props.onPress}
    />
  );
}
