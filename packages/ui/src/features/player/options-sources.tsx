// Sources in the TV's options sheet (UI-18; J6; 05 §4.11.1, §4.11.3): one row per saved account, the first source's own
// at the top, in the same place from the start. No account is asked before the remote reaches the rows;
// then each says what it found. An account with one sure copy keeps its one row; one with several, or
// with an unsure one, has a row for each, which says which. OK on an account still being read plays its copy
// once it is found.
import type { OtherSourcesList, SourceAccountRow, SourceCandidate } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { panelUp, type PlayerModel } from './player-model.ts';
import {
  COPY_LABEL_KEYS,
  copyLabel,
  nicknameOf,
  SOURCE_WORD_KEYS,
  type PlayerSourcesModel,
} from './sources-model.ts';

const NO_ROWS: ReadableStore<readonly SourceAccountRow[]> = writable([]);
const NO_ACCOUNTS: PlayerSourcesModel['accounts'] = writable([]);
const NOWHERE = writable<null>(null);
const PREFIX = 'source-';

/** The search, from the first time the focus is on one of the rows until the sheet or the item goes. */
function useSearch(
  sheet: string,
  sources: PlayerSourcesModel | null,
  item: string,
): OtherSourcesList | null {
  const { engine, scoped } = useFocusEngine();
  const [list, setList] = useState<OtherSourcesList | null>(null);
  useEffect(() => {
    if (sources === null) return undefined;
    const ac = new AbortController();
    let asked = false;
    const reached = (at: FocusTarget | undefined | null): void => {
      if (asked || at?.id.startsWith(scoped(`${sheet}.${PREFIX}`)) !== true) return;
      asked = true;
      setList(sources.list(ac.signal));
    };
    const stop = engine.focused.subscribe(reached);
    // On one already: the sheet has no row above them, or the channel changed under it.
    reached(engine.focused.get());
    return () => {
      stop();
      ac.abort();
      setList(null);
    };
  }, [engine, scoped, sheet, sources, item]);
  return list;
}

/** The rows under "Sources", none without `sources`. `then`: the sheet goes first. */
export function useSourceRows(
  sheet: string,
  model: PlayerModel,
  sources: PlayerSourcesModel | null,
  then: (act: () => void) => () => void,
): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const views = useStore(sources?.accounts ?? NO_ACCOUNTS);
  const on = useStore(sources?.on ?? NOWHERE);
  const channel = useStore(model.channel)?.itemKey;
  const film = useStore(model.onScreen).itemKey;
  const item = channel ?? film;
  const failed = panelUp(useStore(model.view));
  const list = useSearch(sheet, sources, item);
  const found = useStore(list?.rows ?? NO_ROWS);
  /** The account pressed while it was being read. */
  const wanted = useRef<AccountId | null>(null);
  useEffect(() => {
    wanted.current = null;
  }, [item]);

  const origin = list?.origin.accountId ?? on?.origin;
  const playing = list === null ? null : list.playing;
  const copiesOf = (id: AccountId): SourceAccountRow | undefined =>
    found.find((row) => row.accountId === id);
  const choose = (copy: SourceCandidate) => then(() => sources?.choose(copy));

  useEffect(() => {
    const row = wanted.current === null ? undefined : copiesOf(wanted.current);
    if (row === undefined || row.word === 'looking') return;
    wanted.current = null;
    const [only, ...others] = row.copies;
    if (only !== undefined && others.length === 0) choose(only)();
  });

  if (sources === null || on === null) return [];
  const rows: SideSheetRow[] = [];
  const add = (id: AccountId, at: number, isOrigin: boolean): void => {
    const row = copiesOf(id);
    const label = isolate(nicknameOf(views, id));
    const key = `${PREFIX}${String(at)}`;
    const said = t('player.sources.playing');
    if (isOrigin) {
      const plays =
        list === null
          ? on.playing === id && !failed
          : playing !== null && playing.itemKey === list.origin.itemKey;
      rows.push({
        id: key,
        icon: 'play',
        label,
        ...(plays || failed ? { value: plays ? said : t('player.sources.retry') } : {}),
        onPress: then(() => {
          if (!plays) sources?.retry();
        }),
      });
    } else if (row === undefined || row.copies.length === 0) {
      const word = row === undefined ? null : row.word;
      const value =
        row === undefined
          ? on.playing === id && !failed
            ? said
            : undefined
          : word !== null
            ? t(SOURCE_WORD_KEYS[word])
            : undefined;
      const waits = row === undefined || word === 'looking';
      rows.push({
        id: key,
        icon: 'play',
        label,
        ...(value === undefined ? {} : { value }),
        disabled: !waits,
        onPress: () => {
          wanted.current = id;
        },
      });
      return;
    }
    const copies = row?.copies ?? [];
    copies.forEach((copy, i) => {
      const plays = playing?.accountId === id && playing.itemKey === copy.itemKey;
      const unsure = list === null ? null : copyLabel(copy, list.origin);
      const several = copies.length > 1 || isOrigin || unsure !== null;
      const which = [
        isolate(copy.item.title),
        ...(unsure === null ? [] : [t(COPY_LABEL_KEYS[unsure])]),
      ].join(' · ');
      rows.push({
        // The first keeps the account's place, and the focus on it.
        id: i === 0 && !isOrigin ? key : `${key}-${String(i + 1)}`,
        icon: 'play',
        label,
        ...(several ? { line: which } : {}),
        ...(plays
          ? { value: said }
          : row?.busy === true
            ? { value: t('player.sources.busy') }
            : {}),
        onPress: plays ? then(() => undefined) : choose(copy),
      });
    });
  };
  if (origin !== undefined) add(origin, 0, true);
  views
    .filter((view) => view.id !== origin)
    .forEach((view, i) => {
      add(view.id, i + 1, false);
    });
  return rows;
}
