// Settings (S17) and About (S19) (UI-08, UI-19; 05 §4.12, §5.2 rows 6, 8, 9, §5.4). One screen, three
// layouts of the same sections and rows:
// - TV and laptop: two panes on the table under a wall that explains what is in hand (page-wall.tsx). The
//   section list at the inline start selects on focus; Right moves into the pane, toward the inline start
//   returns; Back from the pane returns to the section list, and Back from the list goes to Home (the
//   shell: a top-level section).
// - The Fold opened: the same panes, one on each page; the rows explain themselves.
// - The phone, and a laptop's window too narrow for two panes: the list of the sections; each opens its own
//   page (`/settings/:section`), or at once the page its one row opens.
// Rows that open another item's page navigate to it; Back brings Settings back on the same section
// and row (the snapshot and the focus memory). About's Open-source licences page (US-54) is in this
// chunk too (licences-screen.tsx).
// The focused row stays in view (05 §5.3 rule 4) in a window shorter than the page: on TV the page moves
// up by one transform; with keys on the laptop the window scrolls (page-scroll.ts).
import type { UiMode } from '@salon/core/ports';
import type { FocusId } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { CategoryRow, SettingsRow } from '../../components/rows.tsx';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useStage, useTitleLine } from '../../shell/stage/use-stage.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { usePageReveal } from '../tracks/page-scroll.ts';
import { PageTop } from '../tracks/page-top.tsx';
import { OnWall } from './hint.tsx';
import { PageWall } from './page-wall.tsx';
import { AboutContent, RowView } from './parts.tsx';
import { SECTION_TITLE } from './row-words.ts';
import {
  createAboutModel,
  createSettingsModel,
  type SettingsBaseModel,
  type SettingsModel,
} from './settings-model.ts';
import styles from './settings.module.css';
import { rowsIn } from './sections.ts';
import type { Section, SectionId, SettingsShared } from './types.ts';

const sectionFocusId = (id: SectionId): string => `section.${id}`;

/** Selects the section whose name takes the focus. */
function useSelectOnFocus(model: SettingsModel): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(() => {
    const byFocusId = new Map<FocusId, SectionId>(
      model.sections.map(({ id }) => [scoped(sectionFocusId(id)), id]),
    );
    return engine.focused.subscribe((target) => {
      const id = target === null ? undefined : byFocusId.get(target.id);
      if (id !== undefined) model.select(id);
    });
  }, [engine, model, scoped]);
}

/** `wall`: two panes under the wall. `pages`: a pane on each page of the Fold. `list`: one page at a time. */
type Layout = 'wall' | 'pages' | 'list';

/**
 * Two panes need about 720 px on a laptop: the 240 px list, the gap, and a pane where a row's name and
 * value fit side by side. TV scales its whole page with the width (UX-2), so it keeps them.
 */
const PANES_QUERY = '(min-width: 720px)';
/** The Fold opened, or a tablet: two pages (05 §3.5). */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';

/** The layout for the mode and the window; it follows a resize and the Fold. */
function useLayout(mode: UiMode): Layout {
  const wide = useMediaQuery(mode === 'touch' ? PAGES_QUERY : PANES_QUERY, mode !== 'touch');
  if (mode === 'tv') return 'wall';
  if (!wide) return 'list';
  return mode === 'touch' ? 'pages' : 'wall';
}

/**
 * A section of the list: the kit's rail row, with the lamp's dot on the open one. A click or a
 * tap selects it and gives it the focus too, so the focus and the pane agree where a click doesn't
 * focus a button (Safari), and a closing sheet gives the focus back to the selected section.
 */
