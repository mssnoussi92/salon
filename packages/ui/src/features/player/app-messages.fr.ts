// The player's words that only the Android app says, in French (AND-05b; 05 §4.18). Draft wording: someone at
// home checks the French (05 §10.2).
import type { playerAppEn } from './app-messages.en.ts';

export const playerAppFr = {
  'player.sound.lost.film': 'Pas de son : cet appareil ne peut pas lire celui de ce film.',
  'player.sound.lost.episode': 'Pas de son : cet appareil ne peut pas lire celui de cet épisode.',
  'player.sound.lost.live': 'Pas de son : cet appareil ne peut pas lire celui de cette chaîne.',
} satisfies typeof playerAppEn;
