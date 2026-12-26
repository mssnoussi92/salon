// What comes next, at the end of an episode or a film (US-35, US-70 AC6; OD-17; 05 §4.11.2): one
// card for both, at the bottom end of the picture.
// - An episode's shows in its last 15 s or once it ended: "Next: S02E05 · ‹title›", "Starts in 8 s"
//   counting down (./autoplay.ts), Play now and Cancel. Back is Cancel (the model).
// - A film's shows once it ended, never over the credits, and never starts by itself: the next film,
//   its length and "Resume from 12:30" when the library knows them, Play next film, Play again and
//   Back. The picture has gone; the line under the card says the stream was let go.
// The screen gives the card the focus, on its first button, when the controls are hidden or nothing
// plays; above the controls it stays out of their way (`raised`).
import { writable } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import type { PanelAction } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { codeOf } from '../series-detail/episodes.ts';
import { useFilmsBeside } from './film-steps.tsx';
import { handleKey, type KeyHost } from './keys.ts';
import type { PlayerModel, PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { clockOf } from './time.ts';

/** The card's focus zone: its first button is entered every time. */
export const CARD_ZONE = 'next-card';

const NO_CARD = writable<number | null>(null);

type CardKind = 'film' | 'episode';

/** Which card is on screen now, if any. */
export function useNextCard(model: PlayerModel, view: PlayerView): CardKind | null {
  const { next } = useFilmsBeside(model);
  const seconds = useStore(model.autoplay?.card ?? NO_CARD);
  if (seconds !== null) return 'episode';
  return next !== null && view.s === 'stopped' && view.ended === true ? 'film' : null;
}

interface CardProps {
  readonly model: PlayerModel;
  readonly host: KeyHost;
  /** Over the controls' bottom row, which shows. */
  readonly raised: boolean;
}

function Card(
  props: CardProps & {
    /** The line above the title: what has ended. */
    readonly over?: string;
    readonly title: string;
    readonly text: string;
    readonly actions: readonly PanelAction[];
    /** A line at the start of the picture's foot. */
    readonly foot?: ComponentChildren;
  },
) {
  const { host, model, over, title, text, actions, foot } = props;
  const titleId = `${useFocusEngine().scoped(CARD_ZONE)}-title`;
  return (
    <div class={styles.cardBar} data-raised={props.raised ? '' : undefined}>
      <div class={styles.card} role="group" aria-labelledby={titleId}>
        {over !== undefined && <p class={styles.cardText}>{over}</p>}
        <h2 id={titleId} class={styles.cardTitle}>
          {title}
        </h2>
        {text !== '' && <p class={cx(styles.cardText, UTILITY_CLASSES.tabularNums)}>{text}</p>}
        <FocusZone
          id={CARD_ZONE}
          layout="row"
          class={styles.cardActions}
          rememberLast={false}
          onAction={(event) => {
            model.input();
            switch (event.action) {
              case 'left':
              case 'right':
              case 'ok':
                // Between its buttons and on them: the controls stay as they are.
                return undefined;
              case 'up':
              case 'down':
                // To the controls while the episode plays: the countdown goes on.
                if (model.view.get().s !== 'playing') return undefined;
                if (event.phase === 'down') {
                  model.show();
                  host.focusSeek();
                }
                return true;
              default:
                return handleKey(host, event, 'control');
            }
          }}
        >
          {actions.map((action, i) => (
            <Button
              key={action.id}
              id={action.id}
              label={action.label}
              onPress={action.onPress}
              variant={i === 0 ? 'primary' : 'secondary'}
              class={styles.cardButton}
            />
          ))}
        </FocusZone>
      </div>
      {foot}
    </div>
  );
}

function EpisodeCard(props: CardProps) {
  const { model } = props;
  const { t, format } = useTranslator();
  const next = useStore(model.next);
  const seconds = useStore(model.autoplay?.card ?? NO_CARD);
  if (next === null || seconds === null) return null;
  const spoken = codeOf(next.episode);
  const { season, number } = next.episode;
  // "S2 E5", in French "S2 É5": on the TV with its own pull request (UI-18).
  const code =
    model.uiMode === 'tv'
      ? spoken
      : t('player.next.code', format.number(season), format.number(number));
  const { name } = next.ctx.item;
  return (
    <Card
      {...props}
      title={t('player.next.title', code, name === spoken ? '' : name)}
      text={t('player.card.starts', format.number(seconds))}
      actions={[
        {
          id: 'card-play',
          label: t('player.card.now'),
          onPress: () => model.autoplay?.playNow(),
        },
        {
          id: 'card-cancel',
          label: t('player.card.cancel'),
          onPress: () => void model.autoplay?.cancel(),
        },
      ]}
    />
  );
}

function FilmCard(props: CardProps) {
  const { model } = props;
  const { t, format } = useTranslator();
  const { next } = useFilmsBeside(model);
  if (next === null || model.films === null) return null;
  const { title, year } = next.item;
  const { atSec, durationSec } = model.films.factsOf(next);
  const facts = [
    // Under a minute reads as nothing, as on its page.
    ...(durationSec === undefined || durationSec < 60 ? [] : [format.duration(durationSec * 1000)]),
    ...(atSec === undefined ? [] : [t('movie.resume', clockOf(atSec))]),
  ];
  return (
    <Card
      {...props}
      over={t('player.ended.film')}
      title={t(
        'player.film.next.to',
        year === undefined || title.includes(String(year)) ? title : `${title} (${String(year)})`,
      )}
      text={facts.join(' · ')}
      actions={[
        { id: 'card-play', label: t('player.card.film'), onPress: () => void model.stepFilm(1) },
        { id: 'card-again', label: t('player.again'), onPress: () => model.retry() },
        { id: 'card-back', label: t('player.back'), onPress: () => model.leave() },
      ]}
      foot={<p class={styles.cardFoot}>{t('player.ended.released')}</p>}
    />
  );
}

/** The card `kind` names (`useNextCard`). */
export const NextCard = (props: CardProps & { readonly kind: CardKind }) =>
  props.kind === 'film' ? <FilmCard {...props} /> : <EpisodeCard {...props} />;
