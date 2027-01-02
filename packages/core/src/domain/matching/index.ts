// Matching across saved accounts in the domain (CORE-19b; ADR-0020 §2): category keys, item facts
// and levels, with the matching rules as data. The finder and grouped Live TV that use them are in
// core/app/sources.
export { categoryKeyOf } from './category-key.ts';
export {
  cardMatchOf,
  copyLanguagesOf,
  nameLanguagesOf,
  titleFactsOf,
  type CardItem,
  type CardMatch,
} from './card.ts';
export { compareEpisodeCopies, compareItems, rankCandidates, sayTheSame } from './compare.ts';
export { channelFactsOf, compareChannels, type ChannelFacts } from './channels.ts';
export { itemFactsOf } from './item-facts.ts';
export { MATCHING_RULES } from './all-rules.ts';
export { ITEM_MATCHING_RULES, MATCH_RULES } from './rules.ts';
export {
  MATCH_LEVELS,
  type CategoryKeyInput,
  type CategoryKeyOf,
  type CategoryMatchKey,
  type CompareEpisodeCopies,
  type CompareItems,
  type EpisodeMatchFacts,
  type ItemFactsInput,
  type ItemFactsOf,
  type ItemMatchFacts,
  type ItemMatchingRules,
  type MatchingRules,
  type MatchLevel,
  type MatchRules,
  type RankCandidates,
  type RankedCandidate,
} from './types.ts';
