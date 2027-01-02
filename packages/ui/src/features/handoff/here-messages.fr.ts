// Receive's words in French where the one that receives is a phone or a tablet (AND-03e; 05 §4.1, §4.3.1,
// §7.6). In the Android app's catalogue alone.
import { plural } from '../../i18n/plural.ts';
import type { hereEn } from './here-messages.en.ts';

export const hereFr = {
  'handoff.here.open': 'Recevoir depuis un autre appareil',
  'handoff.here.welcome': (phone: boolean) =>
    `Salon n’a encore aucun compte. Un autre appareil, ou le navigateur de ${phone ? 'ce téléphone' : 'cet appareil'}, peut lui envoyer les vôtres.`,

  'handoff.here.title': 'Recevoir des comptes',
  'handoff.here.enter': (phone: boolean) =>
    `Ouvrez Salon dans le navigateur de ${phone ? 'ce téléphone' : 'cet appareil'} ou sur un autre appareil, allez dans Comptes → Envoyer vers la TV, et tapez ce code`,
  'handoff.here.scan': 'Un autre téléphone peut aussi le scanner.',
  'handoff.here.qr': 'Code QR\u202f: ouvre Salon sur un autre téléphone, le code déjà rempli',
  'handoff.here.waiting': 'On attend vos comptes',
  'handoff.here.renewed': 'Voici un nouveau code\u202f: rien n’est arrivé avec le précédent.',
  'handoff.here.unreadable': 'Salon n’a pas pu lire ce qui a été envoyé.',

  'handoff.here.choose.one': 'Le garder sur cet appareil\u202f?',
  'handoff.here.choose.many': 'Choisissez ceux à garder sur cet appareil.',
  'handoff.here.updates': 'Déjà sur cet appareil\u202f: ses identifiants seront mis à jour',
  'handoff.here.stays': 'Celui de cet appareil reste tel quel.',
  'handoff.here.kept': 'Enregistré sur cet appareil',
  'handoff.here.unanswered': (n: number) =>
    plural('fr', n, {
      one: 'Pas de réponse pour # compte',
      other: 'Pas de réponse pour # comptes',
    }),
  'handoff.here.leave.sentence': 'Les comptes reçus ne seront pas enregistrés sur cet appareil.',
} satisfies typeof hereEn;
