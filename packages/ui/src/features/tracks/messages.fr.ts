// The audio and subtitle words in French (US-44a). Draft wording: someone at home checks the French
// (05 §10.2). The three languages keep their own names, as in English (05 §7.6).
import { isolate } from '../../i18n/bidi.ts';
import type { tracksEn } from './messages.en.ts';

export const tracksFr = {
  'tracks.subtitles': 'Sous-titres',
  'tracks.audio': 'Audio',
  'tracks.off': 'Désactivés',
  'tracks.subtitles.now': (value: string) => `Sous-titres : ${value}`,
  'tracks.audio.now': (value: string) => `Audio : ${value}`,
  'tracks.automatic': '(automatique)',
  'tracks.auto.subtitles': (name: string) => `Sous-titres : ${name} · automatique`,
  'tracks.auto.audio': (name: string) => `Son : ${name} · automatique`,

  'tracks.lang.fr': 'Français',
  'tracks.lang.ar': 'العربية',
  'tracks.lang.en': 'English',
  'tracks.other.de': 'Allemand',
  'tracks.other.el': 'Grec',
  'tracks.other.es': 'Espagnol',
  'tracks.other.fa': 'Persan',
  'tracks.other.he': 'Hébreu',
  'tracks.other.hi': 'Hindi',
  'tracks.other.it': 'Italien',
  'tracks.other.ja': 'Japonais',
  'tracks.other.ko': 'Coréen',
  'tracks.other.ku': 'Kurde',
  'tracks.other.nl': 'Néerlandais',
  'tracks.other.pl': 'Polonais',
  'tracks.other.pt': 'Portugais',
  'tracks.other.ro': 'Roumain',
  'tracks.other.ru': 'Russe',
  'tracks.other.sv': 'Suédois',
  'tracks.other.tr': 'Turc',
  'tracks.other.ur': 'Ourdou',
  'tracks.other.zh': 'Chinois',
  'tracks.track': (n: string) => `Piste ${n}`,
  'tracks.same': (name: string, n: string) => `${name} · Piste ${n}`,

  'tracks.settings.title': 'Audio et sous-titres',
  'tracks.settings.back': 'Retour',
  'tracks.settings.intro':
    'Salon choisit seul le son et les sous-titres quand une lecture commence.',
  'tracks.settings.audio': 'Son, par ordre de préférence',
  'tracks.settings.subtitles': 'Sous-titres, par ordre de préférence',
  'tracks.settings.auto': 'Sous-titres pour les autres langues',
  'tracks.settings.auto.hint':
    'Quand le son n’est pas dans l’une de vos langues, les sous-titres s’activent seuls.',
  'tracks.settings.manual.hint': 'Utilisé quand vous activez les sous-titres dans le lecteur.',
  'tracks.settings.footer':
    'Les changements s’appliquent à partir du prochain film ou de la prochaine chaîne. Une piste choisie dans le lecteur est retenue pour ce titre et passe avant ces préférences.',
  'tracks.settings.place': (name: string, place: string, of: string) =>
    `${name}, ${place} sur ${of}`,
  'tracks.settings.on': (label: string) => `${label}, activé`,
  'tracks.settings.off': (label: string) => `${label}, désactivé`,
  'tracks.settings.unsaved':
    'Le changement s’applique pour l’instant, mais cet appareil ne l’a pas enregistré.',

  'tracks.notice': 'Les sous-titres risquent de ne pas s’afficher sur cet appareil.',

  'tracks.file.load': 'Charger un fichier de sous-titres…',
  'tracks.file.added': (name: string) => `Sous-titres ajoutés : ${isolate(name)}`,
  'tracks.file.large':
    'Ce fichier est trop gros pour des sous-titres. Choisissez-en un de moins de 2 Mo.',
  'tracks.file.empty': 'Aucun sous-titre dans ce fichier. Choisissez un fichier .srt ou .vtt.',
  'tracks.file.unreadable': 'Ce fichier n’a pas pu être lu. Essayez-en un autre.',
  'tracks.file.unloaded':
    'Une partie de Salon ne s’est pas chargée. Vérifiez la connexion de cet appareil au serveur de la maison, puis choisissez de nouveau le fichier.',
  'tracks.file.unsupported': 'Les sous-titres d’un fichier ne peuvent pas s’afficher sur ce film.',
  'tracks.timing': 'Décalage',
  'tracks.timing.earlier': '−0,5 s',
  'tracks.timing.later': '+0,5 s',
  'tracks.timing.value': (seconds: string) => `${seconds} s`,
  'tracks.timing.hint': 'Sous-titres en avance : +0,5 s. En retard : −0,5 s.',
} satisfies typeof tracksEn;
