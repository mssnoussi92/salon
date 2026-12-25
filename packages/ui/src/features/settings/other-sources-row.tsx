// Playback → When a stream fails (US-66; 05 §4.12.4, ADR-0020 §3.1): the other-sources policy's
// device setting (PLY-28) as a radio group of three rows, Switch automatically (the
// default, J9) · Ask me · Do nothing, each with its help line under its name. The filled circle carries the
// choice, never colour alone (05 §2.8, §7.5); each row is a `radio` whose name is its choice and
// whose description is its help line, in a `radiogroup` named by the title, so a screen reader
// says "When a stream fails" and then "Ask me, selected". OK, a click and a tap choose at once (no
// Save button): the engine clicks the focused row on OK, so one path serves keys, mouse and touch.
// TV and desktop: three boxed rows in the Playback pane; touch: one card with a line between the
// rows (the phone frame). Entering the group lands on the choice made (a radio group's rule), then
// on the row last visited; Up and Down walk the rows and leave the group at its ends.
import type { OtherSourcesMode } from '@salon/core/app';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import {
  OTHER_SOURCES_CHOICES,
  OTHER_SOURCES_WORDS,
  type SettingsModel,
} from './settings-model.ts';
import styles from './settings.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** A choice's focus ID inside the group's zone `group`: the same in both layouts. */
export const choiceFocusId = (group: string, mode: OtherSourcesMode): string => `${group}.${mode}`;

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
      class={cx(styles.choice, props.chosen && styles.chosen, ...CONTROL)}
      aria-checked={props.chosen ? 'true' : 'false'}
      aria-labelledby={nameId}
      aria-describedby={helpId}
      onClick={props.onChoose}
    >
      <span class={styles.choiceLine}>
        <span class={styles.radio} aria-hidden="true">
          <span class={styles.dot} />
        </span>
        <span id={nameId} class={styles.choiceName}>
          {t(words.name)}
        </span>
      </span>
      <span id={helpId} class={styles.choiceHelp}>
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
