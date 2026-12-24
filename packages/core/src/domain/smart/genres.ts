// The genres that a provider's own text names (US-64; DESIGN.md §3; PRD HOME-05), pure:
//
//   genresOf('Action, Drama')                    // ['action', 'drama']
//   genresOf('Science-Fiction & Fantastique')    // ['fantasy', 'science-fiction']
//   genresOf('Talk')                             // []
import { foldWords } from '../text/normalise.ts';
import { GENRE_RULES, type GenreRules } from './genre-rules.ts';
import { GENRE_IDS, type GenreId } from './types.ts';

/** One entry of a list compares by its words: `Sci-Fi` and `sci fi` are one. */
const keyOf = (text: string): string => foldWords(text).join(' ');

const tables = new WeakMap<GenreRules, ReadonlyMap<string, GenreId>>();

function tableOf(rules: GenreRules): ReadonlyMap<string, GenreId> {
  const known = tables.get(rules);
  if (known !== undefined) return known;
  const table = new Map<string, GenreId>();
  for (const id of GENRE_IDS) {
    for (const word of rules.words[id]) table.set(keyOf(word), id);
  }
  tables.set(rules, table);
  return table;
}

/** In the order of `GENRE_IDS`, each once. A word that the rules don't know gives none. */
export function genresOf(
  text: string | undefined,
  rules: GenreRules = GENRE_RULES,
): readonly GenreId[] {
  if (text === undefined) return [];
  const table = tableOf(rules);
  const found = new Set(text.split(rules.separators).map((part) => table.get(keyOf(part))));
  return GENRE_IDS.filter((id) => found.has(id));
}
