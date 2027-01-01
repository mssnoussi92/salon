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

  'browse.sort': 'Tri',
  'browse.sort.title': 'Trier par',
  'browse.sort.provider': 'Ordre du fournisseur',
  'browse.sort.added': 'Ajouts récents',
  'browse.sort.az': 'A–Z',
  'browse.sort.rating': 'Note',
  'browse.sort.unsaved': import.meta.env.SALON_ANDROID
    ? 'Cet appareil n’a pas pu garder l’ordre de tri. Il s’applique jusqu’à la fermeture de Salon.'
    : 'Cet appareil n’a pas pu garder l’ordre de tri. Il s’applique jusqu’au rechargement de la page.',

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
  'browse.loading.here': 'Chargement…',
  'browse.loading.here.from': (nickname: string) =>
    `Chargement depuis «\u00a0${isolate(nickname)}\u00a0»…`,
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

  'browse.salon.year': (year: string) => `Films ${year}`,
  'browse.salon.theme.new': 'Nouveautés',
  'browse.salon.theme.general': 'Tous genres',
  'browse.salon.theme.general.short': 'Tout',
  'browse.salon.theme.ramadan': 'Ramadan',
  'browse.salon.theme.action': 'Action',
  'browse.salon.theme.comedy': 'Comédie',
  'browse.salon.theme.drama': 'Drame',
  'browse.salon.theme.crime': 'Policier',
  'browse.salon.theme.horror': 'Horreur',
  'browse.salon.theme.scifi': 'Science-fiction',
  'browse.salon.theme.platform': 'Plateformes',
  'browse.salon.theme.saga': 'Sagas',
  'browse.salon.theme.uhd': '4K',
  'browse.salon.theme.shows': 'Émissions',
  'browse.salon.theme.dubbed': 'Doublages',
  'browse.salon.order': 'Ordre de Salon',
  'browse.salon.hidden': (name: string) =>
    `${isolate(name)} n’est plus dans la liste. Ses titres restent dans la recherche et dans les catégories du fournisseur. Réglages → Contenu la fait revenir.`,
  'browse.salon.hidden.unsaved': (name: string) =>
    `Cet appareil n’a pas pu enregistrer le choix\u202f: ${isolate(name)} reviendra à la prochaine ouverture de cette liste.`,
  'browse.movie.over': (count: string) =>
    `${count} films sont ici. Les autres sont dans les catégories du fournisseur.`,
  'browse.series.over': (count: string) =>
    `${count} séries sont ici. Les autres sont dans les catégories du fournisseur.`,
  'browse.salon.empty': 'Rien ici pour l’instant.',
  'browse.salon.empty.year': (year: string) => `Pas encore de films de ${year}.`,
  'browse.salon.away':
    'Le serveur de la maison ne répond pas, et lui seul peut faire cette liste. Les autres marchent toujours.',
} satisfies typeof browseEn;
