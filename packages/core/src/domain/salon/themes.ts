// The words that providers write a list's theme in, v3 (US-72; ADR-0024 §3, AM-53). DATA, tuned as the
// other rules are: in a data pull request with tests, bumping `dataVersion`. Words in English, French
// and Arabic, never a real category. The real names say what is missing: the orchestrator counts it on
// the owner's computer (OD-29 item 4), and v2 has the words that the first count asked for.
//
// Some lists have no word but a public name: a league, a sports broadcaster, a streaming service, a
// series of films. Those names are here to be read, and nothing else of theirs: no logo, no picture,
// no address, no content (ADR-0001).
//
// How to write a word: as a person does, in the form without its article and in the masculine for
// Arabic (`رياضي` reads `الرياضية` too: classify.ts does it for the languages); singular and plural are
// two words, and an accent changes nothing (`Comedies` is there once). A phrase reads its words in a
// row, the longest first. Genres are `GENRE_RULES`', quality marks `MATCH_RULES`': neither is copied.
//
// Left out on purpose, so that such a list stays in `other`, by its provider's own name: an English word
// as a sign of an English film (every provider writes in English); actors; the broadcasters of general
// channels; "24/7".
import type { PlatformId, ThemeRule, ThemeRules } from './types.ts';
import { THEME_RULES_VERSION } from './version.ts';

const NEW: ThemeRule = {
  en: ['New', 'New releases', 'Latest', 'Recent', 'Recently added', 'Just added', 'Now showing'],
  fr: [
    ...['Nouveauté', 'Nouveautés', 'Nouveau', 'Nouveaux', 'Récents'],
    ...['Derniers ajouts', 'Dernières sorties'],
  ],
  ar: ['جديد', 'أحدث', 'حديث', 'مضاف حديثا', 'مضاف', 'أضيف', 'أضيفت', 'حديثا', 'يعرض الآن'],
};
/** Of a channel and of a film. What a film may also be called ("League", "Fight") is in `live` only. */
const SPORT = {
  en: [
    ...['Sport', 'Sports', 'Football', 'Soccer', 'Basketball', 'Tennis', 'Boxing', 'Racing'],
    ...['Golf', 'UEFA', 'NBA', 'WNBA', 'NFL', 'NHL', 'MLB', 'MLS', 'NCAA', 'UFC', 'WWE'],
    ...['Champions League', 'Premier League', 'LaLiga', 'La Liga', 'Bundesliga'],
    ...['Formula 1', 'ESPN', 'DAZN', 'Eurosport'],
  ],
  fr: [
    ...['Sportif', 'Sportifs', 'Foot', 'Boxe', 'Cyclisme', 'Basket', 'Formule 1'],
    ...['Ligue 1', 'Ligue des champions'],
  ],
  ar: ['رياضة', 'رياضي', 'سبورت', 'كرة القدم', 'كرة', 'مباريات'],
} as const satisfies ThemeRule;
const RELIGION: ThemeRule = {
  en: ['Religion', 'Religious', 'Islam', 'Islamic', 'Quran', 'Christian'],
  fr: ['Religieux', 'Religieuse', 'Religions', 'Islamique', 'Coran', 'Chrétien'],
  ar: ['ديني', 'دين', 'إسلامي', 'إسلاميات', 'قرآن', 'قرآن كريم', 'أناشيد'],
};
const KIDS: ThemeRule = {
  en: ['Kid', 'Cartoon', 'Cartoons', 'Animes'],
  fr: ['Enfant', 'Jeunesse', 'Dessins animés'],
  ar: ['طفل', 'كرتون', 'كارتون'],
  genres: ['family', 'animation'],
};
const DOCUMENTARY: ThemeRule = {
  en: ['Documentaries', 'Docs', 'Nature', 'Wildlife'],
  fr: ['Documentaires', 'Découverte', 'Animaux'],
  ar: ['وثائقيات'],
  genres: ['documentary'],
};
const STAGE: ThemeRule = {
  en: ['Concert', 'Concerts', 'Theatre', 'Theater', 'Stand-up', 'Plays'],
  // The last one is no collection of classics.
  fr: ['Spectacle', 'Spectacles', 'Humoristes', 'Musique classique'],
  ar: ['حفلات', 'مسرحيات', 'مسرحي'],
  genres: ['music'],
};

