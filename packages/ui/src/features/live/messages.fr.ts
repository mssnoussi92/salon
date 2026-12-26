// Live TV's words in French (US-19). Draft wording: someone at home checks the French (05 §10.2).
// A narrow no-break space (U+202F) before ? and : (05 §7.6, French typography).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';
import type { liveEn } from './messages.en.ts';

export const liveFr = {
  'live.categories': 'Catégories de chaînes',
  'live.count': (n: number) => plural('fr', n, { one: '# chaîne', other: '# chaînes' }),
  'live.none': 'Ce fournisseur n’a aucune chaîne en direct.',
  'live.failed.categories': 'Impossible de charger les catégories de chaînes',

  'live.category': 'Catégorie',
  'live.category.all': 'Toutes les catégories',
  'live.filter': 'Rechercher une catégorie',
  'live.filter.none': (text: string) => `Aucune catégorie ne correspond à « ${isolate(text)} ».`,

  'live.accounts': (n: number) => plural('fr', n, { one: '# compte', other: '# comptes' }),
  'live.accounts.short': (n: number) => plural('fr', n, { one: '# cpte', other: '# cptes' }),
  'live.sources': (n: number) => plural('fr', n, { one: '# source', other: '# sources' }),
  'live.sources.also': (names: string) => `, aussi sur ${names}`,
  'live.sources.title': (n: number) => plural('fr', n, { one: 'Source', other: 'Sources' }),
  'live.sources.first': '(lue en premier)',
  'live.awaiting': 'Chargement des autres comptes…',
  'live.left.out': (nickname: string) => `«\u00a0${isolate(nickname)}\u00a0» n’a pas répondu.`,
  'live.left.out.large': (nickname: string) =>
    `«\u00a0${isolate(nickname)}\u00a0»\u00a0: cette catégorie est trop volumineuse pour cet appareil.`,
  'live.from': (nickname: string) => `Depuis «\u00a0${isolate(nickname)}\u00a0»`,

  'live.salon.group.ar': 'Arabe',
  'live.salon.group.fr': 'Français',
  'live.salon.group.en': 'Anglais',
  'live.salon.group.sub': 'Sous-titré',
  'live.salon.group.unsaid': 'Langue non indiquée',
  'live.salon.group.other': 'Autres langues',
  'live.salon.theme.general': 'Généralistes',
  'live.salon.theme.news': 'Infos',
  'live.salon.theme.sport': 'Sport',
  'live.salon.theme.cinema': 'Films et séries',
  'live.salon.theme.kids': 'Enfants',
  'live.salon.theme.documentary': 'Documentaires',
  'live.salon.theme.music': 'Musique',
  'live.salon.theme.religion': 'Religion',
  'live.salon.theme.events': 'Événements',
  'live.salon.theme.other': 'Autres',
  'live.salon.theme.adult': 'Adultes',
  'live.salon.country.ae': 'Émirats arabes unis',
  'live.salon.country.bh': 'Bahreïn',
  'live.salon.country.dz': 'Algérie',
  'live.salon.country.eg': 'Égypte',
  'live.salon.country.iq': 'Irak',
  'live.salon.country.jo': 'Jordanie',
  'live.salon.country.kw': 'Koweït',
  'live.salon.country.lb': 'Liban',
  'live.salon.country.ly': 'Libye',
  'live.salon.country.ma': 'Maroc',
  'live.salon.country.mr': 'Mauritanie',
  'live.salon.country.om': 'Oman',
  'live.salon.country.ps': 'Palestine',
  'live.salon.country.qa': 'Qatar',
  'live.salon.country.sa': 'Arabie saoudite',
  'live.salon.country.sd': 'Soudan',
  'live.salon.country.sy': 'Syrie',
  'live.salon.country.tn': 'Tunisie',
  'live.salon.country.ye': 'Yémen',
  'live.salon.country.gulf': 'Golfe',
  'live.salon.to.provider': 'Catégories du fournisseur',
  'live.salon.to.salon': 'Catégories de Salon',
  'live.salon.way': 'Appuyez sur OK pour les ouvrir',
  'live.salon.hidden': (name: string) =>
    `${isolate(name)} n’est plus dans la liste. Ses chaînes restent dans la recherche et dans les catégories du fournisseur. Réglages → Contenu la fait revenir.`,
  'live.salon.hidden.unsaved': (name: string) =>
    `Cet appareil n’a pas pu enregistrer le choix\u202F: ${isolate(name)} reviendra à la prochaine ouverture de la TV en direct.`,
  'live.salon.read': (read: string, lists: string) => `${read} listes lues sur ${lists}`,
  'live.salon.over': (channels: string) =>
    `${channels} chaînes sont ici. Les autres sont dans les catégories du fournisseur.`,
  'live.salon.count.more': (count: string) => `${count} et plus`,
  'live.salon.names.more': (names: string, n: number) =>
    `${names} ${plural('fr', n, { one: 'et # autre', other: 'et # autres' })}`,
  'live.salon.out': (names: string) => `Sans réponse\u202f: ${names}.`,
  'live.salon.out.large': (names: string) =>
    `Trop volumineuse pour cet appareil, une liste de\u202f: ${names}.`,
  'live.salon.waiting': (names: string) => `Pas encore là en entier\u202f: ${names}.`,

  'live.position': (position: string, total: string) => `${position} sur ${total}`,

  'live.now': 'En ce moment',
  'live.next': 'À suivre',
  'live.span': (from: string, to: string) => `${from}–${to}`,
  'live.left': (time: string) => `Il reste ${time}`,
  'live.ends': (time: string) => `fin à ${time}`,
  'live.ends.at': (time: string) => `fin à ${time}`,
  'live.wall': (channel: string, time: string) => `${channel}, fin à ${time}.`,
  'live.wall.next': (title: string) => `Ensuite, ${title}`,

  'live.favourites': 'Favoris',
  'live.favourite.added': 'Chaîne ajoutée aux favoris',
  'live.favourite.removed': 'Chaîne retirée des favoris',
  'live.favourite.unsaved': 'Impossible d’enregistrer le favori. Réessayez.',
  'live.sheet.add': 'Ajouter aux favoris',
  'live.sheet.remove': 'Retirer des favoris',
  'live.sheet.open': (channel: string) => `Options de ${isolate(channel)}`,
  'live.sheet.tonight': 'Ce soir',
  'live.sheet.today': 'Aujourd’hui',
  'live.sheet.span': (from: string, to: string) => `${from} – ${to}`,

  'live.loading': (name: string) => `Chargement de ${isolate(name)}…`,
  'live.loading.categories': 'Chargement des catégories…',
  'live.slow': 'Le fournisseur met du temps à répondre.',
  'live.cancel': 'Annuler',

  'live.empty': 'Cette catégorie est vide chez le fournisseur.',
  'live.hidden': 'Aucune catégorie n’est affichée ici. Choisissez-les dans Langues des contenus.',
  'live.hidden.action': 'Langues des contenus',

  'live.failed': (name: string) => `Impossible de charger ${isolate(name)}`,
  'live.failed.cancelled': 'Le chargement a été arrêté.',
  'live.retry': 'Réessayer',
} satisfies typeof liveEn;
