// Home's words in English (US-16, US-34; 05 §4.5, §4.15.2), and a Continue watching card's ⋯
// (US-40), whose menu says the film page's words (`movie.resume`, `movie.startover`,
// `movie.continue.*`).
import { isolate } from '../../i18n/bidi.ts';

export const homeEn = {
  /** The page's heading, read by screen readers only: the header's tab shows where this is. */
  'home.title': 'Home',
  'home.row.continue': 'Continue watching',
  /** One card per series, the episode its page plays next (US-34 AC2; 05 §4.5). */
  'home.row.upnext': 'Up next',
  'home.row.channels': 'Favourite channels',
  'home.row.movies': 'Favourite films',
  'home.row.series': 'Favourite series',
  /** A smart category's row says the kind (US-64; 05 §4.5), by browse/smart-names.ts. */
  'home.row.smart.movies.top': 'Top-rated films',
  'home.row.smart.movies.dub.ar': 'Films dubbed into Arabic',
  'home.row.smart.series.top': 'Top-rated series',
  'home.row.smart.series.dub.ar': 'Series dubbed into Arabic',
  /** The browse tiles' row: first on a new account, last otherwise (05 §4.5). */
  'home.start': 'Start here',
  'home.browse': 'Browse',
  /** 05 §4.15.2: Home with nothing watched and no favourite yet. */
  'home.empty': 'Favourites and anything you start watching will appear here.',
  /** The library is slow to read (05 §4.15.1). */
  'home.loading': 'Loading your favourites…',
  /** Under a Continue watching card (05 §4.5): "32 min left", from the duration format. */
  'home.card.left': (duration: string) => `${duration} left`,
  /** An episode's place and what is left: "S02E04 · 12 min left". */
  'home.card.episode.left': (episode: string, duration: string) => `${episode} · ${duration} left`,
  /** A phone's Continue watching card: its ⋯ button's name, with the card's title (05 §5.8). */
  'home.card.actions': (title: string) => `More actions: ${isolate(title)}`,
  /** Under All accounts, the end of a card's name for screen readers (US-69; 05 §4.5). */
  'home.card.from': (nickname: string) => `, from ${isolate(nickname)}`,
};
