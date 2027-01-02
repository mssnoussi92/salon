// Where the titles of a list were made, by its name (US-74; ADR-0024 §1.1, "The fallback";
// docs/briefs/CMP-08.md K9). Names of languages, countries and themes only, never a real list's.
import { describe, expect, it } from 'vitest';
import type { LangTag } from '../catalogue.ts';
import { classifyCategory, CONTENT_LANGUAGE_RULES } from '../language/index.ts';
import { LIST_PLACES, mayHold, originAmong, originOfList } from './list-origin.ts';
import { originOf } from './origins.ts';

/** `ar: egypt`; empty when the name says nothing. */
const said = (name: string, kind: 'movie' | 'series' = 'movie'): string => {
  const { groups, places } = originOfList(name, kind);
  return [groups.join(' '), places.join(' ')].filter((text) => text !== '').join(': ');
};
/** The same names, each with what it says: to compare with what it should. */
const read = (names: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.keys(names).map((name) => [name, said(name)]));

describe('a list (K9)', () => {
  it('says Arabic, French and English as its language tags do', () => {
    const names = {
      'AR | ACTION': 'ar',
      'FR | ACTION': 'fr',
      'EN | ACTION': 'en',
      'MULTI | FR | EN': 'fr en',
      'DE | ACTION': 'other',
      ACTION: '',
    };
    expect(read(names)).toEqual(names);
    expect(said('Ramadan 2026', 'series')).toBe('ar');
  });

  it('says Turkish, Asian, Indian and Spanish, whatever language one watches it in', () => {
    const names = {
      'TR | ACTION': 'turkish',
      'AR | Turkish': 'turkish',
      'FR | Turkish': 'turkish',
      'مسلسلات تركية': 'turkish',
      'مسلسلات كورية': 'asian',
      'AS | Drama': 'asian',
      'EN | Anime': 'asian',
      'AR | Bollywood': 'indian',
      'أفلام هندية': 'indian',
      'FR | Latino': 'spanish',
      'FR | Italian': 'other',
      'AR | هوليوود': 'en',
    };
    expect(read(names)).toEqual(names);
  });

  it('says by a country where its films are from, and which Arab one', () => {
    const names = {
      'Films Egypt': 'ar: egypt',
      'AR | أفلام مصرية': 'ar: egypt',
      'TN | ACTION': 'ar: tunisia',
      'أفلام خليجية': 'ar: gulf',
      'KSA | ACTION': 'ar: gulf',
      'مسلسلات سورية ولبنانية': 'ar: levant',
      'MA | ACTION': 'ar: elsewhere',
      'Films USA': 'en',
      'Films France': 'fr',
      'AR | Korea': 'asian',
    };
    expect(read(names)).toEqual(names);
  });

  it('says more by a language in a word than by its code', () => {
    const names = {
      'AR | English Movies': 'en',
      'AR | أفلام فرنسية': 'fr',
      'FR | Films Anglais': 'en',
      'FR | Films Arabes': 'ar',
      'EN | Arabic Movies': 'ar',
      'Arabic | Turkish': 'turkish',
      'FR | Turkish Dubbed in French': 'turkish',
      'FR | VF': 'fr',
    };
    expect(read(names)).toEqual(names);
  });

  it('is never Arabic when it is subtitled, dubbed or foreign (OD-34), nor French with subtitles', () => {
    const names = {
      'AR | Subtitled': '',
      'AR | Subtitle': '',
      'AR | MULTISUBS': '',
      'أفلام مترجمة': '',
      'أفلام مدبلجة': '',
      'أفلام مترجمة ومدبلجة': '',
      'AR | DUB AR': '',
      'AR | مدبلج وغير مدبلج': '',
      'AR | مدبلج مصري': '',
      'AR | Foreign': '',
      'أفلام أجنبية': '',
      'FR | VOSTFR': '',
      'FR | Doublé': '',
      'EN | DUBBED': '',
      'FR | Arabic Dubbed': 'fr',
      'EN | Arabic Sub': 'en',
      'AR | Hollywood Dubbed': 'en',
      'مسلسلات تركية مدبلجة': 'turkish',
      // Their contrary.
      'AR | Not Dubbed': 'ar',
      'AR | أفلام غير مدبلجة': 'ar',
    };
    expect(read(names)).toEqual(names);
  });

  const ARABIC = ['AR', 'Arabic', 'Arabe', 'عربي'];
  const MARKERS = [
    ...['Dub', 'Dubbed', 'KIDS DUBBED', 'Dubbed Movies', 'Doublé', 'DOUBLES', 'Doublées'],
    ...['DOUBLAGE', 'Films Doublés', 'مدبلج', 'مدبلجة', 'المدبلجة', 'دبلجة', 'أفلام مدبلجة'],
    ...['Sub', 'Subtitle', 'Subtitled', 'Subtitles', 'Sous-titré', 'SOUS TITRES', 'Sous-titrées'],
    ...['VOSTAR', 'Soustitré', 'SOUSTITRES', 'Soustitrées', 'Soustitrage'],
    ...['مترجم', 'مترجمة', 'ترجمة', 'ترجمات', 'الترجمات', 'دوبلاج', 'دوبلة', 'الدوبلة', 'دوبله'],
  ];
  const between = (sign: string) => (one: string, two: string) => `${one}${sign}${two}`;
  const WRITTEN: readonly (readonly [string, (one: string, two: string) => string])[] = [
    ...[' ', ' | ', '|', ' : ', ': ', ' - ', '-', ' – ', ' • ', ' ★ ', ' » ', ' / '].map(
      (sign) => [sign, between(sign)] as const,
    ),
    ['[one] two', (one, two) => `[${one}] ${two}`],
    ['one [two]', (one, two) => `${one} [${two}]`],
    ['(one) two', (one, two) => `(${one}) ${two}`],
    ['one (two)', (one, two) => `${one} (${two})`],
    ['|one| two', (one, two) => `|${one}| ${two}`],
  ];
  it.each(WRITTEN)('is never Arabic when it is dubbed or subtitled, with “%s”', (_, write) => {
    const names = ARABIC.flatMap((language) =>
      MARKERS.flatMap((marker) => [write(language, marker), write(marker, language)]),
    );
    expect(names.filter((name) => said(name) !== '')).toEqual([]);
    // And no other list of the title makes it so.
    const withAnother = names.filter((name) => {
      const lists = [name, 'AR | Egyptian'].map((one) => originOfList(one, 'movie'));
      return originAmong(lists, ['ar']).groups.length > 0;
    });
    expect(withAnother).toEqual([]);
  });

  /** Without the word for "dubbed" or "subtitled" each of these gives its group. */
  const countriesIn = (names: object) =>
    Object.keys(names).flatMap((name) => /^[A-Za-z]+(?= \|)/.exec(name) ?? []);

  it('isn’t of the language that it is dubbed into, in that language’s own word for it', () => {
    const names = {
      'TR | Dublaj': '',
      'TR | DUBLAJ 2026': '',
      'TR | Türkçe Dublaj': '',
      'Türkçe Dublajlı Filmler': '',
      'DUBLAJLI | TR': '',
      'Spain | Dobladas': '',
      'LAT | Películas dobladas': '',
      'GERMANY | Synchronisiert': '',
      'Italy | Doppiato': '',
      'PT | Dublado': '',
      'BR | DUBLADOS': '',
      'RO | Dublate': '',
      'Albania | Dubluar': '',
      'CZ | Dabing': '',
      'HU | Szinkronos': '',
      'SERBIA | Sinhronizovano': '',
      'Sweden | Dubbade': '',
      'RU | Дубляж': '',
      'GR | ΜΕΤΑΓΛΩΤΤΙΣΜΕΝΑ': '',
      'IR | دوبله فارسی': '',
      'IR | فیلم دوبله شده': '',
      'Israel | מדובבים': '',
      // The people still says where they were made.
      'TR | Korean Dublaj': 'asian',
      'TR | Hollywood Dublaj': 'en',
      'GERMANY | Turkish Synchronisiert': 'turkish',
      // Dubbed into another language: Turkish series for those who hear Arabic or French.
      'AR | Turkish Dubbed': 'turkish',
      'AR | Italian Dubbing': 'other',
      'TR | Doublé': 'turkish',
      // The same word as in Persian, once its last letter is plain.
      'AR | Italian دوبلة': 'other',
      'AR | مسلسلات تركية دوبلة': 'turkish',
      'AR | دوبلة مصرية': '',
      // "Other" is many languages: dubbed into one of them, it may be of another.
      'GERMANY | Italian Synchronisiert': 'other',
    };
    expect(read(names)).toEqual(names);
    expect(countriesIn(names).filter((name) => said(name) === '')).toEqual(['DUBLAJLI']);
    const lists = ['TR | Dublaj', 'TR | ACTION'].map((name) => originOfList(name, 'movie'));
    expect(originAmong(lists, ['other']).groups).toEqual([]);
  });

  it('isn’t of the language that it has subtitles in, in that language’s own word for it', () => {
    const names = {
      'TR | Altyazılı': '',
      'TR | ALTYAZILI FILMLER': '',
      'TR | Türkçe Altyazı': '',
      'TR | Alt Yazılı': '',
      'TR | Alt Yazı': '',
      // Capitals without their dots, and a keyboard without the dotless one.
      'TR | ALTYAZI': '',
      'TR | Altyazili': '',
      'TR | ALT YAZI': '',
      'TR | ALT YAZILI': '',
      'AR | Altyazılı': '',
      'FR | Altyazılı': '',
      'Spain | Subtituladas': '',
      'LAT | Películas con subtítulos': '',
      'Spain | VOSE': '',
      'GERMANY | Untertitel': '',
      'GERMANY | OmU': '',
      'NL | Ondertiteld': '',
      'Italy | Sottotitolati': '',
      'PT | Legendado': '',
      'RO | Subtitrate': '',
      'Albania | Filma me titra': '',
      'Poland | Z napisami': '',
      'CZ | S titulky': '',
      'HU | Feliratos': '',
      'SERBIA | Titlovano': '',
      'Croatia | Filmovi s prijevodom': '',
      'Sweden | Textade': '',
      'RU | С субтитрами': '',
      'GR | ΥΠΟΤΙΤΛΙΣΜΕΝΑ': '',
      'IR | زیرنویس فارسی': '',
      'Israel | כתוביות': '',
      // The people still says where they were made.
      'TR | Korean Altyazılı': 'asian',
      'AR | Turkish Subtitled': 'turkish',
      'GERMANY | Korean Untertitel': 'asian',
      // "Other" is many languages: with subtitles in one of them, it may be of another.
      'GERMANY | Italian OmU': 'other',
      'NL | Italian Ondertiteld': 'other',
      'Italian Napisy': 'other',
      // One people is like another here, the subtitles' own too.
      'Poland | Polish Napisy': 'other',
      // Of one that says no language, nothing says who reads it.
      'TR | Subtitled': 'turkish',
    };
    expect(read(names)).toEqual(names);
    expect(countriesIn(names).filter((name) => said(name) === '')).toEqual([]);
    // Another list of the title doesn't bring it back.
    const lists = ['TR | Altyazılı', 'TR | ACTION'].map((name) => originOfList(name, 'movie'));
    expect(originAmong(lists, ['other']).groups).toEqual([]);
  });

  // Each in every form: with the accents and without, and in capitals.
  const PEOPLES: Readonly<Record<string, string>> = {
    turkish: 'Turc Turcs Turque Turques Turkish تركي تركية التركية تركيين أتراك وتركية',
    asian:
      'Asiatiques Asian آسيوية Coréen Coréens Coréenne Coréennes Korean كوري كورية كوريين ' +
      'Japonais Japonaise Japonaises Japanese يابانية Chinois Chinoises Chinese صينية ' +
      'Thaïlandais Thaïlandaises Thai تايلندية Vietnamiennes Vietnamese فيتنامية ' +
      'Philippins Filipino فلبينية Indonésiennes Indonesian إندونيسية Malaisiens ماليزية',
    indian:
      'Indien Indiens Indienne Indiennes Indian هندي هندية Hindi Pakistanais Pakistanaises ' +
      'Pakistani باكستانية Bangladaises Bengali بنغالية Tamoules Tamil تاميلية Népalaises',
    spanish:
      'Espagnol Espagnols Espagnole Espagnoles Spanish إسباني إسبانية Mexicain Mexicains ' +
      'Mexicaine Mexicaines Mexican مكسيكية Argentins Argentines أرجنتينية Colombiennes ' +
      'Colombian كولومبية Latino Latinos Latines لاتينية Latino-Américaines Chiliens Cubaines',
    en:
      'Américain Américains Américaine Américaines American أمريكية أميركي Britanniques British ' +
      'بريطانية Anglaises English إنجليزية Irlandais Irish Écossaises Scottish Australiennes ' +
      'أسترالية Néo-Zélandais',
    fr: 'Français Française Françaises French فرنسي فرنسية Francophones',
    other:
      'Allemand Allemands Allemande Allemandes German ألمانية Italiens Italiennes Italian إيطالية ' +
      'Portugaises Portuguese برتغالية Brésiliens Brésiliennes Brazilian برازيلية Russes Russian ' +
      'روسية Polonaises Polish بولندية Grecs Grecques Greek يونانية Suédoises Swedish سويدية ' +
      'Danoises Danish دنماركية Néerlandaises Dutch هولندية Iraniennes Iranian إيرانية Persans ' +
      'Kurdes Kurdish كردية Afghanes أفغانية Roumaines Serbes Arméniens أرمنية',
    'ar: egypt': 'Égyptien Égyptiens Égyptienne Égyptiennes Egyptian مصري مصرية المصرية مصريين',
    'ar: tunisia': 'Tunisien Tunisiens Tunisienne Tunisiennes Tunisian تونسي تونسية',
    'ar: gulf':
      'Khaliji Khaleeji Golfe Gulf خليجي خليجية Saoudien Saoudiens Saoudienne Saoudiennes Saudi ' +
      'سعودية Émiratis Émiriennes Emirati إماراتية Qataris Qatari قطرية Koweïtiens Koweïtiennes ' +
      'Kuwaiti كويتية Bahreïnis Bahraini بحرينية Omanaises Omani عمانية',
    'ar: levant':
      'Syrien Syriens Syrienne Syriennes Syrian سوري سورية Libanais Libanaise Libanaises Lebanese ' +
      'لبناني لبنانية شامية',
    'ar: elsewhere':
      'Marocain Marocains Marocaine Marocaines Moroccan مغربية Algérien Algériennes Algerian ' +
      'جزائرية Irakiens Irakiennes Iraqi عراقية Jordaniens Jordanian أردنية Palestiniennes ' +
      'Palestinian فلسطينية Yéménites Yemeni يمنية Libyens Libyan ليبية Soudanaises Sudanese ' +
      'سودانية Mauritaniens موريتانية',
    ar: 'Arabes Arabic عربية Maghrébins Maghrébines مغاربية',
  };
  it.each(Object.entries(PEOPLES))(
    '%s: a people says more than the list’s code',
    (group, words) => {
      const wrong = words
        .split(' ')
        .flatMap((word) => [word, word.normalize('NFD').replace(/[\u0300-\u036F]/g, '')])
        .flatMap((word) => [word, word.toUpperCase()])
        .flatMap((word) => [
          `FR | ${word}`,
          `FR | Séries ${word}`,
          `AR | ${word} 2026`,
          `EN: ${word}`,
        ])
        .filter((name) => said(name) !== group);
      expect(wrong).toEqual([]);
    },
  );

  it('cartoons, in French, aren’t Japanese', () => {
    const names = {
      'FR | Dessins animés': 'fr',
      'FR | FILMS ANIMES': 'fr',
      'FR | ANIMES': 'asian',
    };
    expect(read(names)).toEqual(names);
  });
});

