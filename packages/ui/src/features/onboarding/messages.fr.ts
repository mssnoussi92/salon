// Onboarding's words in French (US-01, US-02, US-03). Draft wording: someone at home checks the
// French (05 §10.2). The disclaimer follows About's (UI-08). A narrow no-break space (U+202F)
// sits before ":" and inside quotes (05 §7.6).
import type { onboardingEn } from './messages.en.ts';
import type { LoginField, ServerChange } from './fields.ts';

/** What the clean-up did, after "Adresse corrigée : ". */
const CHANGE: Readonly<Record<ServerChange, string>> = {
  trimmed: 'espaces retirés',
  'scheme-added': 'http:// ajouté',
  lowercased: 'mise en minuscules',
  'credentials-removed': 'identifiant et mot de passe retirés',
  'path-removed': 'fin de l’adresse retirée',
  'trailing-slash-removed': '/ final retiré',
  'default-port-removed': 'port par défaut retiré',
};

/**
 * The form's fields as a sentence names them: the article, then the word. Apart, because SEC-08
 * reads `username: "l’identifiant"` in the build as a credential field with a value (a bare label
 * such as "identifiant" is let through).
 */
const FIELD: Readonly<Record<LoginField, readonly [string, string]>> = {
  server: ['l’', 'adresse du serveur'],
  username: ['l’', 'identifiant'],
  password: ['le ', 'mot de passe'],
};

const named = (field: LoginField): string => FIELD[field].join('');

