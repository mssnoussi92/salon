// Settings (S17) and About (S19) (UI-08; 05 §4.12, §5.2 rows 6, 8, 9, §5.4). One screen, two
// layout families (05 §3.1, UX-1):
// - TV and desktop: two panes. The section list at the inline start selects on focus; Right moves
//   into the pane, toward the inline start returns; Back from the pane returns to the section list
//   on the selected section, and Back from the list goes to Home (the shell: a top-level section).
// - Touch, and desktop in a window too narrow for two panes (a phone switched to Desktop): a
//   grouped list, one group per section under its name; ‹ Back at the top-start; About opens on its
//   own screen. The section of the focused or used row stays selected, so the panes open on it.
// Rows that open another item's page navigate to it; Back brings Settings back on the same section
// and row (the snapshot and the focus memory). About's Open-source licences page (US-54) is in this
// chunk too (licences-screen.tsx).
// The focused row stays in view (05 §5.3 rule 4) in a window shorter than the page (05 §3.2: a TV
// browser's toolbar, a laptop window): on TV the header slides away and the page moves up, by one
// transform past the header's room; with keys on the desktop the window scrolls (page-scroll.ts).
import type { UiMode } from '@salon/core/ports';
import type { FocusId } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { CategoryRow } from '../../components/rows.tsx';
import type { IconName } from '../../icons/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { usePageReveal } from '../tracks/page-scroll.ts';
import {
  ABOUT_FILMS,
  ABOUT_LICENCES,
  ABOUT_RETRY,
  AboutContent,
  focusIdsOf,
  PageTop,
  RowView,
  rowFocusId,
  SECTION_TITLE,
} from './parts.tsx';
import {
  createAboutModel,
  createSettingsModel,
  type SettingsBaseModel,
  type SettingsModel,
} from './settings-model.ts';
import styles from './settings.module.css';
import { rowsIn } from './sections.ts';
import type { Section, SectionId, SettingsShared } from './types.ts';

const SECTION_ICON = {
  accounts: 'account',
  playback: 'play',
  content: 'language',
  display: 'settings',
  data: 'lock',
  diagnostics: 'diagnostics',
  about: 'info',
} as const satisfies Readonly<Record<SectionId, IconName>>;

const sectionFocusId = (id: SectionId): string => `section.${id}`;

/** What stands for a section: its entry in the list (two panes), its rows (the grouped list). */
const sectionFocusIds = (section: Section): readonly string[] => [sectionFocusId(section.id)];
const rowFocusIds = (section: Section): readonly string[] => section.rows.flatMap(focusIdsOf);

/**
 * Selects the section of what takes the focus: `focusIds` gives, for the model's sections, the
 * local focus IDs that stand for each (a section of the list, the rows of a group).
 */
function useSelectOnFocus(
  model: SettingsModel,
  focusIds: (section: Section) => readonly string[],
): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(() => {
    const byFocusId = new Map<FocusId, SectionId>();
    for (const section of model.sections) {
      for (const id of focusIds(section)) byFocusId.set(scoped(id), section.id);
    }
    return engine.focused.subscribe((target) => {
      const id = target === null ? undefined : byFocusId.get(target.id);
      if (id !== undefined) model.select(id);
    });
  }, [engine, model, scoped, focusIds]);
}

/**
 * Two panes need about 720 px: the 240 px list, the gap, and a pane where a row's label and value
 * fit side by side. A narrower window in Desktop mode (a phone switched to Desktop, a narrow laptop
 * window) shows the grouped list, so the Interface mode row stays usable to switch back. TV scales
 * its whole page with the width (UX-2), so it keeps two panes. `settings.module.css` uses the same
 * width for the page margins.
 */
const PANES_QUERY = '(min-width: 720px)';

/** Whether the window is wide enough for two panes; it follows a resize. */
function usePanesFit(): boolean {
  return useMediaQuery(PANES_QUERY, true);
}

/**
 * A section of the list: the kit's rail row, with the accent bar on the selected one. A click or a
 * tap selects it and gives it the focus too, so the focus and the pane agree where a click doesn't
 * focus a button (Safari), and a closing menu gives the focus back to the selected section.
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
      icon={SECTION_ICON[props.section]}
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
  const selected = useStore(model.selected);
  useSelectOnFocus(model, sectionFocusIds);
  return (
    <nav class={styles.sections} aria-label={t('settings.sections')}>
      <FocusZone id="sections" layout="column" defaultChild={sectionFocusId(selected)}>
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

/** The pane of the selected section: its title, then its rows, or About. */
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
        <h2 id={titleId} class={styles.paneTitle}>
          {t(SECTION_TITLE[section.id])}
        </h2>
        {section.id === 'about' ? (
          <AboutContent model={model} />
        ) : (
          rowsIn(section, mode).map((row) => (
            <div key={row} class={styles.rowSlot}>
              <RowView model={model} row={row} />
            </div>
          ))
        )}
      </FocusZone>
    </section>
  );
}

function PanedSettings({ model, mode }: { readonly model: SettingsModel; readonly mode: UiMode }) {
  const { t } = useTranslator();
  // Another section's pane is another page to measure.
  useStore(model.selected);
  const { page, reveal } = usePageReveal(mode, { underHeader: true });
  return (
    <div class={styles.page} ref={page}>
      <FocusZone id="page" layout="column" defaultChild="panes" reveal={reveal}>
        <PageTop model={model} mode={mode} title={t('settings.title')} />
        <FocusZone id="panes" layout="row" defaultChild="sections" class={styles.panes}>
          <SectionList model={model} />
          <Pane model={model} mode={mode} />
        </FocusZone>
      </FocusZone>
    </div>
  );
}

