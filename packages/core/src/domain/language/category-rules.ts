// What only a category's name is read by (CORE-18c; ADR-0019 §1, rules 2, 4 and 5): DATA, tuned in a
// data PR with fixture tests, never a real provider's category names (ADR-0001). It loads with the
// first category list, not with the app: a change costs the first download nothing. Each change
// raises `LANGUAGE_RULES_VERSION` (words.ts).
//
// In doubt a category stays "not sure", which shows it; a wrong guess would hide it. So these are
// left out:
// - BE, CH, CA, AF, AM (the Americas, or Armenia), CRB (the Caribbean: English, French, Spanish):
//   places that mix languages. A code beside one decides (`CA | FR | …`, `|BE-FR|`);
// - SP: Spain, but sport as often. SW (Sweden or Switzerland?), SU (Sudan?), ME, CL and Georgia
//   (also a state of the USA), GEO, PAL, EST: short for something else as often;
// - Flandre, in French: also in France. The Arabic name of Somalia: its channels speak both;
// - MULTI before a code: such a list has more than that one language. MULTISUB, MULTI-SUBS too.
import type { CategoryNameRules } from './types.ts';

/** A long list, written several to a line. */
const listed = (...lines: readonly string[]): readonly string[] => lines.join(', ').split(', ');

export const CATEGORY_NAME_RULES: CategoryNameRules = {
  markers: {
    'dub-ar': [
      'DUB AR',
      'DUBBED AR',
      'AR DUBBED',
      'Dub Arabic',
      'Dubbed Arabic',
      'Dubbed in Arabic',
    ],
  },
  // With "and" joined to it too: `مترجمة وغير مترجمة`. The last two say several languages (`several`), as
  // MULTISUBS does, though words.ts has them as markers for the titles.
  notMarkers: {
    sub: ['غير مترجم', 'وغير مترجم', 'MULTI-SUBS', 'MULTISUB'],
    'dub-ar': ['غير مدبلج', 'وغير مدبلج'],
  },
  // Pipes and colons in other shapes, bullets, guillemets, closing brackets; arrows, boxes, stars
  // and other shapes (U+2190 to U+2BFF, without the minus sign); emoji.
  separators:
    '|:\u00A6\uFF5C\uFF1A\u2022\u2023\u2043\u25E6\u00AB\u00BB\u2039\u203A<>=*#~_)\\]}\u3011' +
    '\u2190-\u2211\u2213-\u2BFF\uD83C-\uD83E\uDC00-\uDFFF',
  // The dashes, the minus sign, the middle dots, the hyphen.
  dashes: '\u2010-\u2015\u2212\u00B7\u2027-',
  leads: {
    kinds: {
      live: ['LIVE', 'LIVE TV', 'TV'],
      movie: ['VOD', 'MOVIE', 'MOVIES', 'FILM', 'FILMS'],
      series: ['SRS', 'SERIES', 'SERIE', 'TV SERIES', 'TV SHOWS'],
    },
    regions: ['EU', 'EUROPE'],
    others: listed(
      'PPV, 24/7, NEW, KIDS, SP, SPT, SPORT, SPORTS',
      'AF, AFR, AFRICA, AM, AP, BE, BEL, CH, SUI, CA, CAN, CRB, LU, SW',
    ),
    elsewhere: ['AS', 'ASIA'],
  },
  qualities: listed('VIP, SD, LQ, HD, FHD, UHD, 4K, 8K, 3D, FPS, HEVC, H265, RAW'),
  // Codes; the names of the country, in English, French and Arabic, then as it writes them; words.
  places: {
    fr: [
      'FR FRA FRE; France, فرنسا; French, Français, Française, Françaises, Francophone, VF, VFF, فرنسي',
      'RE',
      'QC; Québec; Québécois, Québécoise, Québécoises',
      '; Wallonia, Wallonie; Wallon, Wallonne',
    ],
    ar: [
      'AR ARA ARB ARAB; ; Arabic, Arab, Arabe, Arabes, عربي',
      'TN TUN; Tunisia, Tunisie, تونس; Tunisian, تونسي',
      'DZ ALG; Algeria, Algérie, الجزائر; Algerian, جزائري',
      'MA MAR MOR; Morocco, Maroc, المغرب; Moroccan, مغربي',
      '; Maghreb',
      'EG EGY; Egypt, Égypte, مصر; Egyptian, مصري',
      'KSA SA SAU; Saudi, KSA, Saudi Arabia, Saoudite, Arabie Saoudite, السعودية',
      'UAE AE; Emirates, UAE, Émirats, الإمارات',
      'QA QAT; Qatar, قطر',
      'KW KWT; Kuwait, Koweït, الكويت',
      'BH BHR; Bahrain, Bahreïn, البحرين',
      'OM OMN; Oman, عمان',
      'YE YEM; Yemen, اليمن',
      'IQ IRQ; Iraq, Irak, العراق; Iraqi, عراقي',
      'SY SYR; Syria, Syrie, سوريا; Syrian, سوري',
      'LB LBN LEB; Lebanon, Liban, لبنان; Lebanese, لبناني',
      'JO JOR; Jordan, Jordanie, الأردن',
      'PS PSE; Palestine, فلسطين',
      'LY LBY; Libya, Libye, ليبيا',
      'SDN; Sudan, Soudan, السودان',
      'MRT; Mauritania, Mauritanie, موريتانيا',
      'GULF; ; Khaleeji, خليجي',
    ],
    en: [
      'EN ENG; ; English, Anglais, Anglaise, إنجليزي, إنكليزي',
      'UK GB GBR; UK, United Kingdom, Britain, England, Royaume-Uni, Angleterre, المملكة المتحدة, بريطانيا, إنجلترا',
      'US USA; USA, United States, États-Unis, الولايات المتحدة',
      'IE IRL; Ireland, Irlande, أيرلندا',
      'SCO; Scotland, Écosse',
      '; Wales',
      'AU AUS; Australia, Australie, أستراليا',
      'NZ; New Zealand, Nouvelle-Zélande',
    ],
    other: [
      'DE GER DEU; Germany, Allemagne, ألمانيا, Deutschland; German, Deutsch, Allemand, ألماني',
      'AT AUT; Austria, Autriche, النمسا, Österreich',
      'NL NED NLD; Netherlands, Holland, Pays-Bas, Hollande, هولندا, Nederland; Dutch',
      '; Flanders, Vlaanderen; Flemish, Vlaams, Vlaamse, Flamand, Flamande',
      'IT ITA; Italy, Italie, إيطاليا, Italia; Italian, Italiano, Italien, إيطالي',
      'ES ESP SPA; Spain, Espagne, إسبانيا, España; Spanish, Español, Espagnol, إسباني',
      'PT POR PRT; Portugal, البرتغال; Portuguese, Português, برتغالي',
      'BR BRA; Brazil, Brésil, البرازيل, Brasil',
      'LAT LATAM LATIN LA; ; Latino',
      'MX MEX; Mexico, Mexique, المكسيك',
      'ARG; Argentina, Argentine, الأرجنتين',
      'COL; Colombia, Colombie, كولومبيا',
      'CHL; Chile',
      '; Peru, Pérou',
      'VEN; Venezuela',
      '; Ecuador, Équateur',
      '; Bolivia, Bolivie',
      'URU; Uruguay',
      '; Paraguay',
      '; Cuba',
      'SE SWE; Sweden, Suède, السويد, Sverige; Swedish',
      'NO NOR; Norway, Norvège, النرويج, Norge; Norwegian',
      'DK DNK DEN; Denmark, Danemark, الدنمارك, Danmark; Danish',
      'FI FIN; Finland, Finlande, فنلندا, Suomi; Finnish',
      'ISL IS; Iceland, Islande',
      'NORDIC SCA; Scandinavia, Scandinavie',
      'PL POL; Poland, Pologne, بولندا, Polska; Polish',
      'CZ CZE; Czech, Czechia, Czech Republic, Tchéquie, التشيك, Česko',
      'SK SVK; Slovakia, Slovaquie, سلوفاكيا, Slovensko; Slovak',
      'HU HUN; Hungary, Hongrie, المجر, Magyarország; Hungarian',
      'RO ROU; Romania, Roumanie, رومانيا; Romanian',
      'BG BGR BUL; Bulgaria, Bulgarie, بلغاريا, България; Bulgarian',
      'GR GRE GRC; Greece, Grèce, اليونان, Hellas; Greek',
      'CY CYP; Cyprus, Chypre, قبرص',
      'ALB AL; Albania, Albanie, ألبانيا, Shqipëri, Shqipëria; Albanian',
      'KOS RKS XK; Kosovo, Kosova',
      'EXYU EX-YU YU; Ex-Yu, ExYu, Yugoslavia, Yougoslavie',
      'BALKAN; Balkan, Balkans',
      'CRO HR HRV; Croatia, Croatie, كرواتيا, Hrvatska; Croatian',
      'SLO SVN; Slovenia, Slovénie, سلوفينيا, Slovenija',
      'SRB RS; Serbia, Serbie, صربيا, Srbija; Serbian',
      'BIH BOS; Bosnia, Bosnie, البوسنة, Bosna; Bosnian',
      'MNE; Montenegro, Crna Gora',
      'MK MKD; Macedonia, Macédoine, مقدونيا, Makedonija',
      'RU RUS; Russia, Russie, روسيا, Россия; Russian, روسي',
      'UA UKR; Ukraine, أوكرانيا, Україна; Ukrainian',
      'BLR; Belarus, Biélorussie',
      'LT LTU; Lithuania, Lituanie',
      'LV LVA; Latvia, Lettonie',
      'EE; Estonia, Estonie',
      'GE',
      'ARM; Armenia, Arménie, أرمينيا; Armenian',
      'AZ AZE; Azerbaijan, Azerbaïdjan, أذربيجان, Azərbaycan',
      'KZ KAZ; Kazakhstan',
      'UZ UZB; Uzbekistan, Ouzbékistan',
      'TR TUR TURK; Turkey, Turquie, تركيا, Türkiye; Turkish, Türk, Türkçe, Turc, تركي',
      'KUR KRD KURD KU; Kurdistan, كردستان; Kurdish, كردي',
      'IL ISR; Israel, إسرائيل',
      'IR IRN; Iran, إيران; Iranian, Persian, Farsi, فارسي, إيراني',
      'AFG; Afghanistan, أفغانستان',
      'PK PAK; Pakistan, باكستان; Pakistani, باكستاني',
      'IN IND HIN; India, Inde, الهند; Indian, Hindi, هندي',
      '; ; Punjabi',
      '; ; Urdu',
      '; ; Tamil',
      '; ; Telugu',
      '; ; Malayalam',
      'BD BGD BANGLA; Bangladesh, بنغلاديش; Bengali',
      'LK; Sri Lanka',
      'NP; Nepal',
      'CN CHN CHI; China, Chine, الصين; Chinese, صيني',
      'TW; Taiwan',
      'HK; Hong Kong',
      'JP JPN JAP; Japan, Japon, اليابان; Japanese, ياباني',
      'KR KOR; Korea, Corée, كوريا; Korean, كوري',
      'TH THA; Thailand, Thaïlande, تايلاند; Thai',
      'VN VNM VIET; Vietnam, فيتنام; Vietnamese',
      'PH PHL PINOY; Philippines, الفلبين; Filipino',
      'IDN INDO ID; Indonesia, Indonésie, إندونيسيا; Indonesian',
      'MYS; Malaysia, Malaisie, ماليزيا',
      'SG; Singapore, Singapour',
      'SO SOM; Somalia, Somalie; Somali',
    ],
  },
  // Not here: words of English, French, Spanish or German (IT, US, IN, NO, AT, DE, ES, SE, MA, RE,
  // AU, OM, AL, IL, MAR, SPA, BRA, DEN; FI is "in" in Arabic), and what is short for something else
  // (PL, the Premier League; CN, a children's channel; IQ, AZ, SK, SLO, MK, GE, HR, RS, MX, COL).
  besideSpace: listed(
    'FR, FRA, FRE, AR, ARA, ARB, ARAB, ENG, TN, TUN, DZ, EG, EGY, KSA, SAU, UAE, QA, QAT, KW',
    'KWT, BHR, IRQ, SY, SYR, LB, LBN, JOR, UK, GBR, USA, IRL',
    'GER, DEU, ITA, ESP, PT, PRT, BR, LAT, LATAM, NL, NLD, DK, SWE, POL, RU, RUS, UA, UKR, TR, TUR',
    'TURK, GR, GRC, CYP, RO, ROU, HU, HUN, CZ, CZE, SVK, BG, BGR, ALB, EXYU, CRO, HRV, SRB, BIH',
    'KURD, IND, PK, PAK, IR, IRN, AFG, KR, KOR, JP, JPN, CHN, TH, THA, PH, IDN',
  ),
  beforeLowerCase: ['EN', 'DE'],
  afterLowerCase: ['EN', 'DE', 'ES', 'IT', 'US', 'SE'],
  several: listed(
    'MULTI, MULTILANG, MULTILANGUE, MULTILINGUAL, MULTILINGUE, MULTIAUDIO, MULTISUB, MULTISUBS',
    'DUAL, BILINGUAL',
  ),
  // PL is also the Premier League, CN a children's channel. `PL | SPORTS` is Poland's.
  doubtful: {
    PL: listed('SP, SPT, SPORT, SPORTS, Football, Foot, Soccer, رياضة, كرة'),
    CN: listed('KIDS, Kid, Children, Cartoon, Cartoons, Enfants, Jeunesse, أطفال, كرتون'),
  },
  onlyFirst: ['ID', 'IS', 'KU', 'LA', 'SCA', 'SO'],
  articles: ['ES', 'EN'],
  subjects: {
    fr: ['Québec', 'Wallonia', 'Wallonie'],
    other: ['Flanders', 'Vlaanderen', 'Kinderen'],
  },
  ramadan: listed('Ramadan, Ramadhan, Ramadane, رمضان'),
  readsScript: true,
  notArabic: listed(
    // Foreign, international, Western; of the continents; of the United States, of Britain, of Europe.
    'أجنبي, أجانب, عالمي, دولي, غربي, أوروبي, أوربي, آسيوي, أسيوي, أفريقي, إفريقي, لاتيني',
    'أمريكي, أميركي, بريطاني, كندي, أسترالي, هوليوود, هوليود, بوليوود, بوليود',
    // Their languages or their peoples.
    'مكسيكي, برازيلي, أرجنتيني, كولومبي, يوناني, سويدي, نرويجي, دنماركي, فنلندي, هولندي, بلجيكي',
    'بولندي, روماني, بلغاري, صربي, كرواتي, بوسني, ألباني, أوكراني, أرمني, أذري, أفغاني, أوردو',
    'بنغالي, تاميلي, تايلندي, فيتنامي, فلبيني, إندونيسي, ماليزي, أمازيغي',
  ),
};
