// The series detail page's words in French (US-33). Draft wording: someone at home checks the
// French (05 §10.2).
import { plural } from '../../i18n/plural.ts';
import type { showEn } from './messages.en.ts';

export const showFr = {
  'show.back': 'Retour',
  'show.play': 'Lecture',
  'show.code': (season: string, episode: string) => `S${season} É${episode}`,
  'show.play.episode': (code: string) => `Lecture ${code}`,
  'show.resume': (code: string) => `Reprendre ${code}`,
  'show.resume.at': (code: string, at: string) => `Reprendre ${code} à ${at}`,
  'show.again': (code: string) => `Revoir depuis ${code}`,
  'show.seasons': 'Saisons',
  'show.season': (n: string) => `Saison ${n}`,
  'show.specials': 'Épisodes spéciaux',
  'show.episodes.count': (n: number) => plural('fr', n, { one: '# épisode', other: '# épisodes' }),
  'show.episode.code': (n: string) => `É${n}`,
  'show.about': 'À propos de la série',
  'show.about.episode': 'À propos de l’épisode',
  'show.episode.untitled': (n: string) => `Épisode ${n}`,
  'show.position': (position: string, total: string) => `${position} sur ${total}`,
  'show.loading': 'Chargement des épisodes…',
  'show.failed': 'Impossible de charger les épisodes',
  'show.failed.page': 'Impossible de charger cette série',
  'show.removed': 'Ce titre n’est plus disponible',
  'show.removed.sentence': 'Le fournisseur l’a retiré.',
  'show.empty': 'Le fournisseur ne propose encore aucun épisode pour cette série.',
} satisfies typeof showEn;
