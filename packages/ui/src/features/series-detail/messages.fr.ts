// The series detail page's words in French (US-33). Draft wording: someone at home checks the
// French (05 §10.2).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';
import type { showEn } from './messages.en.ts';

export const showFr = {
  'show.back': 'Retour',
  'show.play': 'Lecture',
  'show.play.episode': (code: string) => `Lecture ${code}`,
  'show.resume': (code: string, at: string) => `Reprendre ${code} à ${at}`,
  'show.again': (code: string) => `Revoir depuis ${code}`,
  'show.rating': (value: string) => `★ ${value}`,
  'show.rating.name': (value: string) => `Note de ${value} sur 10`,
  'show.seasons.count': (n: number) => plural('fr', n, { one: '# saison', other: '# saisons' }),
  'show.seasons': 'Saisons',
  'show.season': (n: string) => `Saison ${n}`,
  'show.specials': 'Épisodes spéciaux',
  'show.season.pick': 'Saison',
  'show.episodes.count': (n: number) => plural('fr', n, { one: '# épisode', other: '# épisodes' }),
  'show.episode.title': (n: string, title: string) => `${n} · ${isolate(title)}`,
  'show.episode.code': (n: string) => `É${n}`,
  'show.about': 'À propos de la série',
  'show.about.episode': 'À propos de l’épisode',
  'show.episode.untitled': (n: string) => `Épisode ${n}`,
  'show.episode.progress': (at: string, of: string) => `${at} sur ${of}`,
  'show.position': (position: string, total: string) => `${position} sur ${total}`,
  'show.loading': 'Chargement des épisodes…',
  'show.failed': 'Impossible de charger les épisodes',
  'show.failed.page': 'Impossible de charger cette série',
  'show.retry': 'Réessayer',
  'show.removed': 'Ce titre n’est plus disponible',
  'show.removed.sentence': 'Le fournisseur l’a retiré.',
  'show.empty': 'Le fournisseur ne propose encore aucun épisode pour cette série.',
} satisfies typeof showEn;