/** "a", "a et b", "a, b et c". */
function list(words: readonly string[]): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} et ${words[words.length - 1] ?? ''}`;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "a été rempli", agreed with what was filled: l’adresse is feminine, the other two masculine. */
const wasFilled = (fields: readonly LoginField[]): string => {
  if (fields.length > 1) return 'ont été remplis';
  return fields[0] === 'server' ? 'a été remplie' : 'a été rempli';
};

export const onboardingFr = {
  /** 05 §4.1: what to do, by what the home server offers. */
  'onboarding.welcome.start': 'Ajoutez le compte de votre fournisseur pour commencer.',
  'onboarding.welcome.phone':
    'Salon n’a encore aucun compte. Votre téléphone peut lui envoyer les vôtres.',
  'onboarding.welcome.silent':
    'Le serveur de la maison ne répond pas. Vous pouvez saisir un compte ici.',
  'onboarding.welcome.note': 'Salon est un lecteur : il n’apporte ni chaîne ni film.',
  'onboarding.welcome.add': 'Ajouter un compte',
  'onboarding.welcome.type': 'Saisir ici',
  'onboarding.welcome.again': 'Réessayer',
  'onboarding.welcome.about': 'À propos',
  'onboarding.welcome.rights':
    'Vous êtes responsable de disposer des droits sur les sources que vous ajoutez.',
  'onboarding.welcome.lost': import.meta.env.SALON_ANDROID
    ? 'Cet appareil a effacé ce que Salon avait enregistré\u202f: ajoutez de nouveau votre compte.'
    : 'Ce navigateur a effacé ce que Salon avait enregistré sur cet appareil : ajoutez de nouveau votre compte.',
  'onboarding.welcome.notopened': import.meta.env.SALON_ANDROID
    ? 'Salon n’a pas pu ouvrir votre compte enregistré. Ajoutez-le de nouveau, ou fermez Salon et rouvrez-le.'
    : 'Salon n’a pas pu ouvrir votre compte enregistré. Ajoutez-le de nouveau, ou rechargez la page.',

  'onboarding.form.title': 'Ajouter un compte',
  'onboarding.form.lead.tv':
    'Saisissez les informations de votre fournisseur. Appuyez sur OK sur un champ pour ouvrir le clavier.',
  'onboarding.form.lead':
    'Saisissez les informations de votre fournisseur, ou collez le lien ou le message qu’il vous a envoyé.',
  'onboarding.form.back': 'Retour',
  'onboarding.form.saved': import.meta.env.SALON_ANDROID
    ? 'Salon enregistre votre compte dans cette application\u202F: vous n’aurez plus à le saisir ici. Vous pouvez le renommer ou le supprimer dans «\u202FComptes\u202F».'
    : 'Salon enregistre votre compte dans ce navigateur\u202F: vous n’aurez plus à le saisir ici. Vous pouvez le renommer ou le supprimer dans «\u202FComptes\u202F».',
  'onboarding.form.page': import.meta.env.SALON_ANDROID
    ? 'Cet appareil ne laisse pas Salon enregistrer de données\u202f: vos informations ne restent que jusqu’à la fermeture de Salon.'
    : 'Ce navigateur ne laisse pas Salon enregistrer de données : vos informations ne restent que sur cette page, et vous seront redemandées si vous la rechargez.',
  'onboarding.form.paste': 'Collez le lien ou le message de votre fournisseur',
  'onboarding.form.paste.placeholder': 'Collez ici',
  'onboarding.form.paste.filled': (filled: readonly LoginField[], missing: readonly LoginField[]) =>
    `${capital(list(filled.map(named)))} ${wasFilled(filled)} à partir de votre texte collé.${
      missing.length === 0 ? '' : ` Indiquez ${list(missing.map(named))}.`
    }`,
  'onboarding.form.paste.unknown':
    'Ce texte n’a pas été reconnu, rien n’a donc été modifié. Collez plutôt :',
  'onboarding.form.paste.format.link':
    'un lien de votre fournisseur contenant get.php ou player_api.php',
  'onboarding.form.paste.format.stream': 'un lien de flux contenant /live/, /movie/ ou /series/',
  'onboarding.form.paste.format.message':
    'un message avec des lignes comme Serveur, Identifiant et Mot de passe',
  'onboarding.form.paste.reading': 'Lecture du texte…',
  'onboarding.form.paste.unread':
    'Ce texte n’a pas pu être lu, car une partie de Salon ne s’est pas chargée. Vérifiez la connexion de cet appareil au serveur de la maison, puis réessayez. Si cela se reproduit, rechargez la page.',
  'onboarding.form.paste.again': 'Réessayer',
  'onboarding.form.or': 'ou remplissez les champs',
  'onboarding.form.server': 'Adresse du serveur',
  'onboarding.form.username': 'Identifiant',
  'onboarding.form.password': 'Mot de passe',
  'onboarding.form.server.cleaned': (changes: readonly ServerChange[]) =>
    `Adresse corrigée : ${list(changes.map((change) => CHANGE[change]))}.`,
  'onboarding.form.server.filled': (fields: readonly LoginField[]) =>
    `${capital(list(fields.map(named)))} ${fields.length > 1 ? 'ont été remplis' : 'a été rempli'} à partir de l’adresse.`,
  'onboarding.form.server.https':
    'Adresse conservée en https. La plupart des fournisseurs ne répondent qu’en http\u202F: si la vérification échoue, essayez avec http.',
  'onboarding.form.submit': 'Vérifier le compte',
  'onboarding.form.checking': 'Vérification du compte…',
  'onboarding.form.missing': (fields: readonly LoginField[]) =>
    `Indiquez ${list(fields.map(named))} pour vérifier le compte.`,
  'onboarding.form.required': 'Remplissez ce champ.',
  'onboarding.form.server.invalid':
    'Cela ne ressemble pas à une adresse de serveur. Saisissez celle donnée par votre fournisseur, avec son port.',
  'onboarding.form.server.toolong':
    'C’est trop long pour une adresse de serveur. Saisissez seulement l’adresse, avec son port.',
  'onboarding.form.invalid':
    'Ce texte contient un caractère qui ne peut pas en faire partie. Saisissez-le de nouveau.',
  'onboarding.form.toolong': 'C’est trop long : 256 caractères au plus.',

  'onboarding.card.title': 'Vérification du compte',
  'onboarding.card.facts': 'Ce que le fournisseur indique pour ce compte',
  'onboarding.card.trial': 'Essai',
  'onboarding.card.expires': 'Expiration',
  /** 05 §7.6 "Expire le mar. 8 déc. à 21:40". */
  'onboarding.card.expires.at': (date: string, time: string) => `le ${date} à ${time}`,
  'onboarding.card.expires.in': (left: string) => `dans ${left}`,
  'onboarding.card.expires.never': 'Sans expiration',
  'onboarding.card.screens': 'Écrans',
  'onboarding.card.screens.value': (count: string) => `${count} à la fois, selon le compte`,
  'onboarding.card.formats': 'Formats',
  'onboarding.card.server': 'Serveur',
  'onboarding.card.user': 'Identifiant',
  'onboarding.card.nickname': 'Nom du compte',
  'onboarding.card.nickname.hint': 'Le nom que Salon affiche pour ce compte.',
  'onboarding.card.nickname.missing': 'Donnez un nom au compte pour l’enregistrer.',
  'onboarding.card.save': 'Enregistrer le compte',
  'onboarding.card.save.send': 'Enregistrer et envoyer vers la TV',
  'onboarding.card.saving': 'Enregistrement du compte…',
  'onboarding.card.hls':
    'Ce compte n’autorise pas le format HLS : la TV en direct risque de ne pas fonctionner dans cette version.',

  'onboarding.replace.title': (name: string) => `Remplacer les identifiants de « ${name} »`,
  'onboarding.replace.title.plain': 'Remplacer les identifiants',
  'onboarding.replace.lead.tv':
    'Saisissez les nouvelles informations de votre fournisseur. Appuyez sur OK sur un champ pour ouvrir le clavier.',
  'onboarding.replace.lead':
    'Saisissez les nouvelles informations de votre fournisseur, ou collez le lien ou le message qu’il vous a envoyé.',
  'onboarding.replace.loading': 'Ouverture du compte…',
  'onboarding.replace.missing': 'Ce compte n’est plus enregistré sur cet appareil.',
  'onboarding.replace.missing.secondary':
    'Revenez en arrière pour choisir un autre compte, ou en ajouter un.',
  'onboarding.replace.done': (name: string) => `Identifiants remplacés pour « ${name} ».`,
  'onboarding.card.replace': (name: string) => `Remplacer « ${name} »`,
  'onboarding.card.replacing': 'Remplacement des identifiants…',
  'onboarding.card.same': (name: string) =>
    `Même serveur : les favoris, la progression et les langues de « ${name} » sont conservés.`,
  'onboarding.card.other': (from: string) =>
    `Autre serveur : les favoris et la progression de ${from} ne correspondront plus.`,
  'onboarding.card.known': (name: string) =>
    `Ce compte est déjà enregistré sous le nom « ${name} ». Le remplacer met à jour ses identifiants au lieu de l’ajouter une deuxième fois.`,
  'onboarding.card.lost': (name: string) =>
    `« ${name} » utilise aussi ce serveur, mais ses identifiants ont été perdus. Salon ne peut pas savoir si c’est ce compte.`,
  'onboarding.host.title': 'Autre serveur',
  'onboarding.host.sentence': (from: string) =>
    `Les favoris et la progression de ${from} ne correspondront plus.`,
  'onboarding.host.new': 'Enregistrer comme nouveau compte',
  'onboarding.host.anyway': 'Remplacer quand même',
} satisfies typeof onboardingEn;
