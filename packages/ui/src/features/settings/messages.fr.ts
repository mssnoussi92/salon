// Settings' words in French (UI-08). Draft wording: someone at home checks the French (05 §10.2).
// A narrow no-break space (U+202F) before ? and : (05 §7.6, French typography).
import type { settingsEn } from './messages.en.ts';

export const settingsFr = {
  'settings.title': 'Réglages',
  'settings.back': 'Retour',
  'settings.sections': 'Rubriques des réglages',

  'settings.section.accounts': 'Comptes',
  'settings.section.playback': 'Lecture',
  'settings.section.content': 'Contenu',
  'settings.section.display': 'Affichage',
  'settings.section.data': 'Données et confidentialité',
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
  'settings.languages.summary': (names: string, shown: string, total: string) =>
    `${names} · ${shown} sur ${total} affichées`,
  'settings.languages.count': (shown: string, total: string) =>
    `${shown} sur ${total} catégories affichées`,
  'settings.languages.none': 'Aucune langue activée',
  'settings.diagnostics': 'Diagnostic',
  'settings.diagnostics.hint': 'Version, temps de réponse, touches reçues et dernières erreurs.',

  'settings.adult': 'Afficher les catégories pour adultes',
  'settings.adult.hint':
    'Un code PIN pour protéger ce réglage arrivera dans une prochaine version.',
  'settings.adult.on': 'Les catégories pour adultes sont affichées.',
  'settings.adult.off': 'Les catégories pour adultes sont masquées.',
  'settings.adult.failed':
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

  'settings.about.open': 'À propos de Salon',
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
} satisfies typeof settingsEn;
