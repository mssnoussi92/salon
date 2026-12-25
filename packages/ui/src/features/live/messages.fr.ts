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

  'live.position': (position: string, total: string) => `${position} sur ${total}`,

  'live.now': 'En ce moment',
  'live.next': 'À suivre',
  'live.span': (from: string, to: string) => `${from}–${to}`,
  'live.left': (time: string) => `Il reste ${time}`,
  'live.watch': 'Appuyez sur OK pour regarder',
  'live.ends': (time: string) => `fin à ${time}`,
  'live.ends.at': (time: string) => `fin à ${time}`,
  'live.wall': (channel: string, time: string) => `${channel}, fin à ${time}.`,
  'live.wall.next': (title: string) => `Ensuite, ${title}`,

  'live.favourites': 'Favoris',
  'live.favourite.in': 'Dans les favoris',
  'live.favourite.ok.add': 'Appuyez sur OK pour l’ajouter aux favoris',
  'live.favourite.ok.remove': 'Appuyez sur OK pour la retirer des favoris',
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
