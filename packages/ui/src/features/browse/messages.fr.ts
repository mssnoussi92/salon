// The browse screen's words in French (US-26, US-32). Draft wording: someone at home checks the
// French (05 §10.2). A narrow no-break space (U+202F) before ? and : (05 §7.6, French typography).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';
import type { browseEn } from './messages.en.ts';

export const browseFr = {
  'browse.movie.categories': 'Catégories de films',
  'browse.series.categories': 'Catégories de séries',
  'browse.movie.count': (n: number) => plural('fr', n, { one: '# film', other: '# films' }),
  'browse.series.count': (n: number) => plural('fr', n, { one: '# série', other: '# séries' }),
  'browse.movie.none': 'Ce fournisseur n’a aucune catégorie de films.',
  'browse.series.none': 'Ce fournisseur n’a aucune catégorie de séries.',
  'browse.movie.failed': 'Impossible de charger les catégories de films',
  'browse.series.failed': 'Impossible de charger les catégories de séries',
  'browse.series.soon': 'Les pages des séries arrivent bientôt.',
  'browse.favourites': 'Favoris',
  'browse.smart.movies.top': 'Les mieux notés',
  'browse.smart.movies.recent.fr': 'Films récents en français',
  'browse.smart.movies.recent.ar': 'Films récents en arabe',
  'browse.smart.movies.recent.en': 'Films récents en anglais',
  'browse.smart.movies.dub.ar': 'Doublés en arabe',
  'browse.smart.series.top': 'Les mieux notées',
  'browse.smart.series.dub.ar': 'Doublées en arabe',
  'browse.movie.favourites.empty':
    'Aucun film favori pour l’instant. Ouvrez un film et choisissez Favori.',
  'browse.series.favourites.empty':
    'Aucune série favorite pour l’instant. Ouvrez une série et choisissez Favori.',

  'browse.category': 'Catégorie',
  'browse.sort': 'Tri',
  'browse.sort.title': 'Trier par',
  'browse.sort.provider': 'Ordre du fournisseur',
  'browse.sort.added': 'Ajouts récents',
  'browse.sort.az': 'A–Z',
  'browse.sort.rating': 'Note',
  'browse.sort.unsaved':
    'Cet appareil n’a pas pu garder l’ordre de tri. Il s’applique jusqu’au rechargement de la page.',

  'browse.source': 'Depuis',
  'browse.source.name': (source: string, n: number) =>
    `Source\u202f: ${source}. ${plural('fr', n, { one: '# source', other: '# sources' })} pour cette catégorie.`,
  'browse.source.title': 'Afficher cette catégorie depuis',
  'browse.together': (nicknames: string) => `Ensemble\u202f: ${nicknames}`,
  'browse.movie.many': (nickname: string) =>
    `«\u00a0${isolate(nickname)}\u00a0» a trop de films ici pour les montrer avec les autres. Choisissez-le dans Depuis.`,
  'browse.series.many': (nickname: string) =>
    `«\u00a0${isolate(nickname)}\u00a0» a trop de séries ici pour les montrer avec les autres. Choisissez-le dans Depuis.`,

  'browse.wall.rating': (value: string) => `note ${value}`,
  'browse.left': (duration: string) => `Il reste ${duration}`,
  'browse.position': (position: string, total: string) => `${position} sur ${total}`,

  'browse.loading': (name: string) => `Chargement de ${isolate(name)}…`,
  'browse.loading.from': (name: string, nickname: string) =>
    `Chargement de ${isolate(name)} depuis «\u00a0${isolate(nickname)}\u00a0»…`,
  'browse.loading.categories': 'Chargement des catégories…',
  'browse.slow': 'Le fournisseur met du temps à répondre.',
  'browse.cancel': 'Annuler',

  'browse.empty': 'Cette catégorie est vide chez le fournisseur.',
  'browse.hidden': 'Aucune catégorie n’est affichée ici. Choisissez-les dans Langues des contenus.',
  'browse.hidden.action': 'Langues des contenus',

  'browse.failed': (name: string) => `Impossible de charger ${isolate(name)}`,
  'browse.failed.from': (name: string, nickname: string) =>
    `Impossible de charger ${isolate(name)} depuis «\u00a0${isolate(nickname)}\u00a0»`,
  'browse.failed.cancelled': 'Le chargement a été arrêté.',
  'browse.retry': 'Réessayer',
} satisfies typeof browseEn;
