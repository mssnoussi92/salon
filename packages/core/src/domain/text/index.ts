// Text rules in the domain (CORE-18a; ADR-0019 §7, AM-21): the Arabic-aware normaliser that the
// content-language classifier and, from v0.2, `core/search` share; and the clean titles of films and
// series (US-29b; PRD US-29), with their rules as data; and the names of channels (CHORE-NAMES-20).
export { channelTitleOf } from './channel-name.ts';
export { cleanTitle, type CleanTitle } from './clean-title.ts';
export { isHeading } from './heading.ts';
export { itemTitleOf } from './item-title.ts';
export { foldWords, normaliseText, withoutArticle } from './normalise.ts';
export { TITLE_RULES, type TitleRules } from './title-rules.ts';
export { areTags } from './title-tags.ts';
