// The error words in French (US-51a; 05 §4.14.2). Draft wording: someone at home checks the
// French (05 §10.2). A narrow no-break space (U+202F) before ? ! : ; (05 §7.6).
import { plain, type WordsFacts } from './facts.ts';
import type { errorsEn } from './messages.en.ts';

const device = (f: WordsFacts): string => (f.tv ? 'ce téléviseur' : 'cet appareil');

export const errorsFr = {
  'errors.login.refused': plain('Connexion refusée'),
  'errors.login.refused.sentence': plain(
    'Le fournisseur a refusé cet identifiant ou ce mot de passe.',
  ),
  'errors.account.expired': plain('Compte expiré'),
  'errors.account.expired.sentence': (f: WordsFacts): string =>
    f.expired === undefined
      ? 'Le fournisseur indique que ce compte a expiré.'
      : `Ce compte a expiré le ${f.expired}.`,
  'errors.account.disabled': plain('Compte désactivé'),
  'errors.account.disabled.sentence': plain('Le fournisseur a désactivé ce compte.'),
  'errors.account.busy': plain('Compte déjà utilisé'),
  'errors.account.busy.sentence': (f: WordsFacts): string =>
    'Votre fournisseur n’accepte pas d’autre écran sur ce compte pour l’instant.' +
    (f.streams === undefined
      ? ''
      : ` Le compte annonce ${String(f.streams)} ${f.streams === 1 ? 'écran' : 'écrans'} à la fois.`) +
    ' Arrêtez la lecture sur un autre appareil, puis réessayez.',
  'errors.provider.unreachable': plain('Impossible de joindre le fournisseur'),
  'errors.provider.unreachable.sentence': (f: WordsFacts): string =>
    f.place === 'area'
      ? 'Le fournisseur n’a pas répondu à temps.'
      : 'Vérifiez la connexion Internet de cet appareil, ou réessayez dans quelques minutes.',
  'errors.provider.down': plain('Le fournisseur rencontre un problème'),
  'errors.provider.down.sentence': (f: WordsFacts): string =>
    f.status === undefined
      ? 'Son serveur a répondu par une erreur. Le problème ne vient pas de cet appareil.'
      : `Son serveur a répondu par une erreur (${f.status}). Le problème ne vient pas de cet appareil.`,
  'errors.device.offline': plain('Cet appareil est hors ligne'),
  'errors.device.offline.sentence': (f: WordsFacts): string =>
    f.place === 'check'
      ? 'Reconnectez cet appareil à Internet, puis réessayez.'
      : 'Reconnectez cet appareil à Internet. Vous pouvez encore parcourir ce qui est déjà chargé.',
  'errors.not.xtream': plain('Cette adresse ne semble pas correcte'),
  'errors.not.xtream.sentence': plain(
    'Elle ne répond pas comme un serveur Xtream. Vérifiez l’adresse\u202F: elle ressemble en général à http://provider.example:8080.',
  ),
  'errors.format.unsupported': plain('Impossible de lire ce format ici'),
  'errors.format.unsupported.sentence': (f: WordsFacts): string =>
    f.format === undefined
      ? `${f.tv ? 'Ce téléviseur' : 'Cet appareil'} ne peut pas lire cette vidéo dans Salon.`
      : `Cette vidéo est au format ${f.format}, que ${device(f)} ne sait pas lire.`,
  'errors.no.picture': plain('Du son, mais pas d’image'),
  'errors.no.picture.sentence': (f: WordsFacts): string =>
    `${f.tv ? 'Ce téléviseur' : 'Cet appareil'} lit le son de cette vidéo, mais ne peut pas en afficher l’image dans Salon.`,
  'errors.title.removed': (f: WordsFacts): string =>
    f.live ? 'Cette chaîne n’est plus disponible' : 'Ce titre n’est plus disponible',
  'errors.title.removed.sentence': (f: WordsFacts): string =>
    f.live ? 'Le fournisseur l’a retirée.' : 'Le fournisseur l’a retiré.',
  'errors.stream.failed': plain('Cette vidéo ne démarre pas'),
  'errors.stream.failed.sentence': plain(
    'Le flux n’a pas démarré. Il est peut-être en panne chez le fournisseur.',
  ),
  'errors.stream.stopped': plain('Cette vidéo s’est arrêtée'),
  'errors.stream.stopped.sentence': plain(
    'La connexion au fournisseur a été perdue. Nous avons essayé 3 fois. Réessayez pour reprendre là où vous en étiez.',
  ),
  'errors.channel.failed': plain('Cette chaîne ne passe pas'),
  'errors.channel.failed.sentence': plain(
    'Elle n’a pas démarré. La chaîne est peut-être en panne chez le fournisseur.',
  ),
  'errors.channel.stopped': plain('Cette chaîne ne passe pas'),
  'errors.channel.stopped.sentence': plain(
    'Nous avons essayé 3 fois. La chaîne est peut-être en panne chez le fournisseur.',
  ),
  'errors.category.toolarge': (f: WordsFacts): string =>
    `Cette catégorie est trop volumineuse pour ${device(f)}`,
  'errors.category.toolarge.sentence': (f: WordsFacts): string => {
    const what = f.live ? 'chaînes' : 'titres';
    return f.tv
      ? `Elle contient plus de ${what} que ce téléviseur ne peut en charger sans risque. Elle s’ouvre sur le téléphone et sur l’ordinateur.`
      : `Elle contient plus de ${what} que cet appareil ne peut en charger sans risque.`;
  },
  'errors.companion.unavailable': plain('La recherche est limitée pour le moment'),
  'errors.companion.unavailable.sentence': plain(
    'Seules les catégories que vous avez ouvertes sont parcourues.',
  ),
  'errors.code.expired': plain('Ce code a expiré'),
  'errors.code.expired.sentence': plain('Les codes sont valables 10 minutes.'),
  'errors.code.limited': plain('Trop de codes erronés'),
  'errors.code.limited.sentence': plain('Attendez une minute, puis demandez un nouveau code.'),
  'errors.storage.full': plain('Cet appareil manque de place'),
  'errors.storage.full.sentence': (f: WordsFacts): string =>
    f.place === 'check'
      ? import.meta.env.SALON_ANDROID
        ? 'Salon n’a pas pu enregistrer votre compte. Libérez de la place sur cet appareil, puis réessayez.'
        : 'Salon n’a pas pu enregistrer votre compte. Libérez de la place dans ce navigateur, puis réessayez.'
      : import.meta.env.SALON_ANDROID
        ? 'Salon n’a pas pu l’enregistrer. Libérez de la place sur cet appareil, puis réessayez.'
        : 'Salon n’a pas pu l’enregistrer. Libérez de la place dans ce navigateur, puis réessayez.',
  'errors.storage.lost': plain('Les données de Salon ont disparu'),
  'errors.storage.lost.sentence': plain(
    import.meta.env.SALON_ANDROID
      ? 'Cet appareil a effacé ce que Salon avait enregistré. Vérifiez de nouveau votre compte pour le rajouter.'
      : 'Ce navigateur a effacé ce que Salon avait enregistré. Vérifiez de nouveau votre compte pour le rajouter.',
  ),
  'errors.data.partial': plain('Une partie n’a pas pu être chargée'),
  'errors.data.partial.sentence': plain(
    'Le fournisseur a envoyé des éléments que Salon n’a pas pu lire.',
  ),
  'errors.unknown.sentence': (f: WordsFacts): string =>
    f.place === 'play'
      ? 'Réessayez. Si cela se reproduit, revenez en arrière et relancez la lecture.'
      : import.meta.env.SALON_ANDROID
        ? 'Réessayez. Si cela se reproduit, fermez Salon et rouvrez-le.'
        : 'Réessayez. Si cela se reproduit, rechargez la page.',

  'errors.action.retry': 'Réessayer',
  'errors.action.try.here': 'Essayer ici quand même',
  'errors.action.back': 'Retour',
  'errors.action.replace': 'Remplacer les identifiants',
  'errors.action.switch': 'Changer de compte',
  'errors.action.check': 'Vérifier le compte',
  'errors.action.edit.address': 'Modifier l’adresse',
  'errors.action.edit.details': 'Modifier les informations',
  'errors.action.save.anyway': 'Enregistrer quand même',
  'errors.action.next.channel': 'Chaîne suivante',
  'errors.action.open.external': 'Ouvrir dans une autre application',
  'errors.action.clear.cache': 'Vider le cache',
  'errors.action.reload': import.meta.env.SALON_ANDROID ? 'Redémarrer Salon' : 'Recharger',
  'errors.action.new.code': 'Obtenir un nouveau code',
  'errors.action.receive': 'Recevoir depuis le téléphone',

  'errors.op.start': 'Salon n’a pas pu démarrer',
  'errors.op.check.account': 'Impossible de vérifier le compte',
  'errors.op.save.account': 'Impossible d’enregistrer le compte',
  'errors.op.replace.account': 'Impossible de remplacer les identifiants du compte',
  'errors.op.switch.account': 'Impossible de changer de compte',
  'errors.op.rename.account': 'Impossible de renommer le compte',
  'errors.op.remove.account': 'Impossible de supprimer le compte',
  'errors.op.remove.all.accounts': 'Impossible de supprimer les comptes',
  'errors.op.load.categories': 'Impossible de charger les catégories',
  'errors.op.load.category': 'Impossible d’ouvrir cette catégorie',
  'errors.op.load.detail': 'Impossible de charger les détails',
  'errors.op.load.epg': 'Impossible de charger le guide des programmes',
  'errors.op.play': 'Lecture impossible',
  'errors.op.open.external': 'Impossible de l’ouvrir dans une autre application',
  'errors.op.load.library': 'Impossible de charger vos favoris et votre progression',
  'errors.op.save.library': 'Impossible d’enregistrer votre modification',
  'errors.op.clear.progress': 'Impossible d’effacer la progression',
  'errors.op.save.settings': 'Impossible d’enregistrer le réglage',
  'errors.op.clear.cache': 'Impossible de vider le cache',
  'errors.op.reset.app': 'Impossible de réinitialiser l’application',
  'errors.op.probe.companion': 'Impossible de joindre l’assistant du serveur de la maison',
  'errors.op.search': 'Recherche impossible',
  'errors.op.send.handoff': 'Impossible d’envoyer le compte',
  'errors.op.receive.handoff': 'Impossible de recevoir le compte',
  'errors.op.export': 'Exportation impossible',
  'errors.op.import': 'Importation impossible',
} satisfies typeof errorsEn;
