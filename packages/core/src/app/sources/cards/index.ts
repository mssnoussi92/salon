// One card per film and per series across the accounts (CORE-20; OD-24): the shapes, the numbers, the
// pure rules, the entry that is open and the libraries by title. A card's copies come with DESIGN.md
// §12's pull requests.
export { copiesInOrder, nextCopies, unstatedCopies } from './best.ts';
export { cardKeyOf, createCardCopies, type CardCopiesDeps } from './card-copies.ts';
export { goesByTitle } from './by-title.ts';
export { createCardLibrary, type CardLibraryDeps } from './card-library.ts';
export { createCardMemory, followLeft, type CardMemoryDeps, type LeftDeps } from './card-memory.ts';
export { createCardEpisodes, type CardEpisodesDeps } from './episodes.ts';
export { createCardJoin, keyCopies, type CardJoin, type KeyedCopy } from './join.ts';
export { cardLanguages } from './languages.ts';
export { CARD_LIMITS, maxCopiesOf } from './limits.ts';
export { placeCards, type PlacedCards } from './place.ts';
export {
  cardOfRecords,
  copiesToWrite,
  joinLastEpisodes,
  joinRecords,
  lastEpisodeOf,
  minuteFor,
  newestOf,
  recordsOfTitle,
  resumeAcross,
  type RecordsOptions,
} from './records.ts';
export { nextElsewhere, sameEpisode } from './series.ts';
export { createTitleCards } from './title-cards.ts';
export type {
  CardCopies,
  CardEpisodes,
  CardLibrary,
  CardLimits,
  CardMemory,
  CopyChoice,
  EntryCards,
  EpisodeRef,
  ItemOrder,
  MemberApart,
  TitleCard,
  TitleCards,
  TitleCardsDeps,
  TitleCardsVisit,
  TitleRecords,
} from './types.ts';
