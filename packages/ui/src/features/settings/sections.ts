// Which sections and rows Settings shows (UI-08; 05 §4.12, P6). Pure: the deps say what is built.
// A row whose feature isn't built yet is hidden, never shown greyed out with nothing behind it,
// and a section left with no row is hidden too (05 P6: "Empty menus are never shown"). About always
// shows. Accounts opens the Accounts manager (US-06); Data and privacy holds Export and Import
// library (US-41), then US-53's four actions; Playback's When a stream fails (US-66) shows with two
// or more saved accounts, counted when Settings opens: the count changes on other screens (the
// Accounts manager, the form, Welcome), and Settings is built again each time it opens (after an
// import that added accounts, the next time); so does Accounts' Live TV from every account (US-67),
// under Manage accounts. A row still to come: Adult keywords (US-49's open point: the keyword
// editor).
import { salonCategoryOf, type SalonCategory } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import type { BackupRowId, DataRowId, RowId, Section, SectionId, SettingsParts } from './types.ts';

/** Export and Import library (US-41), before the rows that take something away. */
const BACKUP_ROWS: readonly BackupRowId[] = ['export', 'import'];

/** Data and privacy's rows (US-53), in 05 §4.12's order. */
const DATA_ROWS: readonly DataRowId[] = [
  'clear-cache',
  'clear-progress',
  'remove-accounts',
  'reset-app',
];

/** 05 §4.12's order. */
const ORDER: readonly SectionId[] = [
  'accounts',
  'playback',
  'content',
  'display',
  'data',
  'diagnostics',
  'about',
];

/** When a stream fails shows with two or more saved accounts (US-66 AC1, AC3; ADR-0020 §3.1). */
function severalAccounts(deps: SettingsParts): boolean {
  return (deps.otherSources?.accounts.list.get().length ?? 0) >= 2;
}

/** So does Live TV from every account (US-66 AC2, AC3; ADR-0020 §4.1). */
function liveTogether(deps: SettingsParts): boolean {
  return (deps.liveTogether?.accounts.list.get().length ?? 0) >= 2;
}

/** The entries taken off Salon's list, of every kind (US-72 AC12). */
export const hiddenOf = (deps: Pick<SettingsParts, 'salon'>): readonly SalonCategory[] =>
  (deps.salon?.value.get().hidden ?? []).flatMap((id) => salonCategoryOf(id) ?? []);

function rowsOf(id: SectionId, deps: SettingsParts): RowId[] {
  const pages = deps.pages ?? {};
  switch (id) {
    case 'accounts':
      // Manage accounts, then Live TV from every account (05 §4.12: "the pane also has"), then, in the
      // Android app, the home server, which searches them and passes them on (AND-03).
      return [
        ...(deps.accounts === undefined ? [] : (['accounts'] as const)),
        ...(liveTogether(deps) ? (['live-together'] as const) : []),
        ...(import.meta.env.SALON_ANDROID && pages.homeserver !== undefined
          ? (['homeserver'] as const)
          : []),
      ];
    case 'playback':
      // When Salon opens (PERS-05), Autoplay next episode (US-35), When a stream fails (US-66), then Audio and subtitles
      // (US-44a), as 05 §4.12 lists them.
      return [
        ...(deps.start === undefined ? [] : (['start'] as const)),
        ...(deps.autoplay === undefined ? [] : (['autoplay'] as const)),
        ...(severalAccounts(deps) ? (['other-sources'] as const) : []),
        ...(pages.tracks === undefined ? [] : (['tracks'] as const)),
      ];
    case 'content':
      // Content languages (US-63b), what is hidden of Salon's categories (US-72), then Show adult
      // categories (US-49), as 05 §4.12 lists them.
      return [
        ...(pages.languages === undefined ? [] : (['languages'] as const)),
        ...(hiddenOf(deps).length === 0 ? [] : (['salon-hidden'] as const)),
        ...(deps.adult === undefined ? [] : (['adult'] as const)),
      ];
    case 'display':
      // The interface language switches at run time (UI-03; UI-09 stores the choice); the
      // interface mode is US-15's, through `AppContext.ui`.
      return ['interface-language', 'interface-mode'];
    case 'data':
      if (deps.data === undefined) return [];
      return [...(deps.data.backup === undefined ? [] : BACKUP_ROWS), ...DATA_ROWS];
    case 'diagnostics':
      return pages.diagnostics === undefined ? [] : ['diagnostics'];
    case 'about':
      return ['about'];
  }
}

/** The sections to show, in order, each with its rows. */
export function visibleSections(deps: SettingsParts): Section[] {
  return ORDER.map((id) => ({ id, rows: rowsOf(id, deps) })).filter((s) => s.rows.length > 0);
}

/**
 * A section's rows in one layout: the TV's has neither Export nor Import library, on any device
 * (US-41 AC1), since a remote can't drive the system's file window.
 */
export function rowsIn(section: Section, mode: UiMode): readonly RowId[] {
  const hidden: readonly RowId[] = mode === 'tv' ? BACKUP_ROWS : [];
  return section.rows.filter((row) => !hidden.includes(row));
}
