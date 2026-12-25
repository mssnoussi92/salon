// The rules as version 1 had them, for the tests that compare (CORE-18c): the shared words, the
// countries it knew, and nothing else of category-rules.ts. Test files only.
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import type { CategoryNameRules, ContentLanguageRules } from './types.ts';

export const NO_CATEGORY_RULES: CategoryNameRules = {
  markers: {},
  notMarkers: {},
  separators: '|',
  dashes: '-',
  leads: { kinds: { live: [], movie: [], series: [] }, regions: [], others: [], elsewhere: [] },
  qualities: [],
  places: {},
  besideSpace: [],
  beforeLowerCase: [],
  afterLowerCase: [],
  several: [],
  doubtful: {},
  onlyFirst: [],
  articles: [],
  subjects: {},
  ramadan: [],
  readsScript: false,
  notArabic: [],
};

export const RULES_V1: ContentLanguageRules = {
  ...CONTENT_LANGUAGE_RULES,
  dataVersion: 1,
  categories: {
    ...NO_CATEGORY_RULES,
    places: {
      fr: ['; France, فرنسا'],
      ar: [
        '; Tunisia, Tunisie, تونس, Algeria, Algérie, الجزائر, Morocco, Maroc, المغرب, Egypt, Égypte, مصر',
        '; Saudi, KSA, السعودية, Emirates, UAE, الإمارات, Qatar, قطر, Kuwait, الكويت, Lebanon, Liban, لبنان',
        '; Syria, Syrie, سوريا, Iraq, Irak, العراق, Jordan, Jordanie, الأردن, Palestine, فلسطين',
        '; Libya, Libye, ليبيا, Sudan, Soudan, السودان, Oman, عمان, Bahrain, البحرين, Yemen, اليمن',
        '; Mauritania, Mauritanie, موريتانيا',
      ],
      en: ['; UK, United Kingdom, England, Britain, Ireland, USA, United States, Australia'],
      other: [
        '; Germany, Deutschland, Allemagne, ألمانيا, Turkey, Türkiye, Turquie, تركيا, Italy, Italia, Italie',
        '; إيطاليا, Spain, España, Espagne, إسبانيا, Portugal, البرتغال, Brazil, Brasil, Netherlands, Holland',
        '; Poland, Russia, روسيا, Greece, Albania, Romania, India, الهند, Pakistan, Iran, إيران, Korea, كوريا',
        '; Japan, اليابان, China, الصين, Sweden, Norway, Denmark, Finland',
      ],
    },
  },
};
