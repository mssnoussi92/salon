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
  /** The new look (UI-14; 05 §4.5): the row by date, and the same sentence on an empty Home. */
  'home.continue': 'Continue',
  'home.wait': 'What you start watching will wait for you here',
  /** The favourite channels' evening (05 §2.17): "Tonight" from 18:00. */
  'home.now': 'On now',
  'home.tonight': 'Tonight',
  'home.evening.all': 'All favourite channels',
  /** A channel's row for screen readers: "Channel 5, The evening news, ends at 21:30, then …". */
  'home.evening.on': (title: string, end: string) => `${isolate(title)}, ends at ${end}`,
  'home.evening.next': (title: string, start: string) => `at ${start}, ${isolate(title)}`,
  /** The phone's and the Fold's title (05 §3.6), by the device's clock. */
  'home.greeting.morning': 'Good morning',
  'home.greeting.afternoon': 'Good afternoon',
  'home.greeting.evening': 'Good evening',
  /** The main key, in the slot or on the laptop's wall. */
  'home.resume': 'Resume',
  'home.watch': 'Watch',
  'home.resume.title': (title: string) => `Resume ${isolate(title)}`,
  'home.watch.title': (title: string) => `Watch ${isolate(title)}`,
  /** A next episode under its card, and an episode on the laptop's wall. */
  'home.episode.short': (season: number, episode: number) => `S${season} E${episode}`,
  'home.episode.place': (season: number, episode: number) => `Season ${season}, episode ${episode}`,
  /** In a line of facts: "2019, 1 h 48 min, ends at 22:06". */
  'home.ends': (time: string) => `ends at ${time}`,
  /** A card's ⋯ (05 §4.5). */
  'home.card.startover': 'From the start',
  'home.card.remove': 'Remove from Continue',
  'home.card.series': 'See the series',
  /** The Fold's second page, when it has more than four cards. */
  'home.continue.more': 'More to continue',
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
