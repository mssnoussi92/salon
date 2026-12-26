// The wall over Settings' two panes (UI-19; 05 §4.12): the name of what is in hand and one line about it. In
// hand is what has the focus, and on the laptop what the mouse is over until the next key. In the top line,
// or on something without words of its own, the last words stay. A component that draws nothing, so that a
// step of the remote renders these words and not the rows.
import type { UiMode } from '@salon/core/ports';
import { FOCUS_ID_ATTRIBUTE } from '@salon/focus';
import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useWall } from '../../shell/stage/use-stage.ts';
import { ABOUT_LICENCES } from './parts.tsx';
import { sectionWords, useRowWords, type Words } from './row-words.ts';
import type { SettingsModel } from './settings-model.ts';
import { rowsIn } from './sections.ts';
import type { RowId, SectionId } from './types.ts';

/** What the wall can speak of: a section, a row, About's row to the licences. */
type Subject = SectionSubject | { readonly row: RowId } | { readonly licences: true };
type SectionSubject = { readonly section: SectionId };

/** What a focus ID of the page stands for; undefined: nothing the wall speaks of. */
function subjectOf(model: SettingsModel, id: string): Subject | undefined {
  if (id === ABOUT_LICENCES) return { licences: true };
  for (const { id: section, rows } of model.sections) {
    if (id === `section.${section}`) return { section };
    // Export's box and Import's keys are inside their row's own words.
    const row = rows.find((each) => id === `row.${each}` || id.startsWith(`row.${each}.`));
    if (row !== undefined) return { row };
  }
  return undefined;
}

function Say({ words }: { readonly words: Words }) {
  useWall({ size: 2, title: words.label, sentence: words.hint });
  return null;
}

function RowSays({ model, row }: { readonly model: SettingsModel; readonly row: RowId }) {
  return <Say words={useRowWords(model, row)} />;
}

export function PageWall(props: {
  readonly model: SettingsModel;
  readonly mode: UiMode;
  readonly page: RefObject<HTMLElement>;
}) {
  const { model, mode, page } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const [subject, setSubject] = useState<Subject>({ section: model.selected.get() });
  useEffect(() => {
    const start = scoped('').length;
    let last = '';
    const speakOf = (id: string | null | undefined): void => {
      if (id === null || id === undefined || id === last || !id.startsWith(scoped(''))) return;
      const next = subjectOf(model, id.slice(start));
      if (next === undefined) return;
      last = id;
      setSubject(next);
    };
    // Back from a page gives the focus to its row before this listens.
    speakOf(engine.focused.get()?.id);
    const stop = engine.focused.subscribe((at) => speakOf(at?.id));
    const over = (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      speakOf(
        event.target.closest(`button[${FOCUS_ID_ATTRIBUTE}]`)?.getAttribute(FOCUS_ID_ATTRIBUTE),
      );
    };
    const element = page.current;
    if (mode === 'desktop') element?.addEventListener('mouseover', over);
    return () => {
      stop();
      element?.removeEventListener('mouseover', over);
    };
  }, [engine, model, mode, page, scoped]);
  if ('row' in subject) return <RowSays model={model} row={subject.row} />;
  if ('licences' in subject) {
    return <Say words={{ label: t('settings.licences'), hint: t('settings.licences.hint') }} />;
  }
  const rows = model.sections.find(({ id }) => id === subject.section);
  return (
    <Say words={sectionWords(subject.section, rows === undefined ? [] : rowsIn(rows, mode), t)} />
  );
}