describe('the lists of a title, and its own name (K9)', () => {
  const among = (names: readonly string[], ...tags: LangTag[]) => {
    const { groups, places } = originAmong(
      names.map((name) => originOfList(name, 'movie')),
      tags,
    );
    return [...groups, ...places].join(' ');
  };

  it('two lists that say two groups: in both, each once and in the one order', () => {
    expect(among(['EN | ACTION', 'AR | Egyptian', 'AR | ACTION'], 'ar', 'en')).toBe('ar en egypt');
  });

  it('its name counts when no list says a group', () => {
    expect(among(['ACTION'], 'fr')).toBe('fr');
    expect(among([], 'ar')).toBe('ar');
    expect(among(['EN | ACTION'], 'fr', 'en')).toBe('en');
    expect(among(['ACTION'], 'other')).toBe('');
    expect(among([])).toBe('');
  });

  it('a list with subtitles, or dubbed, in one language of “other” leaves it the others', () => {
    for (const name of ['PL | Napisy', 'GERMANY | Synchronisiert', 'IR | دوبله فارسی']) {
      expect(among([name])).toBe('');
      expect(among([name, 'IT | Film'])).toBe('other');
      expect(among([name, 'FR | Italian'], 'sub')).toBe('other');
      expect(among([name, 'AR | ACTION'], 'ar')).toBe('');
    }
  });

  it('one list that says subtitled, dubbed or foreign, or its name, keeps it out of Arabic', () => {
    expect(among(['AR | Egyptian', 'AR | Subtitled'], 'ar', 'sub')).toBe('');
    expect(among(['AR | ACTION'], 'ar', 'dub-ar')).toBe('');
    expect(among(['AR | ACTION', 'أفلام أجنبية'], 'ar')).toBe('');
    expect(among(['أفلام أجنبية'], 'ar')).toBe('');
    expect(among(['AR | DUBBED', 'AR | Egyptian'], 'ar')).toBe('');
    expect(among(['FR | Doublé', 'FR | ACTION', 'AR | ACTION'], 'fr', 'ar')).toBe('');
    expect(among(['AR | DUBBED', 'FR | ACTION'], 'fr', 'ar')).toBe('fr');
    expect(among(['FR | ACTION', 'EN | ACTION'], 'fr', 'en', 'sub')).toBe('en');
  });
});

