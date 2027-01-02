// Settings' words in French (UI-08). Draft wording: someone at home checks the French (05 §10.2).
// A narrow no-break space (U+202F) before ? and : (05 §7.6, French typography).
import { plural } from '../../i18n/plural.ts';
import type { settingsEn } from './messages.en.ts';

export const settingsFr = {
  'settings.title': 'Réglages',
  'settings.back': 'Retour',
  'settings.sections': 'Rubriques des réglages',

  'settings.section.accounts': 'Comptes',
  'settings.section.playback': 'Lecture',
  'settings.section.content': 'Contenu',
  'settings.section.display': 'Affichage',
  // Short on purpose: "Données et confidentialité" was cut on the TV rail (320 px, 05 §3.2).
  'settings.section.data': 'Données',
  'settings.section.diagnostics': 'Diagnostic',
  'settings.section.about': 'À propos',

  'settings.accounts': 'Gérer les comptes',
  'settings.accounts.hint':
    'Changer, renommer, supprimer ou ajouter les comptes enregistrés sur cet appareil.',

  'settings.tracks': 'Audio et sous-titres',
  'settings.tracks.hint': 'Salon choisit seul le son et les sous-titres quand une lecture démarre.',
  'settings.languages': 'Langues des contenus',
  'settings.languages.hint':
    'Choisissez les catégories affichées dans TV en direct, Films et Séries.',
  'settings.languages.count': (shown: string, total: string) =>
    `${shown} sur ${total} catégories affichées`,
  'settings.languages.none': 'Aucune langue activée',
  'settings.diagnostics': 'Ouvrir le diagnostic',
  'settings.diagnostics.hint':
    'Formats lus, test des touches, temps de réponse et dernières erreurs.',

  'settings.live': 'TV en direct de tous les comptes',
  'settings.live.hint':
    'Avec Tous les comptes, la TV en direct réunit les chaînes de chaque compte.',
  'settings.live.hint.one': 'S’applique quand Tous les comptes est affiché.',
  'settings.live.on': 'TV en direct de tous les comptes\u202F: activé',
  'settings.live.off': 'TV en direct de tous les comptes\u202F: désactivé',
  'settings.live.failed':
    'Rien n’a changé\u202F: cet appareil n’a pas pu enregistrer ce choix. Réessayez.',

  'settings.start': 'À l’ouverture de Salon',
  'settings.start.hint': 'La dernière chaîne démarre aussitôt, et Retour mène à l’accueil.',
  'settings.start.channel': 'La dernière chaîne',
  'settings.start.changed': (choice: string) => `À l’ouverture de Salon\u202F: ${choice}`,

  'settings.autoplay': 'Épisode suivant automatique',
  'settings.autoplay.hint':
    'Après 3 épisodes sans aucune action, Salon demande si vous regardez toujours.',
  'settings.autoplay.on': 'Épisode suivant automatique\u202F: activé',
  'settings.autoplay.off': 'Épisode suivant automatique\u202F: désactivé',
  'settings.autoplay.failed':
    'Rien n’a changé\u202F: cet appareil n’a pas pu enregistrer ce choix. Réessayez.',

  'settings.salon.hidden': 'Masquées des catégories de Salon',
  'settings.salon.hidden.hint': 'Choisissez-en une pour la remettre dans la liste.',
  'settings.salon.shown': (name: string) => `${name} est de nouveau dans la liste.`,
  'settings.adult': 'Afficher les catégories pour adultes',
  'settings.adult.hint':
    'Un code PIN pour protéger ce réglage arrivera dans une prochaine version.',
  'settings.adult.on': 'Les catégories pour adultes sont affichées.',
  'settings.adult.off': 'Les catégories pour adultes sont masquées.',
  'settings.adult.failed':
    'Rien n’a changé\u202F: cet appareil n’a pas pu enregistrer ce choix. Réessayez.',

  'settings.sources': 'Quand une lecture échoue',
  'settings.sources.auto': 'Changer automatiquement',
  'settings.sources.auto.help':
    'Salon lit une copie sûre depuis un autre de vos comptes. Elle peut prendre une connexion qu’un autre écran utilise.',
  'settings.sources.ask': 'Me demander',
  'settings.sources.ask.help':
    'Salon cherche des copies dans vos autres comptes et vous laisse choisir.',
  'settings.sources.off': 'Ne rien faire',
  'settings.sources.off.help': 'Salon affiche le problème et ne cherche nulle part ailleurs.',
  'settings.sources.changed': (choice: string) => `Quand une lecture échoue\u202F: ${choice}`,
  'settings.sources.failed':
    'Rien n’a changé\u202F: cet appareil n’a pas pu enregistrer ce choix. Réessayez.',

  'settings.language': 'Langue de l’interface',
  'settings.language.auto': (name: string) => `Automatique (${name})`,
  'settings.language.en': 'English',
  'settings.language.fr': 'Français',
  'settings.language.hint': 'En automatique, Salon suit la langue de cet appareil.',
  'settings.language.changed': (name: string) => `Langue de l’interface\u202F: ${name}`,
  'settings.language.failed':
    'Cette langue ne s’est pas chargée. Vérifiez la connexion, puis réessayez.',
  'settings.language.unsaved':
    'La langue de l’interface a changé pour l’instant, mais cet appareil n’a pas enregistré ce choix.',
  'settings.mode': 'Mode d’affichage',
  'settings.mode.auto': (mode: string) => `Automatique (${mode})`,
  'settings.mode.tv': 'TV',
  'settings.mode.touch': 'Tactile',
  'settings.mode.desktop': 'Ordinateur',
  'settings.mode.hint':
    'La disposition adaptée à une télécommande, au toucher, ou à une souris et un clavier.',
  'settings.mode.changed': (mode: string) => `Mode d’affichage\u202F: ${mode}`,
  'settings.mode.unsaved':
    'Le mode d’affichage a changé pour l’instant, mais cet appareil n’a pas enregistré ce choix.',

  'settings.export': 'Exporter la bibliothèque',
  'settings.export.hint':
    'Favoris, points de reprise, langues et réglages dans un seul fichier, à importer sur un autre appareil. Il nomme le serveur de votre fournisseur\u202f: ne le partagez pas.',
  'settings.export.busy': 'Exportation…',
  'settings.export.accounts': 'Inclure les comptes (contient les mots de passe)',
  'settings.export.accounts.warning':
    'Toute personne qui ouvre ce fichier peut lire vos mots de passe. Ne l’envoyez à personne. Après l’import, supprimez le fichier.',
  'settings.export.done': (file: string, held: string) =>
    `${file} est prêt, avec ${held}. Regardez dans vos téléchargements.`,
  'settings.export.choices': 'vos langues et vos réglages',
  /** "Il y manque" agrees with nothing: titles, favourites and pictures can all be in `left`. */
  'settings.export.left': (left: string) => `Le fichier s’arrête à 5\u00a0Mo. Il y manque ${left}.`,
  'settings.import': 'Importer une bibliothèque',
  'settings.import.hint':
    'Choisissez un fichier exporté par Salon. Son contenu s’ajoute à cet appareil\u202f; rien n’est supprimé.',
  'settings.import.busy': 'Importation…',
  'settings.import.added': (items: string) => `Salon a ajouté ${items}.`,
  'settings.import.updated': (items: string) => `Salon a mis à jour ${items}.`,
  /** Agreed with what came in: "marques" are feminine; "points de reprise", or both, masculine. */
  'settings.import.newer': ({ n, marks }: { readonly n: number; readonly marks: boolean }) =>
    plural(
      'fr',
      n,
      marks
        ? {
            one: '# d’entre elles est plus récente que celle de cet appareil.',
            other: '# d’entre elles sont plus récentes que celles de cet appareil.',
          }
        : {
            one: '# d’entre eux est plus récent que celui de cet appareil.',
            other: '# d’entre eux sont plus récents que ceux de cet appareil.',
          },
    ),
  'settings.import.choices': (n: number) =>
    plural('fr', n, {
      one: '# choix a changé (langues, catégories, son ou réglages).',
      other: '# choix ont changé (langues, catégories, son ou réglages).',
    }),
  'settings.import.nothing': 'Rien de nouveau dans ce fichier.',
  'settings.import.waiting': (n: number) =>
    plural('fr', n, {
      one: '# élément attend un compte absent de cet appareil. Il s’affichera une fois ce compte ajouté.',
      other:
        '# éléments attendent un compte absent de cet appareil. Ils s’afficheront une fois ce compte ajouté.',
    }),
  'settings.import.password': (name: string) =>
    `Le mot de passe de «\u202f${name}\u202f» est différent dans le fichier. Cet appareil garde le sien.`,
  'settings.import.replace': (name: string) =>
    `Remplacer les identifiants de «\u202f${name}\u202f»`,
  'settings.import.clocks':
    'L’horloge de cet appareil et celle du fichier ne s’accordent pas\u202f: le fichier a seulement complété ce qui manquait.',
  'settings.import.notsalon': 'Ce fichier n’est pas une sauvegarde de Salon. Rien n’a été modifié.',
  'settings.import.toolarge':
    'Ce fichier dépasse 5\u00a0Mo, trop pour une sauvegarde de Salon. Rien n’a été modifié.',
  'settings.import.newerfile': import.meta.env.SALON_ANDROID
    ? 'Cette sauvegarde vient d’une version plus récente de Salon. Rien n’a été modifié. Mettez Salon à jour, puis réessayez.'
    : 'Cette sauvegarde vient d’une version plus récente de Salon. Rien n’a été modifié. Rechargez Salon, puis réessayez.',
  'settings.import.damaged':
    'Cette sauvegarde de Salon est abîmée ou incomplète. Rien n’a été modifié.',
  'settings.backup.favourites': (n: number) =>
    plural('fr', n, { one: '# favori', other: '# favoris' }),
  'settings.backup.positions': (n: number) =>
    plural('fr', n, { one: '# point de reprise', other: '# points de reprise' }),
  'settings.backup.watched': (n: number) =>
    plural('fr', n, { one: '# marque «\u202fVu\u202f»', other: '# marques «\u202fVu\u202f»' }),
  'settings.backup.started': (n: number) =>
    plural('fr', n, { one: '# titre commencé ou vu', other: '# titres commencés ou vus' }),
  'settings.backup.accounts': (n: number) =>
    plural('fr', n, { one: '# compte', other: '# comptes' }),
  'settings.backup.pictures': (n: number) => plural('fr', n, { one: '# image', other: '# images' }),
  'settings.backup.list': (parts: readonly string[]) =>
    parts.length < 2
      ? parts.join('')
      : `${parts.slice(0, -1).join(', ')} et ${parts.slice(-1).join('')}`,

  'settings.data.cache': 'Vider le cache du catalogue',
  'settings.data.cache.scope': 'Tous les comptes enregistrés',
  'settings.data.cache.hint':
    'Les listes de chaînes, de films et de séries gardées sur cet appareil. Elles se rechargent depuis le fournisseur.',
  'settings.data.progress': 'Effacer la progression',
  'settings.data.progress.scope': (name: string) => `Le compte utilisé : « ${name} »`,
  'settings.data.progress.scope.all': 'Tous les comptes enregistrés',
  'settings.data.progress.none': 'Aucun compte utilisé',
  'settings.data.progress.hint':
    'Les points de reprise et les marques « Vu », pour tous les comptes du même serveur, et la dernière chaîne regardée, quel que soit son compte. Les favoris restent.',
  'settings.data.progress.hint.all':
    'Les points de reprise, les marques «\u202fVu\u202f» et la dernière chaîne regardée, pour tous les comptes enregistrés. Les favoris restent.',
  'settings.data.accounts.scope': (n: string) => `Tous les comptes enregistrés (${n})`,
  'settings.data.accounts.none': 'Aucun compte enregistré',
  'settings.data.accounts.hint':
    'Tous les identifiants sont supprimés. Les favoris et la progression restent liés à leur serveur.',
  'settings.data.reset': 'Réinitialiser l’application',
  'settings.data.reset.scope': 'Tout ce qui est sur cet appareil',
  'settings.data.reset.hint':
    'Comptes, favoris, progression, réglages et listes sont supprimés. Salon redémarre à l’écran de bienvenue.',
  'settings.data.clearing': 'Effacement…',
  'settings.data.removing': 'Suppression…',
  'settings.data.resetting': 'Réinitialisation…',
  'settings.data.cancel': 'Annuler',
  'settings.data.cache.title': 'Vider le cache du catalogue ?',
  'settings.data.cache.lost':
    'Les listes de chaînes, de films et de séries que Salon garde sur cet appareil sont supprimées, pour tous les comptes enregistrés. Elles se rechargent depuis le fournisseur, un peu plus lentement la première fois.',
  'settings.data.cache.kept':
    'Les comptes, les favoris, la progression, les langues des contenus et vos autres réglages sont conservés.',
  'settings.data.cache.confirm': 'Vider le cache',
  'settings.data.progress.title': 'Effacer la progression ?',
  'settings.data.progress.lost': (name: string) =>
    `Tous les points de reprise et les marques « Vu » de « ${name} » sont effacés, ainsi que ceux des autres comptes du même serveur. La dernière chaîne regardée aussi, quel que soit son compte. « Reprendre la lecture » et « À suivre » repartent à zéro.`,
  'settings.data.progress.kept':
    'Les favoris, et la progression sur les autres serveurs, sont conservés.',
  'settings.data.progress.lost.all':
    'Tous les points de reprise et les marques «\u202fVu\u202f» sont effacés, pour tous les comptes enregistrés. La dernière chaîne regardée aussi. «\u202fReprendre la lecture\u202f» et «\u202fÀ suivre\u202f» repartent à zéro.',
  'settings.data.progress.kept.all': 'Les favoris sont conservés.',
  'settings.data.progress.confirm': 'Effacer',
  'settings.data.reset.title': 'Réinitialiser Salon ?',
  'settings.data.reset.lost':
    'Tout ce que Salon garde sur cet appareil est supprimé : chaque compte enregistré et ses identifiants, les favoris, la progression, les langues des contenus, les réglages et les listes du catalogue.',
  'settings.data.reset.next':
    'Salon redémarre ensuite à l’écran de bienvenue, comme au premier jour.',
  'settings.data.reset.confirm': 'Réinitialiser',
  'settings.data.cache.done': 'Cache du catalogue vidé.',
  'settings.data.progress.done': 'Progression effacée.',

  'settings.about.open': 'À propos de Salon',
  'settings.about.lead': 'Un lecteur pour votre propre compte IPTV.',
  'settings.about.version': 'Version',
  'settings.about.built': 'Créée le',
  'settings.about.stamp': (date: string, time: string) => `${date} à ${time}`,
  'settings.about.build': 'Build',
  'settings.about.test': 'Version de test',
  'settings.about.unavailable': 'Salon n’a pas pu lire sa version pour le moment.',
  'settings.about.retry': 'Réessayer',
  'settings.about.disclaimer':
    'Salon est un lecteur multimédia. Il ne contient aucune chaîne, vidéo ni liste de lecture. Vous êtes responsable de disposer des droits sur les sources que vous ajoutez.',
  'settings.about.privacy':
    'Salon n’envoie rien à personne d’autre que votre fournisseur et votre serveur de la maison.',

  'settings.films.use':
    'Quand votre fournisseur n’indique pas l’année, le genre ou la note d’un film ou d’une série, votre serveur de la maison interroge cette base. Il n’envoie que le titre, son année ou son numéro TMDB, ou celui de l’acteur. Quand quelqu’un ouvre la page d’un film, d’une série ou d’un acteur, il demande aussi les acteurs : leurs noms, leurs rôles et leurs photos. Il ne les enregistre pas, et ne prend aucune autre image ni aucun autre texte. TMDB apprend alors quelle page a été ouverte chez vous et quand, mais pas par qui. C’est la seule exception à ce qui est dit plus haut : tout le reste ne va qu’à votre fournisseur et à votre serveur de la maison.',
  'settings.films.logo': 'TMDB',

  'settings.licences': 'Licences open source',
  'settings.licences.hint': 'Les paquets open source utilisés par Salon, et leurs licences.',
  'settings.licences.intro':
    'Salon est construit avec ces paquets open source. Chacun garde sa propre licence.',
  'settings.licences.footer': 'Cette liste a été établie à la création de cette version de Salon.',
  'settings.licences.version': (version: string) => `Version ${version}`,
  'settings.licences.licence': (licence: string) => `Licence\u202f: ${licence}`,
  'settings.licences.list': 'Paquets',
  'settings.licences.unavailable': 'Salon n’a pas pu lire sa liste de licences pour le moment.',
  'settings.licences.empty': 'Cette version de Salon ne contient aucun paquet open source.',
} satisfies typeof settingsEn;