/** The services that `PLATFORMS` names; and a list that says it is of one, and not of which. */
const PLATFORM: ThemeRule = {
  en: ['Platform', 'Platforms', 'Streaming', 'Original', 'Originals'],
  fr: ['Plateforme', 'Plateformes', 'Originaux', 'Originales'],
  ar: ['منصة', 'منصات', 'أصلي'],
};
/** A sign at the end is no word: `Disney+` is `Disney`. */
const PLATFORMS: Readonly<Record<PlatformId, readonly string[]>> = {
  netflix: ['Netflix', 'نتفلكس', 'نتفليكس'],
  disney: ['Disney', 'Disney Plus', 'ديزني'],
  prime: ['Amazon', 'Amazon Prime', 'Amazon Prime Video', 'Prime Video', 'Prime', 'أمازون'],
  apple: ['Apple TV', 'Apple TV Plus', 'Apple'],
  max: ['HBO', 'HBO Max', 'Max'],
  paramount: ['Paramount', 'Paramount Plus'],
  hulu: ['Hulu'],
  peacock: ['Peacock'],
  shahid: ['Shahid', 'شاهد'],
  osn: ['OSN'],
  starzplay: ['StarzPlay', 'Starz Play'],
  tod: ['TOD', 'تود'],
  showtime: ['Showtime'],
  discovery: ['Discovery', 'Discovery Plus'],
};

/** What films and series share. The genres' plurals are here: `GENRE_RULES` reads one title's words. */
const STORIES = {
  new: NEW,
  action: {
    en: ['Martial arts', 'Wars', 'Westerns'],
    fr: ['Arts martiaux', 'Aventures'],
    ar: ['قتال', 'حروب'],
    genres: ['action', 'war', 'western'],
  },
  comedy: {
    en: ['Comedies', 'Sitcom', 'Sitcoms'],
    fr: ['Comique', 'Comiques'],
    ar: ['كوميديات'],
    genres: ['comedy'],
  },
  drama: {
    en: ['Dramas', 'Romances', 'Biopic', 'Biopics', 'Telenovelas', 'Soap operas'],
    fr: ['Drames', 'Historiques', 'Dramatique', 'Feuilletons'],
    ar: ['درامي', 'اجتماعي'],
    genres: ['drama', 'romance', 'history'],
  },
  crime: {
    en: ['Thrillers', 'Detective', 'Mysteries'],
    fr: ['Policiers', 'Policière', 'Polar', 'Polars', 'Enquêtes'],
    ar: ['بوليسي', 'جرائم'],
    genres: ['crime', 'thriller'],
  },
  horror: { en: ['Scary'], fr: [], ar: ['مرعب'], genres: ['horror'] },
  'science-fiction': {
    en: ['Superheroes', 'Super heroes'],
    fr: ['Super-héros'],
    ar: [],
    genres: ['science-fiction', 'fantasy'],
  },
  kids: KIDS,
  documentary: DOCUMENTARY,
  platform: PLATFORM,
  religion: RELIGION,
} as const satisfies Readonly<Record<string, ThemeRule>>;

/** They join two words, or say "all of them". */
const LINKS = [
  'and',
  'the',
  'of',
  'all',
  'et',
  'de',
  'des',
  'du',
  'les',
  'tous',
  'toutes',
  'و',
  'كل',
];
/**
 * They say nothing of any list: its packaging, its quality, its sound, that it isn't from here; and "not"
 * in Arabic. `HEVC`, `Multi` and the like are `MATCH_RULES`'.
 */
const PACKAGING = [
  ...['VIP', 'RAW', 'LQ', 'FPS', 'Dolby', 'Dolby Vision', 'Audio', 'Multilanguage', 'Multilingue'],
  ...['Multilangue', 'Multiaudio', 'Multisubs'],
  ...['Network', 'Package', 'Bouquet', 'باقة', 'باقات', 'Sat', 'Cable', 'Delay', 'Web', 'SRS'],
  ...['Foreign', 'Étranger', 'Étrangers', 'Étrangères', 'أجنبي', 'غير'],
];
/** The marks of 4K that `MATCH_RULES` hasn't: a theme for films, and nothing elsewhere. */
const ULTRA_HD = ['Ultra HD', '3840p'];
const ULTRA_HD_AR = ['فائق الوضوح'];

