// Home's words in French (US-16, US-34, US-40). Draft wording: someone at home checks the French
// (05 §10.2). "Reprendre la lecture" is 05 §7.6's draft for "Continue watching".
import { isolate } from '../../i18n/bidi.ts';
import type { homeEn } from './messages.en.ts';

export const homeFr = {
  'home.title': 'Accueil',
  'home.row.continue': 'Reprendre la lecture',
  'home.row.upnext': 'À suivre',
  'home.row.channels': 'Chaînes favorites',
  'home.row.movies': 'Films favoris',
  'home.row.series': 'Séries favorites',
  'home.row.smart.movies.top': 'Films les mieux notés',
  'home.row.smart.movies.dub.ar': 'Films doublés en arabe',
  'home.row.smart.series.top': 'Séries les mieux notées',
  'home.row.smart.series.dub.ar': 'Séries doublées en arabe',
  'home.start': 'Pour commencer',
  'home.browse': 'Parcourir',
  'home.empty': 'Vos favoris et ce que vous commencez à regarder apparaîtront ici.',
  'home.loading': 'Chargement de vos favoris…',
  'home.card.left': (duration: string) => `Il reste ${duration}`,
  'home.card.episode.left': (episode: string, duration: string) =>
    `${episode} · il reste ${duration}`,
  'home.card.actions': (title: string) => `Plus d’actions : ${isolate(title)}`,
  'home.card.from': (nickname: string) => `, depuis ${isolate(nickname)}`,
} satisfies typeof homeEn;