/**
 * One group of the phone's list: the section's name, then its rows. Using a row (OK, a click, a
 * tap: the kit's controls all act through a click) selects its section first, also where a tap
 * doesn't focus a button (Safari), so a switch to two panes opens on the row's section.
 */
function Group({ model, section }: { readonly model: SettingsModel; readonly section: Section }) {
  const { t } = useTranslator();
  const titleId = useFocusEngine().scoped(`group-${section.id}`);
  return (
    <section
      class={styles.group}
      aria-labelledby={titleId}
      onClickCapture={() => model.select(section.id)}
    >
      <h2 id={titleId} class={styles.groupTitle}>
        {t(SECTION_TITLE[section.id])}
      </h2>
      <FocusZone id={`group.${section.id}`} layout="column">
        {section.rows.map((row) => (
          <div key={row} class={styles.rowSlot}>
            <RowView model={model} row={row} />
          </div>
        ))}
      </FocusZone>
    </section>
  );
}

function GroupedSettings(props: { readonly model: SettingsModel; readonly mode: UiMode }) {
  const { model } = props;
  const { t } = useTranslator();
  const selected = useStore(model.selected);
  useSelectOnFocus(model, rowFocusIds);
  const { page, reveal } = usePageReveal(props.mode);
  return (
    <div class={styles.page} ref={page}>
      {/* A switch from two panes whose focused section is gone lands on that section's group. */}
      <FocusZone id="page" layout="column" defaultChild={`group.${selected}`} reveal={reveal}>
        <PageTop model={model} mode={props.mode} title={t('settings.title')} />
        <div class={styles.groups}>
          {model.sections.map((section) => (
            <Group key={section.id} model={model} section={section} />
          ))}
        </div>
      </FocusZone>
    </div>
  );
}

/**
 * Where the focus goes in the other layout. The grouped list: a row stays on its row, a section of
 * the list goes to its group, and a control of the About pane to About's row. Two panes: a row of
 * the selected section (the focused or used row's) stays on its row, any other row goes to the
 * selected section, and About's row to its section. ‹ Back stays on ‹ Back where there is one (not
 * on TV).
 */
function landingIn(
  model: SettingsModel,
  layout: { readonly grouped: boolean; readonly back: boolean },
  scoped: (id: string) => FocusId,
): Map<FocusId, string> {
  const selected = model.selected.get();
  const to = new Map<FocusId, string>();
  if (layout.back) to.set(scoped('back'), 'back');
  // About's controls show in its pane only; the grouped list has About's row instead.
  for (const id of [ABOUT_RETRY, ABOUT_LICENCES, ABOUT_FILMS]) {
    to.set(scoped(id), layout.grouped ? rowFocusId('about') : id);
  }
  for (const section of model.sections) {
    const list = sectionFocusId(section.id);
    to.set(scoped(list), layout.grouped ? `group.${section.id}` : list);
    for (const row of section.rows) {
      const inPane = section.id === selected && row !== 'about';
      // A group's choices (When a stream fails, US-66) each land on themselves.
      for (const id of focusIdsOf(row)) {
        to.set(scoped(id), layout.grouped || inPane ? id : sectionFocusId(selected));
      }
    }
  }
  return to;
}

/**
 * Keeps the focus when the other layout replaces this one (a UI-mode switch, a resize across the
 * panes' width). The old layout's nodes unregister before the new ones register, so the engine
 * alone would rescue the focus elsewhere: what had it is read while rendering the new layout,
 * before the old one unmounts, and focused again once the new one is registered. A focus in a menu
 * or a dialog is the overlay's, which gives it back itself.
 */
function useFocusAcrossLayouts(model: SettingsModel, grouped: boolean, mode: UiMode): void {
  const { engine, scoped } = useFocusEngine();
  const shown = useRef(grouped);
  const kept = useRef<FocusId | null>(null);
  if (shown.current !== grouped) {
    shown.current = grouped;
    kept.current = engine.focused.get()?.id ?? null;
  }
  useLayoutEffect(() => {
    const id = kept.current;
    kept.current = null;
    const layout = { grouped, back: mode !== 'tv' };
    const target = id === null ? undefined : landingIn(model, layout, scoped).get(id);
    if (target !== undefined) engine.focus(scoped(target));
  }, [engine, model, scoped, grouped, mode]);
}

function SettingsView({ model }: ScreenProps<SettingsModel>) {
  // A switch (US-15) or a resize renders the other layout on the same model: the section stays
  // selected, and the focus stays where it was.
  const mode = useUiMode();
  const panesFit = usePanesFit();
  const grouped = mode === 'touch' || (mode === 'desktop' && !panesFit);
  useFocusAcrossLayouts(model, grouped, mode);
  return grouped ? (
    <GroupedSettings model={model} mode={mode} />
  ) : (
    <PanedSettings model={model} mode={mode} />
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
        <PageTop model={model} mode={mode} title={t('settings.section.about')} />
        <div class={styles.aboutPage}>
          <AboutContent model={model} />
        </div>
      </FocusZone>
    </div>
  );
}

/** Settings (S17) of one feature instance. */
export function settingsScreen(shared: SettingsShared): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createSettingsModel(ctx, shared),
    View: SettingsView,
  });
}

/** About (S19) of one feature instance. */
export function aboutScreen(shared: SettingsShared): ScreenModule {
  return defineScreen({ createModel: (ctx) => createAboutModel(ctx, shared), View: AboutView });
}

export { licencesScreen } from './licences-screen.tsx';
