// The Accounts manager's words in French (US-06). Draft wording: someone at home checks the French
// (05 §10.2). A narrow no-break space (U+202F) before "?" and ":" and inside the quotes (05 §7.6).
import type { accountsEn } from './messages.en.ts';

export const accountsFr = {
  'accounts.title': 'Comptes',
  'accounts.back': 'Retour',
  'accounts.add': 'Ajouter un compte',
  'accounts.send': 'Envoyer vers la TV',
  'accounts.intro':
    'Choisissez un compte pour l’utiliser, remplacer ses identifiants, voir son état, le renommer ou le supprimer.',
  'accounts.intro.tv':
    'Appuyez sur OK sur un compte pour l’utiliser, remplacer ses identifiants, voir son état, le renommer ou le supprimer.',
  'accounts.list': 'Comptes enregistrés',
  'accounts.page': import.meta.env.SALON_ANDROID
    ? 'Cet appareil ne laisse pas Salon enregistrer de données\u202f: ce compte ne reste que jusqu’à la fermeture de Salon.'
    : 'Ce navigateur ne laisse pas Salon enregistrer de données : ce compte ne reste que jusqu’au rechargement de la page.',
  'accounts.empty': 'Aucun compte n’est enregistré sur cet appareil.',
  'accounts.empty.secondary': 'Ajoutez-en un pour commencer à regarder.',

  'accounts.status.refused': 'Accès refusé',
  'accounts.status.lost': 'Identifiants perdus',
  'accounts.lost.todo': 'Remplacez ses identifiants pour l’utiliser à nouveau',
  'accounts.wall.never': (state: string) => `${state}, sans expiration`,
  'accounts.wall.at': (state: string, date: string, time: string) =>
    `${state}, expire le ${date} à ${time}`,
  'accounts.wall.in': (state: string, left: string) => `${state}, expire dans ${left}`,
  'accounts.wall.ended': (state: string, date: string, time: string) =>
    `${state}, terminé le ${date} à ${time}`,
  'accounts.expiry.never': 'Sans expiration',
  'accounts.expiry.on': (date: string, time: string) => `Expire le ${date} à ${time}`,
  'accounts.expiry.ended': (date: string, time: string) => `le ${date} à ${time}`,
  'accounts.check.failed': 'Vérification impossible pour l’instant',
  'accounts.switching': 'Changement…',
  'accounts.deleting': 'Suppression…',

  'accounts.menu.use': 'Utiliser ce compte',
  'accounts.menu.replace': 'Remplacer les identifiants…',
  'accounts.menu.status': 'État',
  'accounts.menu.send': 'Envoyer vers la TV',
  'accounts.menu.rename': 'Renommer',
  'accounts.menu.delete': 'Supprimer',

  'accounts.status.title': (name: string) => `${name} · État`,
  'accounts.status.title.plain': 'État du compte',
  'accounts.status.facts': 'Ce que le fournisseur indique pour ce compte',
  'accounts.status.status': 'État',
  'accounts.status.trial': 'Essai',
  'accounts.status.expires': 'Expiration',
  'accounts.status.at': (date: string, time: string) => `${date} à ${time}`,
  'accounts.status.expires.in': (left: string) => `dans ${left}`,
  'accounts.status.screens': 'Écrans',
  'accounts.status.screens.value': (count: string) => `${count} à la fois, selon le compte`,
  'accounts.status.screens.active': (count: string) =>
    `Le fournisseur indique ${count} en cours d’utilisation`,
  'accounts.status.formats': 'Formats',
  'accounts.status.created': 'Création',
  'accounts.status.time': 'Heure du serveur',
  'accounts.status.time.value': (zone: string, time: string) => `${zone} · ${time}`,
  'accounts.status.server': 'Serveur',
  'accounts.status.user': 'Identifiant',
  'accounts.status.checked': 'Dernière vérification',
  'accounts.status.checked.now': 'À l’instant',
  'accounts.status.checked.never': 'Pas encore vérifié',
  'accounts.status.check.intro':
    'Redemandez au fournisseur ce qu’il indique pour ce compte. Salon le lui demande au plus une fois toutes les 30 secondes.',
  'accounts.status.check': 'Vérifier maintenant',
  'accounts.status.checking': 'Vérification du compte…',
  'accounts.status.wait': (left: string) => `De nouveau possible dans ${left}`,
  'accounts.status.done': (time: string) => `Vérifié à ${time}.`,
  'accounts.status.missing': 'Ce compte n’est plus enregistré sur cet appareil.',
  'accounts.status.back': 'Retour',

  'accounts.rename.title': 'Renommer le compte',
  'accounts.rename.field': 'Nom du compte',
  'accounts.rename.hint': 'Le nom que Salon affiche pour ce compte.',
  'accounts.rename.missing': 'Donnez un nom au compte.',
  'accounts.rename.cancel': 'Annuler',
  'accounts.rename.save': 'Enregistrer',

  'accounts.delete.title': (name: string) => `Supprimer « ${name} » de cet appareil ?`,
  'accounts.delete.sentence': 'Les favoris et la progression de son serveur sont conservés.',
  'accounts.delete.active': (next: string) =>
    `Vous l’utilisez en ce moment : Salon passe à « ${next} ».`,
  'accounts.delete.last':
    'C’est le dernier compte de cet appareil : Salon revient à l’écran de bienvenue.',
  'accounts.delete.cancel': 'Annuler',
  'accounts.delete.confirm': 'Supprimer',

  'accounts.clear': 'Supprimer tous les comptes de cet appareil',
  'accounts.clear.title': 'Supprimer tous les comptes de cet appareil ?',
  'accounts.clear.lost':
    'Tous les identifiants enregistrés sont supprimés, avec les listes que Salon gardait pour chaque compte. Salon revient ensuite à l’écran de bienvenue.',
  'accounts.clear.kept':
    'Les favoris et la progression restent liés à leur serveur : ils reviennent si vous ajoutez un compte sur le même serveur.',
  'accounts.clear.cancel': 'Annuler',
  'accounts.clear.confirm': 'Tout supprimer',

  'accounts.switcher.manage': 'Gérer les comptes…',

  'accounts.chooser.all': 'Tous les comptes',
  'accounts.chooser.show': 'Afficher',
  'accounts.chooser.all.line': 'Tous les comptes enregistrés ensemble',
  'accounts.chooser.shown': 'affiché',
  'accounts.chooser.out': 'Exclu de Tous les comptes',

  'accounts.line.ends': (left: string) => `Ce compte se termine dans ${left}`,
  'accounts.line.ends.named': (name: string, left: string) => `« ${name} » se termine dans ${left}`,
  'accounts.line.ended': 'Ce compte a expiré',
  'accounts.line.ended.named': (name: string) => `« ${name} » a expiré`,

  'accounts.banner.expiring': (left: string) => `Ce compte expire dans ${left}.`,
  'accounts.banner.expired': (when: string) => `Ce compte a expiré le ${when}.`,
  'accounts.banner.expired.unknown': 'Le fournisseur indique que ce compte a expiré.',
  'accounts.banner.expiring.named': (name: string, left: string) =>
    `« ${name} » expire dans ${left}.`,
  'accounts.banner.expired.named': (name: string) =>
    `« ${name} » a expiré. Ses chaînes et ses films sont exclus jusqu’à ce que vous remplaciez ses identifiants.`,
  'accounts.banner.replace': 'Remplacer',
  'accounts.banner.switch': 'Changer de compte',
  'accounts.banner.later': 'Pas maintenant',

  'accounts.error.ok': 'OK',

  'accounts.toast.using': (name: string) => `Compte utilisé : « ${name} ».`,
  'accounts.toast.all': 'Affichage de tous les comptes.',
  'accounts.toast.renamed': 'Compte renommé.',
  'accounts.toast.deleted': (name: string) => `« ${name} » supprimé.`,
  'accounts.toast.deleted.using': (name: string, next: string) =>
    `« ${name} » supprimé. Compte utilisé : « ${next} ».`,
  'accounts.toast.cleared': 'Tous les comptes ont été supprimés de cet appareil.',
} satisfies typeof accountsEn;
