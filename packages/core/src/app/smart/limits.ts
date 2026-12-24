// The numbers of a smart category (US-64; DESIGN.md §5, §6), as data. Measured on the synthetic
// catalogue and in the build container; UNVERIFIED on the owner's devices.
import type { SmartPages } from './types.ts';

export const SMART_PAGES: SmartPages = {
  titles: 100,
  ahead: 40,
  maxCards: 500,
  maxTitles: 2_000,
  homeCards: 20,
  togetherMs: 400,
  // As long as the companion has for a page (index-calls.ts).
  answerMs: 3_000,
  // The rail opens what the focus rests on for 350 ms (05 UX-7), so to walk past a smart category and
  // read its name opens it too. A wall of posters that is looked at stays longer than this, and a build
  // takes a minute: nobody sees it begin 2 s later. A proposal: PR 5 chooses.
  stayMs: 2_000,
};
