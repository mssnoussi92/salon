// The sections that have a tab on the table (UI-13c). Alone in its file: the first download asks it
// whether a screen has the title's line (entry.ts), and the chunk entry.ts loads asks it too.
import { SEARCH_SECTION, TOP_SECTIONS } from '../header/sections.ts';
import type { TopSection } from '../types.ts';

/** Settings has no tab: it is the last row of the accounts' sheet (05 §4.4). */
const TABS = TOP_SECTIONS.filter((def) => def.apart !== true);
const WITH_SEARCH = [...TABS, SEARCH_SECTION];

/** The table's tabs: Search is the fifth where it has a screen (US-37; 05 §3.1). */
export const tabsWith = (search: boolean) => (search ? WITH_SEARCH : TABS);

/** Whether the tabs stand under a screen of `section`: a tab's own, and what is inside it. */
export const tabsOf = (section: TopSection | null): section is TopSection =>
  WITH_SEARCH.some((def) => def.id === section);