function SectionTab(props: {
  readonly section: SectionId;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const id = sectionFocusId(props.section);
  const ref = useFocusItem(id);
  return (
    <CategoryRow
      control={{ ref }}
      name={t(SECTION_TITLE[props.section])}
      selected={props.selected}
      onSelect={() => {
        engine.focus(scoped(id), { source: 'pointer' });
        props.onSelect();
      }}
    />
  );
}

/** The section list: it selects on focus (05 §4.12), so the pane follows the focus at once. */
function SectionList({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const selected = useStore(model.selected);
  useSelectOnFocus(model);
  return (
    <nav class={styles.sections} aria-label={t('settings.sections')}>
      <FocusZone
        id="sections"
        layout="column"
        defaultChild={sectionFocusId(selected)}
        // The focus has opened the section already: OK goes into its rows (05 §5.4). A click stays here.
        onAction={({ action, phase }) => {
          if (action !== 'ok' || phase !== 'down') return false;
          engine.focus(scoped('pane'));
          return true;
        }}
      >
        {model.sections.map((section) => (
          <div key={section.id} class={styles.sectionSlot}>
            <SectionTab
              section={section.id}
              selected={section.id === selected}
              onSelect={() => model.select(section.id)}
            />
          </div>
        ))}
      </FocusZone>
    </nav>
  );
}

/** A section's rows, or About. */
function Rows(props: {
  readonly model: SettingsModel;
  readonly section: Section;
  readonly mode: UiMode;
}) {
  const { model, section } = props;
  if (section.id === 'about') return <AboutContent model={model} />;
  return (
    <div class={styles.rows}>
      {rowsIn(section, props.mode).map((row) => (
        <div key={row} class={styles.rowSlot}>
          <RowView model={model} row={row} />
        </div>
      ))}
    </div>
  );
}

/** The pane of the selected section. */
function Pane({ model, mode }: { readonly model: SettingsModel; readonly mode: UiMode }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const selected = useStore(model.selected);
  const section = model.sections.find((s) => s.id === selected);
  const titleId = scoped('pane-title');
  if (section === undefined) return null;
  return (
    <section class={styles.pane} aria-labelledby={titleId}>
      {/* 05 §5.2 row 6: Back from the pane returns to the section list, on the selected section. */}
      <FocusZone
        id="pane"
        layout="column"
        onBack={() => {
          engine.focus(scoped('sections'));
          return true;
        }}
      >
        <h2
          id={titleId}
          class={mode === 'touch' ? styles.paneTitle : UTILITY_CLASSES.visuallyHidden}
        >
          {t(SECTION_TITLE[section.id])}
        </h2>
        <Rows model={model} section={section} mode={mode} />
      </FocusZone>
    </section>
  );
}

function PanedSettings(props: {
  readonly model: SettingsModel;
  readonly mode: UiMode;
  readonly wall: boolean;
}) {
  const { model, mode, wall } = props;
  const { t } = useTranslator();
  // Another section's pane is another page to measure, and so is About's once its facts have come: the page
  // can keep its height and move its rows (usePageReveal).
  useStore(model.selected);
  useStore(model.version);
  useStore(model.films);
  // The route says it for the laptop; the TV hears it from the screen alone (stage/DESIGN.md §3).
  useStage(wall ? { tableTop: 376 } : null);
  useTitleLine(wall ? null : { title: t('settings.title') });
  const { page, reveal } = usePageReveal(mode);
  return (
    <OnWall.Provider value={wall}>
      <div class={cx(styles.settings, !wall && styles.pages)} ref={page}>
        <FocusZone id="page" layout="column" defaultChild="panes" reveal={reveal}>
          {wall ? (
            <PageWall model={model} page={page} mode={mode} />
          ) : (
            <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('settings.title')}</h1>
          )}
          <FocusZone id="panes" layout="row" defaultChild="sections" class={styles.panes}>
            <SectionList model={model} />
            <Pane model={model} mode={mode} />
          </FocusZone>
        </FocusZone>
      </div>
    </OnWall.Provider>
  );
}

/** One page at a time: the list of the sections, or, on its own address, the rows of one. */
function SinglePage({ model, mode }: { readonly model: SettingsModel; readonly mode: UiMode }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const selected = useStore(model.selected);
  const section = model.page ? model.sections.find(({ id }) => id === selected) : undefined;
  // A laptop's window this narrow has no room for the wall: the plain stage.
  useStage(mode === 'desktop' ? { tableTop: 134 } : null);
  const { page, reveal } = usePageReveal(mode);
  return (
    <div class={styles.page} ref={page}>
      <FocusZone
        id="page"
        layout="column"
        reveal={reveal}
        defaultChild={section === undefined ? sectionFocusId(selected) : `row.${section.rows[0]}`}
      >
        <PageTop
          mode={mode}
          title={t(section === undefined ? 'settings.title' : SECTION_TITLE[section.id])}
          onBack={() => model.back()}
        />
        {section === undefined ? (
          <nav class={styles.rows} aria-label={t('settings.sections')}>
            {model.sections.map(({ id }) => (
              <div key={id} class={styles.sectionSlot}>
                <SettingsRow
                  id={sectionFocusId(id)}
                  label={t(SECTION_TITLE[id])}
                  onSelect={() => {
                    // For Back: a tap doesn't focus a button everywhere (Safari).
                    engine.focus(scoped(sectionFocusId(id)), { source: 'pointer' });
                    model.openSection(id);
                  }}
                />
              </div>
            ))}
          </nav>
        ) : (
          <Rows model={model} section={section} mode={mode} />
        )}
      </FocusZone>
    </div>
  );
}

/**
 * Keeps the focus when another layout replaces this one (a UI-mode switch, a resize, the Fold). The old
 * layout's nodes unregister before the new ones register, so the engine alone would rescue the focus
 * elsewhere: what had it is read while rendering the new layout, before the old one unmounts, and
 * focused again once the new one is registered; what the new one doesn't have lands on the open
 * section. A focus in a sheet or a dialog is the overlay's, which gives it back itself.
 */
function useFocusAcrossLayouts(model: SettingsModel, layout: string): void {
  const { engine, scope, scoped } = useFocusEngine();
  const shown = useRef(layout);
  const kept = useRef<FocusId | null>(null);
  if (shown.current !== layout) {
    shown.current = layout;
    kept.current = engine.focused.get()?.id ?? null;
  }
  useLayoutEffect(() => {
    const id = kept.current;
    kept.current = null;
    if (id === null || !id.startsWith(`${scope}/`)) return;
    // The choices of When a stream fails are one row where there is a wall: their zone has its name.
    const row = scoped('row.other-sources');
    const to = id.startsWith(`${row}.`) ? row : id;
    const has = [to, scoped(sectionFocusId(model.selected.get()))].find((each) =>
      document.querySelector(`[data-focus-id="${each}"], [data-focus-id^="${each}."]`),
    );
    engine.focus(has ?? scoped('page'));
  }, [engine, model, scope, scoped, layout]);
}

function SettingsView({ model }: ScreenProps<SettingsModel>) {
  // A switch (US-15) or a resize renders the other layout on the same model: the section stays
  // selected, and the focus stays where it was.
  const mode = useUiMode();
  const layout = useLayout(mode);
  useFocusAcrossLayouts(model, `${mode} ${layout}`);
  return layout === 'list' ? (
    <SinglePage model={model} mode={mode} />
  ) : (
    <PanedSettings model={model} mode={mode} wall={layout === 'wall'} />
  );
}

/** About on its own screen (S19): the phone's, and Welcome's (US-54). */
function AboutView({ model }: ScreenProps<SettingsBaseModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const { page, reveal } = usePageReveal(mode);
  return (
    <div class={styles.page} ref={page}>
      <FocusZone id="page" layout="column" reveal={reveal}>
        <PageTop mode={mode} title={t('settings.section.about')} onBack={() => model.back()} />
        <AboutContent model={model} />
      </FocusZone>
    </div>
  );
}

/** Settings (S17) of one feature instance, and the page of one section. */
export function settingsScreen(shared: SettingsShared): ScreenModule {
  return defineScreen({
    createModel: (ctx, { section }) => createSettingsModel(ctx, shared, section),
    View: SettingsView,
  });
}

/** About (S19) of one feature instance. */
export function aboutScreen(shared: SettingsShared): ScreenModule {
  return defineScreen({ createModel: (ctx) => createAboutModel(ctx, shared), View: AboutView });
}

export { licencesScreen } from './licences-screen.tsx';
