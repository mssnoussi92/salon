// ☆ Favourite in the action row of the film and series pages (US-39 AC1; 05 §4.8, §4.9, §7.3,
// §8.1 ToggleButton): the star and the word, `aria-pressed` ("Favourite, on"), the star filled in
// the accent when on. Second in the row, so it is Right · OK from the first action (05 §5.9: two
// presses). Absent when the app has no library.
import { ToggleButton } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import type { FavouriteToggle } from './favourite.ts';
import styles from './favourite-button.module.css';

export function FavouriteButton(props: {
  readonly favourite: FavouriteToggle;
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const { favourite } = props;
  const on = useStore(favourite.on);
  if (!favourite.available) return null;
  return (
    <ToggleButton
      id="favourite"
      label={t('movie.favourite')}
      icon="star"
      iconOn="star-filled"
      on={on}
      onToggle={() => void favourite.toggle()}
      class={cx(styles.favourite, props.class)}
    />
  );
}
