// @salon/core/domain: entities, ids and the error list (03 §3.4.1, §5, §6.1). Imports nothing
// outside core/domain (03 §3.1 rule 1). The pure rules are exported from here too: the
// content-language classifier and the text normaliser (CORE-18a); progress, the next episode, TMDB
// image sizes and the adult keywords (CORE-09a); matching across saved accounts (CORE-19b); clean
// titles (US-29b); smart categories (US-64); Salon's own categories (US-72).
export * from './account.ts';
export * from './adult/index.ts';
export * from './catalogue.ts';
export * from './errors.ts';
export * from './ids/index.ts';
export * from './images/index.ts';
export * from './language/index.ts';
export * from './language-prefs.ts';
export * from './library.ts';
export * from './matching/index.ts';
export * from './progress/index.ts';
export * from './result.ts';
export * from './salon/index.ts';
export * from './smart/index.ts';
export * from './text/index.ts';
