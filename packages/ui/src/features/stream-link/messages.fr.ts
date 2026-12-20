// « Copier le lien du flux » en français (US-45a). Draft wording: someone at home checks the French
// (05 §10.2), with a narrow no-break space before a colon (05 §7.6).
import type { streamLinkEn } from './messages.en.ts';

export const streamLinkFr = {
  'link.copy': 'Copier le lien du flux',
  'link.warning.title': 'Ce lien contient le mot de passe du compte',
  'link.warning.sentence':
    'Ne l’ouvrez que dans des apps de confiance. Le lire dans une autre app utilise la connexion de ce compte : arrêtez-le là-bas avant de regarder ici.',
  'link.warning.again': 'Ne plus afficher',
  'link.warning.continue': 'Continuer',
  'link.warning.cancel': 'Annuler',
  'link.title': 'Lien du flux',
  'link.how':
    'Sélectionnez tout, puis appuyez sur Ctrl+C (⌘C sur Mac) pour le copier dans un lecteur comme VLC.',
  'link.selected': 'Sélectionné. Appuyez sur Ctrl+C (⌘C sur Mac) pour le copier.',
  'link.resume': 'Une autre app ne met pas à jour votre point de reprise ici.',
  'link.select': 'Tout sélectionner',
  'link.close': 'Fermer',
  'link.failed': 'Impossible d’obtenir le lien. Réessayez.',
  'link.retry': 'Réessayer',
  'link.app': 'Ouvrir dans une autre app',
  'link.app.opening': 'Ouverture dans une autre app…',
  'link.app.hint': 'Si rien ne s’est ouvert, installez un lecteur vidéo comme VLC, puis réessayez.',
  'link.app.failed': 'Impossible d’ouvrir une autre app. Réessayez.',
} satisfies typeof streamLinkEn;
