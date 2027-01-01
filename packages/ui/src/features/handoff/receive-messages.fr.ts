// Receive from my phone's words in French (US-05a; 05 §4.1, §4.3.1's table, §4.16). Draft wording:
// someone at home checks the French (05 §10.2). A narrow no-break space (U+202F) before "?" and
// ":" and inside the quotes (05 §7.6).
import { plural } from '../../i18n/plural.ts';
import type { receiveEn } from './receive-messages.en.ts';

export const receiveFr = {
  'handoff.receive.open': 'Recevoir depuis mon téléphone',

  'handoff.receive.title': 'Recevoir des comptes depuis votre téléphone',
  'handoff.receive.back': 'Retour',
  'handoff.receive.scan': 'Sur votre téléphone, scannez, ou tapez ce code dans Salon',
  'handoff.receive.enter':
    'Sur votre téléphone, ouvrez Salon, puis Comptes → Envoyer vers la TV, et tapez ce code',
  'handoff.receive.qr': 'Code QR : ouvre Salon sur votre téléphone, le code déjà rempli',
  'handoff.receive.left': (minutes: number) => `encore ${String(minutes)} min`,
  'handoff.receive.left.seconds': (seconds: number) => `encore ${String(seconds)} s`,
  'handoff.receive.waiting': 'On attend votre téléphone',
  'handoff.receive.type': 'Saisir les informations à la place',
  'handoff.receive.type.tv': 'Saisir à la télécommande',
  'handoff.receive.opening': 'Demande d’un code…',
  'handoff.receive.expired': 'Ce code a expiré',
  'handoff.receive.expired.sentence': 'Les codes sont valables 10 minutes.',
  'handoff.receive.newcode': 'Obtenir un nouveau code',
  'handoff.receive.unavailable': 'L’assistant du serveur de la maison ne répond pas.',
  'handoff.receive.unavailable.sentence': 'Vous pouvez toujours saisir les informations.',
  'handoff.receive.retry': 'Réessayer',
  'handoff.receive.unreadable': 'Salon n’a pas pu lire l’envoi de votre téléphone.',
  'handoff.receive.unreadable.sentence': import.meta.env.SALON_ANDROID
    ? 'Fermez Salon et rouvrez-le sur les deux appareils, puis réessayez.'
    : 'Rechargez Salon sur les deux appareils, puis réessayez.',

  'handoff.receive.received': (n: number) =>
    plural('fr', n, { one: '# compte reçu', other: '# comptes reçus' }),
  'handoff.receive.choose.one': 'Le garder sur cette TV ?',
  'handoff.receive.choose.many': 'Choisissez ceux à garder sur cette TV.',
  'handoff.receive.itself.one': 'Cette TV le garde dès qu’il est vérifié.',
  'handoff.receive.itself.many': 'Cette TV les garde dès qu’ils sont vérifiés.',
  'handoff.receive.itself.kept': (n: number, names: string) =>
    `${plural('fr', n, { one: '# compte gardé sur cette TV', other: '# comptes gardés sur cette TV' })} : ${names}. Pour en retirer un : Réglages → Comptes.`,
  'handoff.receive.itself.others': (names: string, n: number) =>
    `${names} et ${plural('fr', n, { one: '# autre', other: '# autres' })}`,
  'handoff.receive.list': 'Comptes reçus',
  'handoff.receive.all': 'Tous',
  'handoff.receive.result.checking': 'Vérification…',
  'handoff.receive.result.active': 'Actif',
  'handoff.receive.result.expired': 'Expiré',
  'handoff.receive.result.disabled': 'Désactivé',
  'handoff.receive.result.refused': 'Accès refusé',
  'handoff.receive.result.notxtream': 'Pas un serveur Xtream',
  'handoff.receive.result.noanswer': 'Pas de réponse',
  'handoff.receive.new': 'Nouveau',
  'handoff.receive.updates': 'Déjà sur cette TV : ses identifiants seront mis à jour',
  'handoff.receive.stays': 'Celui de cette TV reste tel quel.',
  'handoff.receive.cannot.expired': 'Impossible à garder : ce compte a expiré',
  'handoff.receive.cannot.disabled': 'Impossible à garder : le fournisseur l’a désactivé',
  'handoff.receive.cannot.refused':
    'Impossible à garder : le fournisseur a refusé ces identifiants',
  'handoff.receive.cannot.notxtream':
    'Impossible à garder : cette adresse ne répond pas comme un serveur Xtream',
  'handoff.receive.anyway': 'Cochez-le pour le garder quand même',
  'handoff.receive.kept': 'Enregistré sur cette TV',
  'handoff.receive.notsaved': (why: string) => `Non enregistré : ${why}`,
  'handoff.receive.offer': (name: string, why: string) =>
    `Remplacer « ${name} » (${why}) par ce compte`,
  'handoff.receive.offer.expired': 'expiré',
  'handoff.receive.offer.disabled': 'désactivé',
  'handoff.receive.offer.refused': 'accès refusé',
  'handoff.receive.offer.expiring': (left: string) => `expire dans ${left}`,
  'handoff.receive.keep': (n: number) =>
    plural('fr', n, { one: 'Garder # compte', other: 'Garder # comptes' }),
  'handoff.receive.keep.checking': (answered: number, total: number) =>
    `Vérification… ${String(answered)} sur ${String(total)}`,
  'handoff.receive.keep.none': 'Garder les comptes',
  'handoff.receive.keep.none.reason': 'Cochez au moins un compte.',
  'handoff.receive.checkagain': 'Vérifier de nouveau',
  'handoff.receive.toast.saved': (n: number) =>
    plural('fr', n, { one: '# compte enregistré.', other: '# comptes enregistrés.' }),
  'handoff.receive.toast.updated': (n: number) =>
    plural('fr', n, { one: '# compte mis à jour.', other: '# comptes mis à jour.' }),
  'handoff.receive.toast.both': (saved: number, updated: number) =>
    `${plural('fr', saved, { one: '# compte enregistré', other: '# comptes enregistrés' })}, ${plural('fr', updated, { one: '# mis à jour.', other: '# mis à jour.' })}`,
  'handoff.receive.ok': 'OK',
  'handoff.receive.leave.title': 'Quitter sans les garder ?',
  'handoff.receive.leave.sentence': 'Les comptes reçus ne seront pas enregistrés sur cette TV.',
  'handoff.receive.leave.stay': 'Continuer à choisir',
  'handoff.receive.leave.go': 'Quitter',
} satisfies typeof receiveEn;
