// Salon's own categories over every account (US-72; ADR-0024): the entries of a rail, the rail while the
// accounts answer, what the household chose about it, the shapes and the bounds. No screen uses it yet;
// the ones that will load it in their own chunk, never in the first download.
export { createSalonChoices, salonChoicesOf, type SalonChoicesSetting } from './choices.ts';
export { entryIn } from './entries.ts';
export { createSalonEntryTitles, type SalonEntryTitlesDeps } from './entry-titles.ts';
export { createIndexEntries, type IndexEntriesDeps } from './index-entries.ts';
export { createSalonChannels, type SalonChannelsDeps } from './live-reading.ts';
export { maxChannelsOf, SALON_READING } from './limits.ts';
export { cardsOf, TOP_CARDS, type CardsThere } from './origins/cards-of.ts';
export { createOriginRails, type OriginRailsDeps } from './origins/origin-rails.ts';
export { NO_FILTERS, ORIGIN_GENRES } from './origins/places.ts';
export type {
  OriginEntry,
  OriginEntryId,
  OriginFilters,
  OriginPlace,
  OriginRail,
  OriginRails,
  OriginRailState,
  OriginRailVisit,
  OriginRow,
} from './origins/types.ts';
export { createSalonRails, type SalonRailsDeps } from './rails.ts';
export { createSalonTitles, type SalonTitlesDeps } from './title-reading.ts';
export {
  createSectionBuilds,
  type SectionBuilds,
  type SectionBuildsDeps,
} from './section-builds.ts';
export type {
  ListRead,
  Narrowing,
  PlanReads,
  ReadingLimits,
  ReadingState,
  SalonBlock,
  SalonChannels,
  SalonChannelsState,
  SalonChannelsVisit,
  SalonEntry,
  SalonEntryTitles,
  SalonEntryVisit,
  SalonPlace,
  SalonRail,
  SalonRails,
  SalonRailState,
  SalonRailVisit,
  SalonReadState,
  SalonReadVisit,
  SalonRow,
  SalonTitles,
  SalonTitlesState,
  SalonTitlesVisit,
  ServerMember,
} from './types.ts';
