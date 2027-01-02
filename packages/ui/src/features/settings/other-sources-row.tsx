// Playback → When a stream fails on touch (US-66; 05 §4.12.4, ADR-0020 §3.1): its three choices as a radio
// group on the section's page, each with its help line under its name, a tick on the one in use. A tap
// chooses at once (no Save button). Entering by keys lands on the choice made, then on the row last
// visited. The TV and the laptop have one row (parts.tsx).
import type { OtherSourcesMode } from '@salon/core/app';
import { cx } from '../../components/control.ts';
import { Icon } from '../../icons/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import {
  OTHER_SOURCES_CHOICES,
  OTHER_SOURCES_WORDS,
  type SettingsModel,
} from './settings-model.ts';
import styles from './settings.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** A choice's focus ID inside the group's zone `group`: the same in both layouts. */
const choiceFocusId = (group: string, mode: OtherSourcesMode): string => `${group}.${mode}`;

function Choice(props: {
  readonly id: string;
  readonly mode: OtherSourcesMode;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}) {
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const ref = useFocusItem(props.id);
  const words = OTHER_SOURCES_WORDS[props.mode];
  const nameId = `${scoped(props.id)}-name`;
  const helpId = `${scoped(props.id)}-help`;
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      class={cx(styles.choice, ...CONTROL)}
      aria-checked={props.chosen ? 'true' : 'false'}
      aria-labelledby={nameId}
      aria-describedby={helpId}
      onClick={props.onChoose}
    >
      <span class={styles.choiceLine}>
        <span id={nameId} class={styles.choiceName}>
          {t(words.name)}
        </span>
        {props.chosen && <Icon name="check" />}
      </span>
      <span id={helpId} class={cx(styles.choiceHelp, UTILITY_CLASSES.secondary)}>
        {t(words.help)}
      </span>
    </button>
  );
}

/** The group: its title, then the three choices; `id` is its zone's focus ID (`row.other-sources`). */
export function OtherSourcesGroup(props: { readonly model: SettingsModel; readonly id: string }) {
  const { model, id } = props;
  const { t } = useTranslator();
  const chosen = useStore(model.otherSources);
  const titleId = `${useFocusEngine().scoped(id)}-title`;
  return (
    <>
      <h3 id={titleId} class={styles.sourcesTitle}>
        {t('settings.sources')}
      </h3>
      <FocusZone id={id} layout="column" defaultChild={choiceFocusId(id, chosen)}>
        <div role="radiogroup" aria-labelledby={titleId}>
          {OTHER_SOURCES_CHOICES.map((mode) => (
            <Choice
              key={mode}
              id={choiceFocusId(id, mode)}
              mode={mode}
              chosen={mode === chosen}
              onChoose={() => model.chooseOtherSources(mode)}
            />
          ))}
        </div>
      </FocusZone>
    </>
  );
}
