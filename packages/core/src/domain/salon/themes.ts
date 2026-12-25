// The words that providers write a list's theme in, v1 (US-72; ADR-0024 §3). DATA, tuned as the other
// rules are: in a data pull request with tests, bumping `dataVersion`. Plain words in English, French
// and Arabic, and nothing else: no real category, no channel, no service, no brand (ADR-0001). The
// real names say what is missing: the orchestrator counts it on the laptop (OD-29 item 4).
//
// How to write a word: as a person does, in the form without its article and in the masculine for
// Arabic (`رياضي` reads `الرياضية` too: classify.ts does it for the languages); singular and plural are
// two words, and an accent changes nothing (`Comedies` is there once). A phrase reads its words in a
// row, the longest first. Genres are `GENRE_RULES`', quality marks `MATCH_RULES`': neither is copied.
//
// Left out on purpose: an English word as a sign of an English film (every provider writes in
// English); names of services and networks; "24/7", "VIP" and the like, which say how a list is sold.
import type { ThemeRule, ThemeRules } from './types.ts';
import { THEME_RULES_VERSION } from './version.ts';

const NEW: ThemeRule = {
  en: ['New', 'New releases', 'Latest', 'Recent', 'Recently added', 'Just added'],
  fr: ['Nouveauté', 'Nouveautés', 'Nouveau', 'Nouveaux', 'Récents', 'Derniers ajouts'],
  ar: ['جديد', 'أحدث', 'حديث', 'مضاف حديثا'],
};
const SPORT: ThemeRule = {
  en: ['Sport', 'Sports', 'Football', 'Soccer', 'Basketball', 'Tennis', 'Boxing', 'Racing', 'Golf'],
  fr: ['Sportif', 'Sportifs', 'Foot', 'Boxe', 'Cyclisme'],
  ar: ['رياضة', 'رياضي', 'كرة القدم', 'كرة', 'مباريات'],
};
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
  fr: ['Spectacle', 'Spectacles', 'Humoristes'],
  ar: ['حفلات', 'مسرحيات', 'مسرحي'],
  genres: ['music'],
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
      sport: SPORT,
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
        en: ['Saga', 'Sagas', 'Collection', 'Collections', 'Trilogy', 'Box set', 'Box sets'],
        fr: ['Intégrale', 'Intégrales', 'Trilogie', 'Coffret', 'Coffrets'],
        ar: ['سلسلة', 'سلاسل'],
      },
      uhd: { en: ['4K', 'UHD', 'Ultra HD', '2160p'], fr: [], ar: [] },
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
    live: [...LINKS, 'Live', 'TV', 'Channel', 'Channels', 'Chaîne', 'Chaînes', 'قنوات', 'قناة'],
    movie: [
      ...LINKS,
      'VOD',
      'Movie',
      'Movies',
      'Film',
      'Films',
      'Cinema',
      'أفلام',
      'فيلم',
      'سينما',
    ],
    series: [...LINKS, 'TV', 'Series', 'Serie', 'TV shows', 'مسلسلات', 'مسلسل'],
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
