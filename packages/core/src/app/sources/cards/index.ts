// One card per film and per series across the accounts (CORE-20; OD-24). DESIGN PR: the shapes, the
// numbers and the pure rules; `createTitleCards` comes with DESIGN.md §12's pull requests.
export { copiesInOrder, nextCopies } from './best.ts';
export { createCardJoin, keyCopies, type CardJoin, type KeyedCopy } from './join.ts';
export { cardLanguages } from './languages.ts';
export { CARD_LIMITS, maxCopiesOf } from './limits.ts';
export { placeCards, type PlacedCards } from './place.ts';
export {
  copiesToWrite,
  joinLastEpisodes,
  joinRecords,
  lastEpisodeOf,
  newestOf,
  recordsOfTitle,
  resumeAcross,
  type RecordsOptions,
} from './records.ts';
export { nextElsewhere, sameEpisode } from './series.ts';
export type {
  CardCopies,
  CardLibrary,
  CardLimits,
  CardMemory,
  CopyChoice,
  EntryCards,
  ItemOrder,
  MemberApart,
  TitleCard,
  TitleCards,
  TitleCardsVisit,
  TitleRecords,
} from './types.ts';
