// The player's words in French (US-42). Draft wording: someone at home checks the French (05
// §10.2).
import { isolate } from '../../i18n/bidi.ts';
import type { playerEn } from './messages.en.ts';

export const playerFr = {
  'player.starting': 'Démarrage…',
  'player.reconnecting': (attempt: string, of: string) => `Reconnexion… (${attempt} sur ${of})`,
  'player.busy.retry': 'Ce compte est peut-être utilisé sur un autre appareil. Nouvel essai…',
  'player.sound.tv': 'Appuyez sur OK pour activer le son',
  'player.sound.desktop': 'Appuyez sur Entrée ou cliquez pour activer le son',
  'player.sound.touch': 'Touchez l’écran pour activer le son',
  'player.live': 'En direct',

  'player.close': 'Fermer le lecteur',
  'player.play': 'Lecture',
  'player.pause': 'Pause',
  'player.back10': 'Reculer de 10 secondes',
  'player.forward10': 'Avancer de 10 secondes',
  'player.gesture.forward': (seconds: string) => `+${seconds}\u00a0s`,
  'player.gesture.back': (seconds: string) => `\u2212${seconds}\u00a0s`,
  'player.fullscreen': 'Plein écran',
  'player.fullscreen.exit': 'Quitter le plein écran',
  'player.more': 'Plus d’actions',
  'player.channel.up': 'Chaîne suivante',
  'player.channel.down': 'Chaîne précédente',
  'player.channel.last': 'Dernière chaîne',
  'player.channel.last.to': (name: string) => `Dernière chaîne : ${isolate(name)}`,
  'player.guide.open': 'Liste des chaînes',
  'player.guide.close': 'Fermer la liste des chaînes',
  'player.guide.channels': 'Chaînes',
  'player.guide.categories.show': 'Afficher les catégories',
  'player.guide.categories': 'Catégories',
  'player.guide.choose': 'Choisissez une catégorie pour voir ses chaînes.',
  'player.guide.key.ok': 'OK',
  'player.guide.key.back': 'Retour',
  'player.guide.hint.browse': 'parcourir',
  'player.guide.hint.switch': 'changer',
  'player.guide.hint.categories': 'catégories',
  'player.guide.hint.favourite': 'favori',
  'player.guide.hint.close': 'fermer',
  'player.guide.hint.open': 'ouvrir',
  'player.guide.hint.channels': 'chaînes',
  'player.banner.hint.zap': 'changer de chaîne',
  'player.banner.hint.list': 'liste des chaînes',
  'player.banner.hint.last': 'dernière chaîne',
  'player.picture.show': 'Afficher les commandes',
  'player.picture.hide': 'Masquer les commandes',
  'player.picture.sound': 'Activer le son',

  'player.seek': 'Position',
  'player.seek.value': (position: string, duration: string) => `${position} sur ${duration}`,

  'player.stopped': 'Lecture arrêtée',
  'player.stopped.sentence':
    'Rien n’est en lecture. Le flux a été libéré pour les autres appareils.',
  'player.again': 'Relancer',
  'player.next': 'Épisode suivant',
  'player.next.title': (code: string, title: string) =>
    title === '' ? `Suivant : ${code}` : `Suivant : ${code} · ${isolate(title)}`,
  'player.ended.sentence':
    'Cet épisode est terminé. Le flux a été libéré pour les autres appareils.',
  'player.ended.film': 'Ce film est terminé',
  'player.ended.episode': 'Cet épisode est terminé',
  'player.ended.released': 'Le flux a été libéré pour les autres appareils.',
  'player.back': 'Retour',
  'player.still.title': 'Vous regardez toujours ?',
  'player.still.sentence': (seconds: string) =>
    `La lecture s’arrête dans ${seconds} s pour libérer le compte pour les autres appareils.`,
  'player.still.continue': 'Continuer',
  'player.still.stop': 'Arrêter',
} satisfies typeof playerEn;