describe('whether the lists of a title may hold a film made there (K15)', () => {
  const may = (names: readonly string[], language: string, ...countries: string[]) =>
    mayHold(
      originAmong(
        names.map((name) => originOfList(name, 'movie')),
        [],
      ),
      originOf(language, countries),
    );

  it('a list that says where its films are from holds no others', () => {
    expect(may(['AR | ACTION'], 'ar', 'EG')).toBe(true);
    expect(may(['AR | ACTION'], 'en', 'US')).toBe(false);
    expect(may(['AR | Turkish'], 'tr')).toBe(true);
    expect(may(['AR | Turkish'], 'ar', 'SY')).toBe(false);
    expect(may(['EN | ACTION'], 'fr')).toBe(false);
    expect(may(['EN | ACTION', 'AR | ACTION'], 'ar')).toBe(true);
  });

  it('nor a country’s list those of another alone; a country that TMDB doesn’t say is none', () => {
    expect(may(['AR | Egyptian'], 'ar', 'EG', 'SA')).toBe(true);
    expect(may(['AR | Egyptian'], 'ar', 'TN')).toBe(false);
    expect(may(['AR | Egyptian'], 'ar')).toBe(true);
    expect(may(['AR | Egyptian', 'AR | تونس'], 'ar', 'TN')).toBe(true);
  });

  it('a French one holds dubbed American films, and no others', () => {
    expect(['fr', 'en', 'ko', 'ar'].map((language) => may(['FR | ACTION'], language))).toEqual([
      ...[true, true, false, false],
    ]);
  });

  it('a dubbed or a subtitled one, that says no more, all but what it can’t be of', () => {
    const languages = ['ar', 'fr', 'en', 'tr', 'sv'];
    const held = (name: string) => languages.filter((language) => may([name], language));
    expect(held('AR | DUBBED')).toEqual(['fr', 'en', 'tr', 'sv']);
    expect(held('AR | Subtitled')).toEqual(['en', 'tr', 'sv']);
    expect(held('FR | VOSTFR')).toEqual(['en', 'tr', 'sv']);
    expect(held('أفلام أجنبية')).toEqual(['fr', 'en', 'tr', 'sv']);
    expect(held('AR | مسلسلات تركية مدبلجة')).toEqual(['tr']);
    // In one language of "other", and so of any other of them.
    expect(held('PL | Napisy')).toEqual(['en', 'tr', 'sv']);
    expect(held('GERMANY | Synchronisiert')).toEqual(['fr', 'en', 'tr', 'sv']);
    expect(held('GERMANY | Italian OmU')).toEqual(['sv']);
    expect(held('TR | ALTYAZI')).toEqual(['en', 'sv']);
  });

  it('nobody can say when the lists say nothing, or TMDB no language', () => {
    expect(may(['ACTION'], 'en')).toBe(false);
    expect(may([], 'ar')).toBe(false);
    expect(may(['AR | ACTION'], 'xx')).toBe(false);
    // Its country says it.
    expect(may(['AR | ACTION'], 'xx', 'EG')).toBe(true);
  });
});

it('every place of its tables is one that the language rules give', () => {
  const known = new Set(
    Object.values(CONTENT_LANGUAGE_RULES.categories.places)
      .flat()
      .concat('AS')
      .flatMap((line) => line.split(/[;,] ?/))
      .flatMap((text) => [...text.split(' '), text])
      .flatMap((text) => classifyCategory(`${text} | X`, 'live', CONTENT_LANGUAGE_RULES).places),
  );
  expect(
    Object.values(LIST_PLACES)
      .flat()
      .filter((place) => !known.has(place)),
  ).toEqual([]);
});
