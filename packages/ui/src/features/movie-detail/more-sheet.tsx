// More on the pages of a film and of a series (UI-16; 05 §4.8, §4.9): the side sheet with the rare actions,
// from the last key of the TV and the laptop, and from the title line's ⋯ on touch. A row closes the sheet
// and acts once it has gone, so that More has the focus back and is the opener of what the row opens. With a
// title that has several copies, Sources is its first group (US-71 AC6; 05 §4.11.7); on the phone they are a
// sheet of their own, from a key of the film's page.
import { writable } from '@salon/core/ports';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { SideSheet, type SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import { COPY_LABEL_KEYS } from '../player/sources-model.ts';
import type { OpenSources, PageSources, SourceRow } from './page-sources.ts';

export interface MoreProps {
  /** The sheet's focus ID, and the prefix of its rows'. */
  readonly sheet: string;
  /** The film's or the series' name. */
  readonly title: string;
  readonly rows: readonly SideSheetRow[];
  /** The title's copies, over the rows; absent, or with one copy: none. */
  readonly sources?: PageSources | null;
}

const NEVER = writable(false);
const NO_SOURCES: OpenSources = { rows: writable([]), stop: () => undefined };

/** Whether the page has Sources: two copies or more. */
export const useSeveral = (sources: PageSources | null | undefined): boolean =>
  useStore(sources?.several ?? NEVER);

const WORD_KEYS = {
  looking: 'player.sources.word.looking',
  'not-found': 'player.sources.word.notfound',
  partly: 'player.sources.word.partly',
  'too-large': 'player.sources.word.toolarge',
  'no-answer': 'player.sources.word.noanswer',
  expired: 'player.sources.word.expired',
  disabled: 'player.sources.word.disabled',
  'login-missing': 'player.sources.word.loginmissing',
} as const;

/** The copies as rows: the account's name, under it the copy's own where that tells it from another. */
function useSourceRows(
  rows: readonly SourceRow[],
  sources: PageSources | null | undefined,
): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const nickname = useNicknames();
  return rows.map((row, at): SideSheetRow => {
    const label = nickname(row.accountId) ?? '';
    const id = `source-${row.accountId}-${row.kind === 'copy' ? row.candidate.item.id : row.kind}`;
    if (row.kind === 'account') {
      const value = t(WORD_KEYS[row.word]);
      return { id, label, value, chosen: false, disabled: true, onPress: () => undefined };
    }
    const words = [
      row.name === null ? null : isolate(row.name),
      row.kind === 'copy' && row.label !== null ? t(COPY_LABEL_KEYS[row.label]) : null,
    ].filter((each) => each !== null);
    return {
      id,
      label,
      ...(words.length === 0 ? {} : { line: words.join(' · ') }),
      chosen: at === 0,
      onPress: () => {
        if (row.kind === 'copy') sources?.choose(row.candidate);
        else sources?.playOpen();
      },
    };
  });
}

function MoreSheet(
  props: MoreProps & {
    readonly titleId: string;
    readonly list: OpenSources;
    readonly close: () => void;
    /** Closes, then acts. */
    readonly then: (act: () => void) => () => void;
  },
) {
  const { t } = useTranslator();
  const { sheet, titleId, title, sources, list, close, then } = props;
  const copies = useSourceRows(useStore(list.rows), sources);
  const acting = (rows: readonly SideSheetRow[]): readonly SideSheetRow[] =>
    rows.map((row) => ({ ...row, onPress: then(row.onPress) }));
  const heading = t('player.options.sources');
  const alone = props.rows.length === 0;
  // The first one that isn't open: OK on it goes somewhere.
  const [start] = useState(() => copies[1]?.id);
  return (
    <SideSheet
      id={sheet}
      titleId={titleId}
      title={alone ? heading : title}
      {...(start === undefined ? {} : { start })}
      groups={[
        ...(copies.length === 0
          ? []
          : [{ id: 'sources', ...(alone ? {} : { heading }), rows: acting(copies) }]),
        ...(alone ? [] : [{ id: 'actions', rows: acting(props.rows) }]),
      ]}
      onClose={close}
    />
  );
}

/** Whether the sheet is open, and what opens it. */
export function useMore(props: MoreProps) {
  const { sheet, sources } = props;
  const several = useSeveral(sources);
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
    const list = several && sources != null ? sources.open() : NO_SOURCES;
    setOpen(true);
    overlays.openDialog({
      labelledBy: titleId,
      onClose: () => {
        list.stop();
        setOpen(false);
      },
      render: (close) => (
        <MoreSheet
          {...props}
          titleId={titleId}
          list={list}
          close={close}
          then={(act) => () => {
            chosen.current = act;
            close();
          }}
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
