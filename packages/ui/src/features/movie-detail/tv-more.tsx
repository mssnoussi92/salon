// More on the TV's pages of a film and of a series (UI-16; 05 §4.8, §4.9): the last key, and the side sheet
// with the rare actions. A row closes the sheet and acts once it has gone, so that More has the focus back
// and is the opener of what the row opens.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { SideSheet, type SideSheetRow } from '../../components/side-sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';

export interface MoreKeyProps {
  /** The sheet's focus ID, and the prefix of its rows'. */
  readonly sheet: string;
  /** The film's or the series' name. */
  readonly title: string;
  readonly rows: readonly SideSheetRow[];
}

export function MoreKey({ sheet, title, rows }: MoreKeyProps) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const [open, setOpen] = useState(false);
  const chosen = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (open) return;
    const act = chosen.current;
    chosen.current = null;
    act?.();
  }, [open]);
  const onPress = (): void => {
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
  return (
    <Button
      id="options"
      label={t('movie.more.key')}
      name={t('movie.actions')}
      icon="more"
      haspopup="dialog"
      expanded={open}
      onPress={onPress}
    />
  );
}