export const THEME_RULES: ThemeRules = {
  dataVersion: THEME_RULES_VERSION,
  themes: {
    live: {
      general: {
        en: ['General', 'Entertainment', 'Variety', 'Local', 'National'],
        fr: ['Généraliste', 'Généralistes', 'Divertissement', 'Régionales'],
        ar: ['عام', 'منوعات', 'منوع', 'ترفيه', 'فضائيات'],
      },
      news: {
        en: ['News', 'Business'],
        fr: ['Info', 'Infos', 'Information', 'Actualité', 'Actualités'],
        ar: ['أخبار', 'إخباري'],
      },
      sport: {
        en: [
          ...SPORT.en,
          ...['League', 'Liga', 'Serie A', 'Champions', 'Formula', 'Fight', 'Fights'],
          ...['Martial arts', 'beIN', 'SSC', 'Al Kass', 'Viaplay'],
        ],
        fr: [...SPORT.fr, 'Ligue', 'Arts martiaux'],
        // The second is Al Kass, and any cup.
        ar: [...SPORT.ar, 'بي إن', 'كأس'],
      },
      cinema: {
        en: ['Cinema', 'Movie', 'Movies', 'Film', 'Films', 'Series'],
        fr: ['Série', 'Fiction'],
        ar: ['سينما', 'أفلام', 'مسلسلات'],
        genres: [
          'action',
          'comedy',
          'crime',
          'drama',
          'fantasy',
          'horror',
          'romance',
          'science-fiction',
          'thriller',
          'war',
          'western',
        ],
      },
      kids: KIDS,
      documentary: { ...DOCUMENTARY, genres: ['documentary', 'history'] },
      music: {
        en: ['Radio', 'Radios', 'Concerts'],
        fr: ['Musiques', 'Clips'],
        ar: ['أغاني', 'طرب', 'راديو', 'إذاعات'],
        genres: ['music'],
      },
      religion: RELIGION,
      events: {
        en: ['Event', 'Events', 'PPV', 'Pay per view'],
        fr: ['Événement', 'Événements'],
        ar: ['أحداث', 'مناسبات'],
      },
    },
    movie: {
      ...STORIES,
      saga: {
        en: [
          ...['Saga', 'Sagas', 'Collection', 'Collections', 'Trilogy', 'Box set', 'Box sets'],
          ...['Classic', 'Classics', 'Christmas', 'Marvel', 'DC', 'James Bond'],
        ],
        fr: [
          ...['Intégrale', 'Intégrales', 'Trilogie', 'Coffret', 'Coffrets'],
          ...['Classique', 'Classiques', 'Noël'],
        ],
        ar: ['سلسلة', 'سلاسل', 'كلاسيك', 'كلاسيكي', 'كلاسيكيات', 'قديم'],
      },
      uhd: { en: ['4K', 'UHD', '2160p', ...ULTRA_HD], fr: [], ar: ULTRA_HD_AR },
      music: STAGE,
      sport: SPORT,
    },
    series: {
      ...STORIES,
      ramadan: { en: ['Ramadan'], fr: ['Ramadhan'], ar: ['رمضان'] },
      shows: {
        en: ['Shows', 'Show', 'Talk shows', 'Reality', 'Programs'],
        fr: ['Émission', 'Émissions', 'Télé-réalité', 'Jeux', 'Spectacles'],
        ar: ['برامج', 'برنامج', 'مسابقات', 'مسرحيات'],
        genres: ['music'],
      },
    },
  },
  neutral: {
    live: [
      ...[...PACKAGING, ...ULTRA_HD, ...ULTRA_HD_AR],
      ...['Live', 'TV', 'Channel', 'Channels', 'Chaîne', 'Chaînes', 'قنوات', 'قناة'],
      // A theme of films and series: a list of channels isn't looked for by it.
      ...[...PLATFORM.en, ...PLATFORM.fr, ...PLATFORM.ar, ...Object.values(PLATFORMS).flat()],
    ],
    movie: [
      ...[...PACKAGING, 'Series', 'Serie'],
      ...['VOD', 'Movie', 'Movies', 'Film', 'Films', 'Cinema', 'أفلام', 'فيلم', 'سينما'],
    ],
    series: [
      ...[...PACKAGING, ...ULTRA_HD, ...ULTRA_HD_AR],
      ...['TV', 'Series', 'Serie', 'TV shows', 'مسلسلات', 'مسلسل'],
    ],
  },
  foreign: [
    ...['Foreign', 'Asian', 'Asia', 'India', 'Hollywood', 'Bollywood', 'آسيا', 'الهند'],
    ...[
      'Étranger',
      'Étrangers',
      'Étrangère',
      'Étrangères',
      'Asiatique',
      'Asiatiques',
      'Asie',
      'Inde',
    ],
  ],
  arabicToo: ['عالمي', 'دولي', 'غربي', 'أمازيغي'],
  links: LINKS,
  neutralBeside: ['Box', 'Play', 'Plus', 'Office'],
  readsPlatforms: true,
  platforms: PLATFORMS,
  ordinary: [
    ...['Prime', 'Apple', 'Max', 'Paramount', 'Peacock', 'Shahid', 'شاهد', 'TOD', 'تود'],
    ...['Showtime', 'Discovery', 'Original', 'Originals', 'Originaux', 'Originales', 'أصلي'],
  ],
  yielding: {
    words: ['beIN', 'بي إن', 'Viaplay'],
    // In English a service's "shows" are often its series.
    besides: ['news', 'events', 'new', 'saga', 'uhd', 'shows', 'dubbed'],
  },
  // The codes are those of the language rules, version 2 (`CORE-18c`): version 1 reads fewer.
  countries: {
    ae: { codes: ['UAE', 'AE'], words: ['Emirates', 'UAE', 'Émirats', 'الإمارات', 'إماراتي'] },
    bh: { codes: ['BH', 'BHR'], words: ['Bahrain', 'Bahreïn', 'البحرين', 'بحريني'] },
    dz: { codes: ['DZ', 'ALG'], words: ['Algeria', 'Algérie', 'Algerian', 'الجزائر', 'جزائري'] },
    eg: { codes: ['EG', 'EGY'], words: ['Egypt', 'Égypte', 'Egyptian', 'مصر', 'مصري'] },
    iq: { codes: ['IQ', 'IRQ'], words: ['Iraq', 'Irak', 'Iraqi', 'العراق', 'عراقي'] },
    jo: { codes: ['JO', 'JOR'], words: ['Jordan', 'Jordanie', 'الأردن', 'أردني'] },
    kw: { codes: ['KW', 'KWT'], words: ['Kuwait', 'Koweït', 'الكويت', 'كويتي'] },
    lb: { codes: ['LB', 'LBN', 'LEB'], words: ['Lebanon', 'Liban', 'Lebanese', 'لبنان', 'لبناني'] },
    ly: { codes: ['LY', 'LBY'], words: ['Libya', 'Libye', 'ليبيا', 'ليبي'] },
    ma: { codes: ['MA', 'MAR', 'MOR'], words: ['Morocco', 'Maroc', 'Moroccan', 'المغرب', 'مغربي'] },
    mr: { codes: ['MRT'], words: ['Mauritania', 'Mauritanie', 'موريتانيا', 'موريتاني'] },
    om: { codes: ['OM', 'OMN'], words: ['Oman', 'عمان', 'عماني'] },
    ps: { codes: ['PS', 'PSE'], words: ['Palestine', 'فلسطين', 'فلسطيني'] },
    qa: { codes: ['QA', 'QAT'], words: ['Qatar', 'قطر', 'قطري'] },
    sa: { codes: ['KSA', 'SA', 'SAU'], words: ['Saudi', 'KSA', 'Saoudite', 'السعودية', 'سعودي'] },
    sd: { codes: ['SDN'], words: ['Sudan', 'Soudan', 'السودان', 'سوداني'] },
    sy: { codes: ['SY', 'SYR'], words: ['Syria', 'Syrie', 'Syrian', 'سوريا', 'سوري'] },
    tn: { codes: ['TN', 'TUN'], words: ['Tunisia', 'Tunisie', 'Tunisian', 'تونس', 'تونسي'] },
    ye: { codes: ['YE', 'YEM'], words: ['Yemen', 'اليمن', 'يمني'] },
    gulf: { codes: [], words: ['Gulf', 'Golfe', 'Khaleeji', 'خليج', 'خليجي'] },
  },
};
