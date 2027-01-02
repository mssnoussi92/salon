// The header's words in French (UI-07). Draft wording: someone at home checks the French (05 §10.2).
// The tab band is checked with these labels (05 §7.6). A narrow no-break space (U+202F) before ?
// and : (05 §7.6, French typography).
import type { headerEn } from './messages.en.ts';

export const headerFr = {
  'header.tab.home': 'Accueil',
  'header.tab.live': 'TV en direct',
  'header.tab.movies': 'Films',
  'header.tab.series': 'Séries',
  'header.tab.settings': 'Réglages',
  'header.tab.search': 'Recherche',
  'header.sections': 'Rubriques',

  'header.expiry.last': 'moins d’une minute',
  'header.expired': 'Expiré',

  'header.account': (name: string) => `Compte : ${name}`,
  // The space before the last word doesn't break: where the line has no room, "Tous" stands alone.
  'header.view.all': 'Tous les\u00a0comptes',
  'header.view.showing': (view: string) => `Affichage : ${view}`,
  'header.ends': (whose: string | null, left: string) =>
    `${whose === null ? '' : `« ${whose} » `}se termine dans ${left}`,
  'header.ended': (whose: string | null) => (whose === null ? 'a expiré' : `« ${whose} » a expiré`),
  'header.back': 'Retour',
  'header.more': 'Plus d’options',
  'header.status.active': 'Actif',
  'header.status.expired': 'Expiré',
  'header.status.banned': 'Banni',
  'header.status.disabled': 'Désactivé',
  'header.status.unknown': 'Inconnu',

  'header.soon.home': 'L’accueil arrive bientôt.',
  'header.soon.live': 'La TV en direct arrive bientôt.',
  'header.soon.movies': 'Les films arrivent bientôt.',
  'header.soon.series': 'Les séries arrivent bientôt.',
  'header.soon.settings': 'Les réglages arrivent bientôt.',
  'header.soon.more':
    'Cette partie de Salon est encore en construction. Les autres onglets fonctionnent déjà.',
  'header.soon.action': 'Aller à l’accueil',
} satisfies typeof headerEn;
