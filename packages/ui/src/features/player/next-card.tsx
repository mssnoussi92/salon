// The next episode's card (US-35; OD-17; 05 §4.11.2), at the bottom end of the picture, in an episode's last 15 s
// or once it ended: "Next: S2 E5 · ‹title›", "Starts in 8 s" counting down (./autoplay.ts), Play now and Cancel.
// Back is Cancel (the model). A film's end is the wall and the table (./halt.tsx).
// The screen gives the card the focus, on its first button, when the controls are hidden or nothing
// plays; above the controls it stays out of their way (`raised`).
import { writable } from '@salon/core/ports';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { handleKey, type KeyHost } from './keys.ts';
import { useNextTitle } from './next-title.ts';
import type { PlayerModel } from './player-model.ts';
import styles from './player.module.css';

/** The card's focus zone: its first button is entered every time. */
export const CARD_ZONE = 'next-card';

const NO_CARD = writable<number | null>(null);

/** The card is on screen now. */
export const useNextCard = (model: PlayerModel): boolean =>
  useStore(model.autoplay?.card ?? NO_CARD) !== null;

export function NextCard(props: {
  readonly model: PlayerModel;
  readonly host: KeyHost;
  /** Over the table, which shows. */
  readonly raised: boolean;
}) {
  const { model, host } = props;
  const { t, format } = useTranslator();
  const title = useNextTitle(model);
  const seconds = useStore(model.autoplay?.card ?? NO_CARD);
  const titleId = `${useFocusEngine().scoped(CARD_ZONE)}-title`;
  if (title === null || seconds === null) return null;
  return (
    <div class={styles.cardBar} data-raised={props.raised ? '' : undefined}>
      <div class={styles.card} role="group" aria-labelledby={titleId}>
        <h2 id={titleId} class={styles.cardTitle}>
          {title}
        </h2>
        <p class={cx(styles.cardText, UTILITY_CLASSES.tabularNums)}>
          {t('player.card.starts', format.number(seconds))}
        </p>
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
          <Button
            id="card-play"
            label={t('player.card.now')}
            onPress={() => model.autoplay?.playNow()}
            variant="primary"
            class={styles.cardButton}
          />
          <Button
            id="card-cancel"
            label={t('player.card.cancel')}
            onPress={() => void model.autoplay?.cancel()}
            class={styles.cardButton}
          />
        </FocusZone>
      </div>
    </div>
  );
}
