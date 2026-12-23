// The sections that have a tab on the table (UI-13c). Alone in its file: the first download asks it
// whether a screen has the title's line (entry.ts), and the chunk entry.ts loads asks it too.
import { TOP_SECTIONS } from '../header/sections.ts';
import type { TopSection } from '../types.ts';

/** Settings has no tab: it is the last row of the accounts' sheet (05 §4.4). */
export const TABS = TOP_SECTIONS.filter((def) => def.apart !== true);

/** Whether the tabs stand under a screen of `section`: the four sections', and what is inside them. */
export const tabsOf = (section: TopSection | null): section is TopSection =>
  TABS.some((def) => def.id === section);
