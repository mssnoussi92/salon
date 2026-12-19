// The Accounts manager's words in French (US-06). Draft wording: someone at home checks the French
// (05 §10.2). A narrow no-break space (U+202F) before "?" and ":" and inside the quotes (05 §7.6).
import type { accountsEn } from './messages.en.ts';

export const accountsFr = {
  'accounts.title': 'Comptes',
  'accounts.back': 'Retour',
  'accounts.add': 'Ajouter un compte',
  'accounts.intro':
    'Les comptes enregistrés sur cet appareil. Choisissez-en un pour l’utiliser, remplacer ses identifiants, le renommer ou le supprimer.',
  'accounts.intro.tv':
    'Les comptes enregistrés sur cet appareil. Appuyez sur OK sur l’un d’eux pour l’utiliser, remplacer ses identifiants, le renommer ou le supprimer.',
  'accounts.list': 'Comptes enregistrés',
  'accounts.page':
    'Ce navigateur ne laisse pas Salon enregistrer de données : ce compte ne reste que jusqu’au rechargement de la page.',
  'accounts.empty': 'Aucun compte n’est enregistré sur cet appareil.',
  'accounts.empty.secondary': 'Ajoutez-en un pour commencer à regarder.',

  'accounts.status.refused': 'Accès refusé',
  'accounts.expiry.never': 'Sans expiration',
  'accounts.expiry.on': (date: string, time: string) => `Expire le ${date} à ${time}`,
  'accounts.expiry.ended': (date: string, time: string) => `le ${date} à ${time}`,
  'accounts.check.failed': 'Vérification impossible pour l’instant',
  'accounts.switching': 'Changement…',
  'accounts.deleting': 'Suppression…',

  'accounts.menu.use': 'Utiliser ce compte',
  'accounts.menu.replace': 'Remplacer les identifiants…',
  'accounts.menu.rename': 'Renommer',
  'accounts.menu.delete': 'Supprimer',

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

  'accounts.banner.expiring': (left: string) => `Ce compte expire dans ${left}.`,
  'accounts.banner.expiring.short': (left: string) => `Expire dans ${left}.`,
  'accounts.banner.expired': (when: string) => `Ce compte a expiré le ${when}.`,
  'accounts.banner.expired.unknown': 'Le fournisseur indique que ce compte a expiré.',
  'accounts.banner.replace': 'Remplacer',
  'accounts.banner.switch': 'Changer de compte',
  'accounts.banner.switch.short': 'Changer',

  'accounts.error.ok': 'OK',

  'accounts.toast.using': (name: string) => `Compte utilisé : « ${name} ».`,
  'accounts.toast.renamed': 'Compte renommé.',
  'accounts.toast.deleted': (name: string) => `« ${name} » supprimé.`,
  'accounts.toast.deleted.using': (name: string, next: string) =>
    `« ${name} » supprimé. Compte utilisé : « ${next} ».`,
  'accounts.toast.cleared': 'Tous les comptes ont été supprimés de cet appareil.',
} satisfies typeof accountsEn;
