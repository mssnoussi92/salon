// A film or a channel that plays without its sound, in words (AND-05b; 05 §4.18): the stream has a sound and
// this device plays none of them (`SoundLost`, core/app/playback). In the Android app alone, whose player says
// so. At the top in the middle, where the state is said, clear of the round keys at the end: 8 s from the
// picture, then each time the controls show. It never takes the focus, and the picture plays on.
import { useEffect, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import type { PlayerModel, PlayerView } from './player-model.ts';
import styles from './player.module.css';

/** A sentence, not a word: as the messages (05 §4.11.1), twice the 4 s of an automatic choice. */
const SAID_MS = 8000;

export function SoundLine(props: {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  /** The controls show, or the table over the picture. */
  readonly on: boolean;
}) {
  const { model, view, on } = props;
  const { t } = useTranslator();
  const { clock } = useApp();
  const tracks = useStore(model.tracks);
  const film = useStore(model.onScreen);
  // `onScreen` stays on the channel the player was opened with: a zap changes `channel` alone.
  const itemKey = useStore(model.channel)?.itemKey ?? film.itemKey;
  const lost = 'soundLost' in tracks && view.s === 'playing';
  /** The item it was said of for its 8 s: a new try of the same one doesn't say it again. */
  const [said, setSaid] = useState<string | null>(null);
  const isNew = lost && said !== itemKey;
  useEffect(
    () => (isNew ? clock.after(SAID_MS, () => setSaid(itemKey)) : undefined),
    [clock, isNew, itemKey],
  );
  if (!isNew && !(lost && on)) return null;
  const kind = model.live ? 'live' : model.episode ? 'episode' : 'film';
  return <p class={cx(styles.status, styles.statusWide)}>{t(`player.sound.lost.${kind}`)}</p>;
}
