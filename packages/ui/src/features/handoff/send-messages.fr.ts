// Send to TV's words in French (US-05b; 05 §4.3.2, the table under its rules). Draft wording:
// someone at home checks the French (05 §10.2). A narrow no-break space (U+202F) before "?" and ":"
// (05 §7.6).
import type { OutReason } from '@salon/core/app';
import { plural } from '../../i18n/plural.ts';
import type { handoffSendEn } from './send-messages.en.ts';

const OUT: Readonly<Record<OutReason, string>> = {
  expired: 'Expiré : impossible de l’envoyer',
  disabled: 'Désactivé : impossible de l’envoyer',
  refused: 'Accès refusé : impossible de l’envoyer',
};

export const handoffSendFr = {
  'handoff.send.title': 'Envoyer vers la TV',
  'handoff.send.back': 'Retour',
  'handoff.send.code': 'Code affiché sur la TV',
  'handoff.send.code.hint': 'Six chiffres',
  'handoff.send.list': 'Comptes à envoyer',
  'handoff.send.all': 'Tous',
  'handoff.send.out': (why: OutReason) => OUT[why],
  'handoff.send.other.new': 'Envoyer plutôt un nouveau compte',
  'handoff.send.other.saved': 'Envoyer plutôt des comptes enregistrés',
  'handoff.send.new': 'Compte à envoyer',
  'handoff.send.save.phone': 'L’enregistrer aussi sur ce téléphone',
  'handoff.send.save.device': 'L’enregistrer aussi sur cet appareil',
  'handoff.send.qr':
    'Vos comptes enregistrés sont dans Salon, sur votre écran d’accueil : Comptes → Envoyer vers la TV.',
  'handoff.send.submit': (n: number) =>
    plural('fr', n, { one: 'Envoyer 1 compte', other: 'Envoyer # comptes' }),
  'handoff.send.submit.none': 'Envoyer les comptes',
  'handoff.send.submit.new': 'Vérifier et envoyer',
  'handoff.send.sending': 'Envoi…',
  'handoff.send.block.code': 'Saisissez les 6 chiffres affichés sur la TV.',
  'handoff.send.block.tick': 'Cochez au moins un compte.',
  'handoff.send.block.many':
    'Cochez 40 comptes au plus : c’est le maximum qu’un code peut transmettre.',
  'handoff.send.block.wait': 'Trop de codes erronés. Attendez une minute, puis réessayez.',
  'handoff.send.sent': 'Envoyé. Regardez la TV.',
  'handoff.send.sent.count': (n: number) =>
    plural('fr', n, {
      one: '1 compte envoyé. Choisissez sur la TV si vous le gardez.',
      other: '# comptes envoyés. Choisissez sur la TV ceux à garder.',
    }),
  'handoff.send.sent.unsaved':
    'Il n’a pas pu être enregistré aussi sur cet appareil. Vous pouvez l’ajouter dans Comptes.',
  'handoff.send.done': 'Terminé',
  'handoff.send.code.wrong':
    'Ce code ne fonctionne pas. Vérifiez les 6 chiffres sur la TV : un code est valable 10 minutes et ne sert qu’une fois.',
  'handoff.send.refused': 'L’assistant du serveur de la maison ne répond pas. Rien n’a été envoyé.',
  'handoff.send.retry': 'Réessayer',
  'handoff.send.unsure':
    'Le serveur de la maison n’a pas répondu, mais la TV a peut-être reçu votre envoi. Regardez d’abord la TV. S’il n’y a rien, revenez en arrière sur la TV, choisissez de nouveau Recevoir depuis mon téléphone, puis saisissez ici le nouveau code.',
  'handoff.send.unreadable': (n: number) =>
    plural('fr', n, {
      one: 'Les identifiants enregistrés d’un compte coché ne peuvent plus être lus sur cet appareil, donc rien n’a été envoyé. Il est maintenant décoché : remplacez ses identifiants dans Comptes pour l’envoyer.',
      other:
        'Les identifiants enregistrés de # comptes cochés ne peuvent plus être lus sur cet appareil, donc rien n’a été envoyé. Ils sont maintenant décochés : remplacez leurs identifiants dans Comptes pour les envoyer.',
    }),
  'handoff.send.many':
    'Un code transmet 40 comptes au plus, donc rien n’a été envoyé. Décochez-en quelques-uns.',
  'handoff.send.foot':
    'Ils passent par le serveur de la maison, qui les supprime dès que la TV les a reçus.',
  'handoff.send.asking': 'Connexion au serveur de la maison…',
  'handoff.send.none': 'L’envoi vers une TV passe par le serveur de la maison',
  'handoff.send.none.secondary':
    'L’assistant de Salon sur le serveur de la maison ne répond pas, donc cet appareil ne peut pas envoyer de comptes vers une TV. Sur la TV, vous pouvez toujours saisir les informations.',
  'handoff.send.none.ok': 'OK',
} satisfies typeof handoffSendEn;
