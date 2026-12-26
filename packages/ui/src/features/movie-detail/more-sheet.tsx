// More on the pages of a film and of a series (UI-16; 05 §4.8, §4.9): the side sheet with the rare actions,
// from the last key of the TV and the laptop, and from the title line's ⋯ on touch. A row closes the sheet
// and acts once it has gone, so that More has the focus back and is the opener of what the row opens.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { SideSheet, type SideSheetRow } from '../../components/side-sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';

export interface MoreProps {
  /** The sheet's focus ID, and the prefix of its rows'. */
  readonly sheet: string;
  /** The film's or the series' name. */
  readonly title: string;
  readonly rows: readonly SideSheetRow[];
}

/** Whether the sheet is open, and what opens it. */
export function useMore({ sheet, title, rows }: MoreProps) {
  const { overlays } = useApp();
  const [open, setOpen] = useState(false);
  const chosen = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (open) return;
    const act = chosen.current;
    chosen.current = null;
    act?.();
  }, [open]);
  const onOpen = (): void => {
    const titleId = `${sheet}-title`;
    setOpen(true);
    overlays.openDialog({
      labelledBy: titleId,
      onClose: () => setOpen(false),
      render: (close) => (
        <SideSheet
          id={sheet}
          titleId={titleId}
          title={title}
          groups={[
            {
              id: 'actions',
              rows: rows.map((row) => ({
                ...row,
                onPress: () => {
                  chosen.current = row.onPress;
                  close();
                },
              })),
            },
          ]}
          onClose={close}
        />
      ),
    });
  };
  return { open, onOpen };
}

export function MoreKey(props: MoreProps) {
  const { t } = useTranslator();
  const { open, onOpen } = useMore(props);
  // On the laptop's wall the keys have the room beside the window, and no more.
  const laptop = useUiMode() === 'desktop';
  return (
    <Button
      id="options"
      label={t('movie.more.key')}
      name={t('movie.actions')}
      icon="more"
      iconOnly={laptop}
      haspopup="dialog"
      expanded={open}
      onPress={onOpen}
    />
  );
}
