// The shell's words in French (UI-03). Draft wording: someone at home checks the French (05 §10.2).
import type { shellEn } from './messages.en.ts';

export const shellFr = {
  'shell.app.name': 'Salon',
  'shell.staging': 'Préproduction',
  'shell.screen.failed': 'Cet écran ne s’est pas chargé',
  'shell.screen.failed.sentence':
    'Vérifiez la connexion de cet appareil au serveur de la maison, puis réessayez.',
  'shell.screen.retry': 'Réessayer',
  'shell.update.line': 'Mise à jour disponible',
  'shell.update.text': 'Une nouvelle version de Salon est prête.',
  'shell.update.reload': 'Recharger maintenant',
  'shell.update.later': 'Pas maintenant',
  'shell.update.title': 'Salon a été mis à jour',
  'shell.update.sentence':
    'Une nouvelle version de Salon est prête. Rechargez pour ouvrir cet écran.',
  'shell.start.failed': 'Salon ne peut pas démarrer',
  'shell.start.failed.sentence': import.meta.env.SALON_ANDROID
    ? 'Une partie de Salon n’a pas démarré sur cet appareil. Redémarrez Salon\u202f; si cela se reproduit, redémarrez l’appareil.'
    : 'Une partie de l’application n’a pas démarré sur cet appareil. Rechargez la page ; si cela se reproduit, redémarrez le navigateur.',
  'shell.start.reload': import.meta.env.SALON_ANDROID ? 'Redémarrer Salon' : 'Recharger',
  // A narrow no-break space (U+202F) before the question mark (05 §7.6, French typography).
  'shell.leave.title': 'Quitter Salon\u202F?',
  'shell.leave.stay': 'Rester',
  'shell.leave.go': 'Quitter',
  'shell.leave.again': 'Appuyez de nouveau sur Retour pour quitter Salon.',
} satisfies typeof shellEn;
