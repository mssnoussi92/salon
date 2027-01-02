// The join of several accounts' pages, as one list of cards that keeps still (./smart-list.ts), with each
// index's pages in order (./index-pages.ts): a part of the app on its own. The actors' chunk (US-75) has it
// in it. Salon's own films and series (US-72, US-74) are given it, as `TitlesJoin`: it loads after their
// chunk, which has no room left for it (04 B6).
import { createIndexPages } from './index-pages.ts';
import { createSmartList } from './smart-list.ts';

export const TITLES_JOIN = { createSmartList, createIndexPages };
export type TitlesJoin = Readonly<typeof TITLES_JOIN>;
