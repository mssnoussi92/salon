// Search's words in French (US-37; 05 §4.10). The status line's are 05 §4.10's table; the others are a
// draft that someone at home checks (05 §10.2).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';
import type { searchEn } from './messages.en.ts';

const quoted = (words: string): string => `«\u00a0${isolate(words)}\u00a0»`;

const only = (where: string, now: string): string =>
  `Dans ${where}, la recherche ne porte${now} que sur les catégories déjà ouvertes.`;

export const searchFr = {
  'search.title': 'Recherche',
  'search.field': 'Rechercher des chaînes, des films et des séries',
  'search.placeholder': 'Un titre ou une chaîne',
  /** The TV, beside the empty field (UI-10). */
  'search.ok': 'Appuyez sur OK pour écrire',
  'search.clear': 'Effacer le texte',
  'search.cancel': 'Annuler',
  'search.parts': 'Afficher',
  'search.part.all': 'Tout',
  'search.part.live': 'Chaînes',
  'search.part.movie': 'Films',
  'search.part.series': 'Séries',
  'search.all': (n: number) => `Tout voir (${String(n)})`,
  'search.found': (live: number, movie: number, series: number) =>
    [
      plural('fr', live, { one: '# chaîne', other: '# chaînes' }),
      plural('fr', movie, { one: '# film', other: '# films' }),
      plural('fr', series, { one: '# série', other: '# séries' }),
    ].join(', '),
  'search.start': 'Recherchez des chaînes, des films et des séries.',
  'search.none': (query: string) =>
    `Aucun résultat pour ${quoted(query)}. Vérifiez l’orthographe, ou essayez avec moins de mots.`,
  'search.none.yet': (query: string) => `Aucun résultat pour ${quoted(query)} pour l’instant.`,
  'search.none.live': (query: string) => `Aucune chaîne ne correspond à ${quoted(query)}.`,
  'search.none.movie': (query: string) => `Aucun film ne correspond à ${quoted(query)}.`,
  'search.none.series': (query: string) => `Aucune série ne correspond à ${quoted(query)}.`,
  'search.failed': 'La recherche n’a pas abouti',
  'search.line.minute':
    'La recherche complète sera prête dans une minute environ. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
  'search.line.minutes':
    'La recherche complète sera prête dans quelques minutes. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
  'search.line.late':
    'La recherche complète prend plus de temps que d’habitude. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
  'search.line.late.step': (step: string) =>
    `La recherche complète prend plus de temps que d’habitude (${step}). Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.`,
  'search.step.categories': 'lecture des catégories',
  'search.step.live': 'lecture des chaînes',
  'search.step.movies': 'lecture des films',
  'search.step.series': 'lecture des séries',
  'search.step.saving': 'presque prête',
  'search.line.limited':
    'La recherche est limitée en ce moment. Elle ne porte que sur les catégories déjà ouvertes.',
  'search.line.soon.one': (nickname: string) => only(quoted(nickname), ' pour l’instant'),
  'search.line.soon.some': (n: number) => only(`${String(n)} de vos comptes`, ' pour l’instant'),
  'search.line.limited.one': (nickname: string) => only(quoted(nickname), ''),
  'search.line.limited.some': (n: number) => only(`${String(n)} de vos comptes`, ''),
} satisfies typeof searchEn;
