// The open category's choices on touch (UI-13c; 05 §4.7), behind the title line's ⋯: From, Sort, Hide.
// A sheet of rows headed by the category's name and its count; a row with options opens them in a sheet
// of its own, so Back goes one sheet at a time (05 §3.7). A lazy chunk: title-line.tsx opens it.
import { OptionsMenu } from '../../components/choice.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { SettingsRow } from '../../components/rows.tsx';
import { FocusZone } from '../focus/index.ts';
import type { AppContext } from '../types.ts';
import { useStore } from '../use-store.ts';
import type { CategoryChoices, ChoiceRow, Claims } from '../stage/types.ts';
import styles from './touch.module.css';

const ID = 'choices';
const TITLE_ID = `${ID}-title`;

/** The rows as the screen says them now: a choice made in the sheet on top shows in this one. */
function Choices(props: {
  readonly from: Claims<CategoryChoices>;
  readonly pick: (row: ChoiceRow) => void;
  readonly close: () => void;
}) {
  const choices = useStore(props.from);
  if (choices === null) return null;
  const { heading, note, rows } = choices;
  return (
    <Sheet
      id={ID}
      titleId={TITLE_ID}
      title={heading}
      onClose={props.close}
      {...(rows[0] === undefined ? {} : { defaultChild: `${ID}.rows` })}
    >
      {note !== undefined && <p class={styles.choicesNote}>{note}</p>}
      <FocusZone id={`${ID}.rows`} layout="column" class={styles.choices}>
        {rows.map((row) => (
          <SettingsRow
            key={row.id}
            id={`${ID}.${row.id}`}
            label={row.label}
            {...(row.value === undefined ? {} : { value: row.value })}
            acts={row.options === undefined}
            onSelect={() => props.pick(row)}
          />
        ))}
      </FocusZone>
    </Sheet>
  );
}

export function openChoicesSheet({ overlays, stage }: AppContext): void {
  const from = stage?.parts.choices;
  // The chunk came late: the screen that offered them may be gone.
  if (from === undefined || from.get() === null) return;
  const close = overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (done) => (
      <Choices
        from={from}
        close={done}
        pick={(row) => {
          const { options } = row;
          if (options === undefined) {
            close();
            row.onChoose();
            return;
          }
          const id = `${ID}-${row.id}`;
          const chosen = options.find((option) => option.chosen);
          overlays.openDialog({
            labelledBy: `${id}-title`,
            render: (back) => (
              <OptionsMenu
                id={id}
                title={row.label}
                options={options.map((option) => ({ key: option.id, label: option.label }))}
                {...(chosen === undefined ? {} : { chosen: chosen.id })}
                sheet={{ onClose: back }}
                onChoose={(option) => {
                  back();
                  close();
                  row.onChoose(option);
                }}
              />
            ),
          });
        }}
      />
    ),
  });
}
