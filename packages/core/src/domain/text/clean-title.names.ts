// The test set of clean titles (US-29b; PRD US-29 AC4): names in the shapes providers use, and the
// title a reader wants from each. Every title is INVENTED for this file: no real film, series,
// channel or provider, and nothing from anybody's playlist (ADR-0001; the repository is public).
// Only the shapes are real: prefixes, brackets, pipes, markers, quality tags, years. The one-word
// titles that are also a code ("It", "Us") are ordinary words, taken because they are codes.
//
// `want` is written from the reader's side, before the rule: a name the rule leaves untidy, because
// no document decides it (docs/briefs/US-29b.md §11), counts as NOT clean and says in `kept` what
// the rule gives today. When the owner decides one, its `kept` goes and the count goes up.
import type { LangTag } from '../catalogue.ts';

export interface NameCase {
  /** The provider's raw name. */
  readonly raw: string;
  /** The year the provider's own field gives, when it gives one. */
  readonly given?: number;
  /** The title a reader wants. */
  readonly want: string;
  readonly year?: number;
  /** The language tags the removed text gives, for the chips. */
  readonly lang: readonly LangTag[];
  /** The other removed tags, as the provider wrote them. */
  readonly tags: readonly string[];
  /** Set when the rule keeps more than the reader wants: the title and the year it gives today. */
  readonly kept?: { readonly title: string; readonly year?: number; readonly why: string };
}

const words = (text: string): string[] => text.split(' ').filter((word) => word !== '');

/** `lang` and `tags` are space-separated; a tag of two words is written with `_`. */
function name(raw: string, want: string, year?: number, lang = '', tags = ''): NameCase {
  return {
    raw,
    want,
    ...(year === undefined ? {} : { year }),
    lang: words(lang) as LangTag[],
    tags: words(tags).map((tag) => tag.replace(/_/g, ' ')),
  };
}

/** The same, where the provider's own year field says `given`. */
const given = (year: number, wanted: NameCase): NameCase => ({ ...wanted, given: year });

/** A name the cautious rule leaves untidy. */
function untidy(wanted: NameCase, why: string, title: string, year?: number): NameCase {
  return { ...wanted, kept: { title, why, ...(year === undefined ? {} : { year }) } };
}

const FRENCH: readonly NameCase[] = [
  name('FR - Le Phare de Brumeval', 'Le Phare de Brumeval', undefined, 'fr'),
  name('FR - Le Phare de Brumeval (2019)', 'Le Phare de Brumeval', 2019, 'fr'),
  name('FR | Trois Casseroles pour Mireille', 'Trois Casseroles pour Mireille', undefined, 'fr'),
  name('|FR| La Girafe du Onzième Étage', 'La Girafe du Onzième Étage', undefined, 'fr'),
  name('| FR | La Girafe du Onzième Étage (2016)', 'La Girafe du Onzième Étage', 2016, 'fr'),
  name('FR: Le Boulanger de Montgrivel', 'Le Boulanger de Montgrivel', undefined, 'fr'),
  name('FR : Le Boulanger de Montgrivel (2021)', 'Le Boulanger de Montgrivel', 2021, 'fr'),
  name('[FR] L’Été des Parapluies Jaunes', 'L’Été des Parapluies Jaunes', undefined, 'fr'),
  name('(FR) L’Été des Parapluies Jaunes [2014]', 'L’Été des Parapluies Jaunes', 2014, 'fr'),
  name("L'Été des Parapluies Jaunes [FR]", "L'Été des Parapluies Jaunes", undefined, 'fr'),
  name('FR- Où Dorment les Cerfs-Volants', 'Où Dorment les Cerfs-Volants', undefined, 'fr'),
  name('FRA | Où Dorment les Cerfs-Volants', 'Où Dorment les Cerfs-Volants', undefined, 'fr'),
  name('FR – Le Dernier Bus pour Valombrelle', 'Le Dernier Bus pour Valombrelle', undefined, 'fr'),
  name('FR ┃ Le Dernier Bus pour Valombrelle', 'Le Dernier Bus pour Valombrelle', undefined, 'fr'),
  name('FR - À Côté du Lac Quenouille (2020) 4K', 'À Côté du Lac Quenouille', 2020, 'fr', '4K'),
  name('FR - 4K - À Côté du Lac Quenouille', 'À Côté du Lac Quenouille', undefined, 'fr', '4K'),
  name(
    '4K | FR | Les Cousins de la Rue Tournesac',
    'Les Cousins de la Rue Tournesac',
    undefined,
    'fr',
    '4K',
  ),
  name(
    'FR-4K - Les Cousins de la Rue Tournesac',
    'Les Cousins de la Rue Tournesac',
    undefined,
    'fr',
    '4K',
  ),
  name(
    '4K-FR | Les Cousins de la Rue Tournesac (2023)',
    'Les Cousins de la Rue Tournesac',
    2023,
    'fr',
    '4K',
  ),
  name('Mission Confiture de Navet (VF)', 'Mission Confiture de Navet', undefined, 'fr', 'VF'),
  name('Mission Confiture de Navet VF', 'Mission Confiture de Navet', undefined, 'fr', 'VF'),
  name(
    'Mission Confiture de Navet [VFF] [1080p]',
    'Mission Confiture de Navet',
    undefined,
    'fr',
    'VFF 1080p',
  ),
  name('Mission Confiture de Navet (VFQ) (2012)', 'Mission Confiture de Navet', 2012, 'fr', 'VFQ'),
  name('Cœur de Moquette VOSTFR', 'Cœur de Moquette', undefined, 'sub'),
  name('Cœur de Moquette [VOSTFR] (2018)', 'Cœur de Moquette', 2018, 'sub'),
  name('Cœur de Moquette (2018) VOSTFR', 'Cœur de Moquette', 2018, 'sub'),
  name('VOSTFR - Cœur de Moquette', 'Cœur de Moquette', undefined, 'sub'),
  name('VOSTFR | Cœur de Moquette (2018)', 'Cœur de Moquette', 2018, 'sub'),
  name(
    'FR | Sept Escargots et un Commissaire | VOSTFR',
    'Sept Escargots et un Commissaire',
    undefined,
    'fr sub',
  ),
  name(
    'Sept Escargots et un Commissaire (2022 VOSTFR)',
    'Sept Escargots et un Commissaire',
    2022,
    'sub',
  ),
  name(
    'Sept Escargots et un Commissaire MULTI 1080p',
    'Sept Escargots et un Commissaire',
    undefined,
    '',
    'MULTI 1080p',
  ),
  name(
    'Sept Escargots et un Commissaire [MULTI]',
    'Sept Escargots et un Commissaire',
    undefined,
    '',
    'MULTI',
  ),
  name(
    'La Brocante Infinie TRUEFRENCH HEVC',
    'La Brocante Infinie',
    undefined,
    'fr',
    'TRUEFRENCH HEVC',
  ),
  name('La Brocante Infinie [FRENCH] (2009)', 'La Brocante Infinie', 2009, 'fr'),
  name('La Brocante Infinie (Français)', 'La Brocante Infinie', undefined, 'fr'),
  name('La Brocante Infinie - FHD', 'La Brocante Infinie', undefined, '', 'FHD'),
  name('Le Notaire et la Mouette - VF - HD', 'Le Notaire et la Mouette', undefined, 'fr', 'VF HD'),
  name('Le Notaire et la Mouette | FR', 'Le Notaire et la Mouette', undefined, 'fr'),
  name('Le Notaire et la Mouette - FR', 'Le Notaire et la Mouette', undefined, 'fr'),
  name('Le Notaire et la Mouette (2017) FR', 'Le Notaire et la Mouette', 2017, 'fr'),
  name('Le Notaire et la Mouette 4K FR', 'Le Notaire et la Mouette', undefined, 'fr', '4K'),
  name(
    'FR - Ma Tante Fait du Karting : Le Retour (2015)',
    'Ma Tante Fait du Karting : Le Retour',
    2015,
    'fr',
  ),
  name(
    'FR - Ma Tante Fait du Karting - Partie 2 [HD]',
    'Ma Tante Fait du Karting - Partie 2',
    undefined,
    'fr',
    'HD',
  ),
  name('Ma Tante Fait du Karting (2015) Partie 2', 'Ma Tante Fait du Karting Partie 2', 2015),
  name('Ma Tante Fait du Karting (2015) : Partie 2', 'Ma Tante Fait du Karting : Partie 2', 2015),
  name(
    'FR | Les Cousins de la Rue Tournesac S02',
    'Les Cousins de la Rue Tournesac S02',
    undefined,
    'fr',
  ),
  name(
    'FR | Les Cousins de la Rue Tournesac (Saison 2) [VF]',
    'Les Cousins de la Rue Tournesac (Saison 2)',
    undefined,
    'fr',
    'VF',
  ),
  name('Le Phare de Brumeval [Sous-titré]', 'Le Phare de Brumeval', undefined, 'sub'),
  name('Le Phare de Brumeval (VF+VOSTFR)', 'Le Phare de Brumeval', undefined, 'fr sub', 'VF'),
  name('Le Phare de Brumeval ()', 'Le Phare de Brumeval'),
  given(
    2018,
    name('FR - Le Boulanger de Montgrivel - 2018', 'Le Boulanger de Montgrivel', 2018, 'fr'),
  ),
  untidy(
    name('FR-Le Notaire et la Mouette', 'Le Notaire et la Mouette', undefined, 'fr'),
    'a code joined by a hyphen without a space',
    'FR-Le Notaire et la Mouette',
  ),
  untidy(
    name(
      'Où Dorment les Cerfs-Volants FR HD',
      'Où Dorment les Cerfs-Volants',
      undefined,
      'fr',
      'HD',
    ),
    'a bare code right after the title',
    'Où Dorment les Cerfs-Volants FR',
  ),
];

const ENGLISH: readonly NameCase[] = [
  name('EN - The Lantern of Oxwick', 'The Lantern of Oxwick', undefined, 'en'),
  name('EN - The Lantern of Oxwick (2011)', 'The Lantern of Oxwick', 2011, 'en'),
  name('EN | Nine Teapots for Gwendoline', 'Nine Teapots for Gwendoline', undefined, 'en'),
  name('|EN| Nine Teapots for Gwendoline [2005]', 'Nine Teapots for Gwendoline', 2005, 'en'),
  name('[EN] Harbour of Paper Boats', 'Harbour of Paper Boats', undefined, 'en'),
  name('EN: Harbour of Paper Boats (1998)', 'Harbour of Paper Boats', 1998, 'en'),
  name('EN:Harbour of Paper Boats', 'Harbour of Paper Boats', undefined, 'en'),
  name('ENG | The Marmalade Affidavit', 'The Marmalade Affidavit', undefined, 'en'),
  name('UK | The Marmalade Affidavit (2024)', 'The Marmalade Affidavit', 2024, 'en'),
  name('US - The Marmalade Affidavit', 'The Marmalade Affidavit', undefined, 'en'),
  name('The Marmalade Affidavit (English)', 'The Marmalade Affidavit', undefined, 'en'),
  name(
    'Captain Biscuit and the Foggy Reef 4K',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    'Captain Biscuit and the Foggy Reef [4K]',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    'Captain Biscuit and the Foggy Reef (4K)',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    '4K - Captain Biscuit and the Foggy Reef',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    '4K: Captain Biscuit and the Foggy Reef',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    '4K Captain Biscuit and the Foggy Reef',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    '',
    '4K',
  ),
  name(
    '[4K] EN - Captain Biscuit and the Foggy Reef',
    'Captain Biscuit and the Foggy Reef',
    undefined,
    'en',
    '4K',
  ),
  name('Umbrella Court HD', 'Umbrella Court', undefined, '', 'HD'),
  name('Umbrella Court hd', 'Umbrella Court', undefined, '', 'hd'),
  name('Umbrella Court FHD HEVC', 'Umbrella Court', undefined, '', 'FHD HEVC'),
  name('Umbrella Court [FHD] [x265]', 'Umbrella Court', undefined, '', 'FHD x265'),
  name('Umbrella Court (2020) 1080p x265', 'Umbrella Court', 2020, '', '1080p x265'),
  name('Umbrella Court (2020) [1080p] [H.265]', 'Umbrella Court', 2020, '', '1080p H.265'),
  name('Umbrella Court 2160p UHD HDR', 'Umbrella Court', undefined, '', '2160p UHD HDR'),
  name('Umbrella Court Full HD', 'Umbrella Court', undefined, '', 'Full_HD'),
  name('Sergeant Thimble English Sub', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble [English Sub]', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble (Eng Sub) (2013)', 'Sergeant Thimble', 2013, 'sub'),
  name('Sergeant Thimble [Multi-Sub]', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble Multi-Sub', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble (Subtitled)', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble - SUB', 'Sergeant Thimble', undefined, 'sub'),
  name('Sergeant Thimble [AR-DUB]', 'Sergeant Thimble', undefined, 'dub-ar'),
  name('Sergeant Thimble MODBLJ (2010)', 'Sergeant Thimble', 2010, 'dub-ar'),
  name('Sergeant Thimble [Dubbed]', 'Sergeant Thimble', undefined, '', 'Dubbed'),
  name('The Quiet Elevator {2021}', 'The Quiet Elevator', 2021),
  name('The Quiet Elevator |2021|', 'The Quiet Elevator', 2021),
  name('The Quiet Elevator (2021) (2021)', 'The Quiet Elevator', 2021),
  name('The Quiet Elevator (2021-)', 'The Quiet Elevator', 2021),
  name('The Quiet Elevator (EN, 2021)', 'The Quiet Elevator', 2021, 'en'),
  given(2021, name('EN | The Quiet Elevator | 2021 | HD', 'The Quiet Elevator', 2021, 'en', 'HD')),
  name(
    'A Goose Called Thursday [HD] (Part One)',
    'A Goose Called Thursday (Part One)',
    undefined,
    '',
    'HD',
  ),
  name(
    'A Goose Called Thursday: The Pond Years (2003)',
    'A Goose Called Thursday: The Pond Years',
    2003,
  ),
  name(
    'EN - A Goose Called Thursday - The Pond Years',
    'A Goose Called Thursday - The Pond Years',
    undefined,
    'en',
  ),
  name('Postcards from Dullmere S01 E04', 'Postcards from Dullmere S01 E04'),
  name('Postcards from Dullmere (US)', 'Postcards from Dullmere (US)'),
  name('EN - Postcards from Dullmere (UK) (2016)', 'Postcards from Dullmere (UK)', 2016, 'en'),
  name(
    '[EN][4K] The Button Thieves of Larkhollow',
    'The Button Thieves of Larkhollow',
    undefined,
    'en',
    '4K',
  ),
  name('The Button Thieves of Larkhollow(2002)', 'The Button Thieves of Larkhollow', 2002),
  name(
    '  EN  -  The   Button Thieves of Larkhollow  ',
    'The Button Thieves of Larkhollow',
    undefined,
    'en',
  ),
  given(2021, name('Two Spoons North 2021 4K', 'Two Spoons North', 2021, '', '4K')),
  untidy(
    name('Two.Spoons.North.2021.1080p.x265', 'Two Spoons North', 2021, '', '1080p x265'),
    'a file name, its words joined by dots',
    'Two.Spoons.North.2021.1080p.x265',
  ),
  untidy(
    name('Velvet Wrench (2022) WEB-DL', 'Velvet Wrench', 2022, '', 'WEB-DL'),
    'a source word (WEB-DL, BluRay, CAM)',
    'Velvet Wrench WEB-DL',
    2022,
  ),
  untidy(
    name('QX+ - Velvet Wrench', 'Velvet Wrench', undefined, '', 'QX+'),
    'a service or collection code',
    'QX+ - Velvet Wrench',
  ),
];

const ARABIC: readonly NameCase[] = [
  name('AR - فانوس الحديقة الزرقاء', 'فانوس الحديقة الزرقاء', undefined, 'ar'),
  name('AR | فانوس الحديقة الزرقاء', 'فانوس الحديقة الزرقاء', undefined, 'ar'),
  name('|AR| فانوس الحديقة الزرقاء (2019)', 'فانوس الحديقة الزرقاء', 2019, 'ar'),
  name('AR: فانوس الحديقة الزرقاء', 'فانوس الحديقة الزرقاء', undefined, 'ar'),
  name('[AR] سبعة أباريق وقمر', 'سبعة أباريق وقمر', undefined, 'ar'),
  name('سبعة أباريق وقمر [AR]', 'سبعة أباريق وقمر', undefined, 'ar'),
  name('سبعة أباريق وقمر | AR', 'سبعة أباريق وقمر', undefined, 'ar'),
  name('EG | سبعة أباريق وقمر', 'سبعة أباريق وقمر', undefined, 'ar'),
  name('TN | سبعة أباريق وقمر (2008)', 'سبعة أباريق وقمر', 2008, 'ar'),
  name('حكاية البطيخة الطائرة (2019)', 'حكاية البطيخة الطائرة', 2019),
  name('حكاية البطيخة الطائرة (٢٠١٩)', 'حكاية البطيخة الطائرة', 2019),
  name('حكاية البطيخة الطائرة [2019]', 'حكاية البطيخة الطائرة', 2019),
  name('حكاية البطيخة الطائرة HD', 'حكاية البطيخة الطائرة', undefined, '', 'HD'),
  name('حكاية البطيخة الطائرة 4K (2019)', 'حكاية البطيخة الطائرة', 2019, '', '4K'),
  name('حكاية البطيخة الطائرة FHD', 'حكاية البطيخة الطائرة', undefined, '', 'FHD'),
  name('خباز شارع النعناع [مترجم]', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع (مترجم)', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع مترجم', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع - مترجم', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع | مترجم', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع [مُترجَم]', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع مترجم (2020)', 'خباز شارع النعناع', 2020, 'sub'),
  name('خباز شارع النعناع (2020) مترجم', 'خباز شارع النعناع', 2020, 'sub'),
  name('خباز شارع النعناع [مترجم عربي]', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع (مترجم للعربية)', 'خباز شارع النعناع', undefined, 'sub'),
  name('مترجم | خباز شارع النعناع', 'خباز شارع النعناع', undefined, 'sub'),
  name('مظلة العم زعتر [مدبلج]', 'مظلة العم زعتر', undefined, 'dub-ar'),
  name('مظلة العم زعتر مدبلج', 'مظلة العم زعتر', undefined, 'dub-ar'),
  name('مظلة العم زعتر (مدبلجة)', 'مظلة العم زعتر', undefined, 'dub-ar'),
  name('مظلة العم زعتر [مدبلج بالعربية]', 'مظلة العم زعتر', undefined, 'dub-ar'),
  name('مظلة العم زعتر مدبلج HD', 'مظلة العم زعتر', undefined, 'dub-ar', 'HD'),
  name('AR | مظلة العم زعتر | مدبلج | 4K', 'مظلة العم زعتر', undefined, 'ar dub-ar', '4K'),
  name('سر الملعقة الخشبية - الجزء الثاني', 'سر الملعقة الخشبية - الجزء الثاني'),
  name(
    'AR - سر الملعقة الخشبية - الجزء الثاني (2017)',
    'سر الملعقة الخشبية - الجزء الثاني',
    2017,
    'ar',
  ),
  name(
    'سر الملعقة الخشبية الموسم الأول [مترجم]',
    'سر الملعقة الخشبية الموسم الأول',
    undefined,
    'sub',
  ),
  name('سِرُّ المِلْعَقَةِ (2015)', 'سِرُّ المِلْعَقَةِ', 2015),
  name('\u200FAR -\u200F قطار الساعة الثالثة عشرة', 'قطار الساعة الثالثة عشرة', undefined, 'ar'),
  name(
    '\u202Bقطار الساعة الثالثة عشرة\u202C [مترجم]',
    'قطار الساعة الثالثة عشرة',
    undefined,
    'sub',
  ),
  name('قطار الساعة الثالثة عشرة [عربي]', 'قطار الساعة الثالثة عشرة', undefined, 'ar'),
  name('قطار الساعة الثالثة عشرة (تركي)', 'قطار الساعة الثالثة عشرة', undefined, 'other'),
  name(
    'Harbour of Paper Boats | مرفأ القوارب الورقية',
    'Harbour of Paper Boats | مرفأ القوارب الورقية',
  ),
  name(
    'EN | Harbour of Paper Boats | مرفأ القوارب الورقية [مترجم]',
    'Harbour of Paper Boats | مرفأ القوارب الورقية',
    undefined,
    'en sub',
  ),
  name(
    'Harbour of Paper Boats (2006) مرفأ القوارب الورقية',
    'Harbour of Paper Boats مرفأ القوارب الورقية',
    2006,
  ),
  name('Umbrella Court [مترجم] (2020)', 'Umbrella Court', 2020, 'sub'),
  name('Umbrella Court مدبلج', 'Umbrella Court', undefined, 'dub-ar'),
  name('قبعة المترجم', 'قبعة المترجم'),
  name('شاي مترجم', 'شاي مترجم'),
  name('قبعة المترجم [مترجم]', 'قبعة المترجم', undefined, 'sub'),
  name('خباز شارع النعناع مترجم عربي', 'خباز شارع النعناع', undefined, 'sub'),
  name('خباز شارع النعناع (2020) مترجم عربي', 'خباز شارع النعناع', 2020, 'sub'),
  name('مظلة العم زعتر مدبلج عربي', 'مظلة العم زعتر', undefined, 'dub-ar'),
  name('شاي مترجم عربي', 'شاي مترجم عربي'),
  given(
    2019,
    name('فيلم فانوس الحديقة الزرقاء 2019 مترجم', 'فيلم فانوس الحديقة الزرقاء', 2019, 'sub'),
  ),
];

const TURKISH_AND_OTHERS: readonly NameCase[] = [
  name('TR - Mavi Çaydanlık Sokağı', 'Mavi Çaydanlık Sokağı', undefined, 'other'),
  name('TR | Mavi Çaydanlık Sokağı (2022)', 'Mavi Çaydanlık Sokağı', 2022, 'other'),
  name('TR: Mavi Çaydanlık Sokağı', 'Mavi Çaydanlık Sokağı', undefined, 'other'),
  name('[TR] Uçan Karpuzun Hikâyesi', 'Uçan Karpuzun Hikâyesi', undefined, 'other'),
  name('|TR| Uçan Karpuzun Hikâyesi FHD', 'Uçan Karpuzun Hikâyesi', undefined, 'other', 'FHD'),
  name('Uçan Karpuzun Hikâyesi [مترجم]', 'Uçan Karpuzun Hikâyesi', undefined, 'sub'),
  name(
    'Üç Kaşık ve Bir Martı (Türkçe Dublaj)',
    'Üç Kaşık ve Bir Martı',
    undefined,
    'other',
    'Türkçe_Dublaj',
  ),
  name(
    'Üç Kaşık ve Bir Martı Türkçe Dublaj',
    'Üç Kaşık ve Bir Martı',
    undefined,
    'other',
    'Türkçe_Dublaj',
  ),
  name('Üç Kaşık ve Bir Martı [Altyazılı]', 'Üç Kaşık ve Bir Martı', undefined, 'sub'),
  name('Üç Kaşık ve Bir Martı (Türkçe Altyazılı) (2018)', 'Üç Kaşık ve Bir Martı', 2018, 'sub'),
  name('ÜÇ KAŞIK VE BİR MARTI ALTYAZILI', 'ÜÇ KAŞIK VE BİR MARTI', undefined, 'sub'),
  name('Şemsiyeci Amca [English Sub]', 'Şemsiyeci Amca', undefined, 'sub'),
  name('Şemsiyeci Amca (Turkish)', 'Şemsiyeci Amca', undefined, 'other'),
  name(
    'TR - Kırmızı Düğme Çetesi - 1. Bölüm',
    'Kırmızı Düğme Çetesi - 1. Bölüm',
    undefined,
    'other',
  ),
  name('Gece Yarısı Turşucusu 1080p', 'Gece Yarısı Turşucusu', undefined, '', '1080p'),
  name('TUR | İğne Deliği Köyü HD', 'İğne Deliği Köyü', undefined, 'other', 'HD'),
  name('DE - Der Zwölfte Regenschirm (2014)', 'Der Zwölfte Regenschirm', 2014, 'other'),
  name('IT | Il Violino di Zucchero', 'Il Violino di Zucchero', undefined, 'other'),
  name('ES: La Lámpara del Calamar [HD]', 'La Lámpara del Calamar', undefined, 'other', 'HD'),
  name('KR | 종이 고래의 우산 [مترجم]', '종이 고래의 우산', undefined, 'sub other'),
  given(2016, name('Tahta Kaşığın Sırrı - 2016', 'Tahta Kaşığın Sırrı', 2016)),
];

/** Titles that look like tags, numbers or years: nothing of them may go. */
const MUST_STAY: readonly NameCase[] = [
  name('4718', '4718'),
  name('FR - 4718 (2010)', '4718', 2010, 'fr'),
  name('1926', '1926'),
  name('1926 (2013)', '1926', 2013),
  name('AR | 1926', '1926', undefined, 'ar'),
  name('EN - Larkhollow 2071 (2019)', 'Larkhollow 2071', 2019, 'en'),
  name('Larkhollow 2071 [4K]', 'Larkhollow 2071', undefined, '', '4K'),
  name('Larkhollow (1931) (2014)', 'Larkhollow (1931)', 2014),
  name('Room (614) of the Oxwick Hotel', 'Room (614) of the Oxwick Hotel'),
  name('2 Spoons, 3 Forks', '2 Spoons, 3 Forks'),
  name('Umbrella Court 2', 'Umbrella Court 2'),
  name('Umbrella Court 2 HD', 'Umbrella Court 2', undefined, '', 'HD'),
  name('The Train of 10:45', 'The Train of 10:45'),
  name('Fr: The Monk of Dullmere', 'Fr: The Monk of Dullmere'),
  name('Ma - Une Tante de Trop', 'Ma - Une Tante de Trop'),
  name('AR-27 Down', 'AR-27 Down'),
  name('Sub: Forty Days Under Dullmere', 'Sub: Forty Days Under Dullmere'),
  name('The Yellow Sub of Oxwick', 'The Yellow Sub of Oxwick'),
  name('The French Sub', 'The French Sub'),
  name('Grandma Learns 4K Filming', 'Grandma Learns 4K Filming'),
  name('A Village in HD', 'A Village in HD'),
  name('Semi-HD', 'Semi-HD'),
  name('The French Teapot', 'The French Teapot'),
  name('English for Geese', 'English for Geese'),
  name('Turkish Umbrellas (2004)', 'Turkish Umbrellas', 2004),
  name('Le Multi de Tante Odile', 'Le Multi de Tante Odile'),
  name('Bring It Back to Us', 'Bring It Back to Us'),
  name('Nonna Ti Vo', 'Nonna Ti Vo'),
  name('NONNA TI VO', 'NONNA TI VO'),
  name('Oxwick - UK (2018)', 'Oxwick - UK', 2018),
  name('Oxwick (Director’s Cut)', 'Oxwick (Director’s Cut)'),
  name('Oxwick (Live) [HD]', 'Oxwick (Live)', undefined, '', 'HD'),
  name('Cerf-Volant - Un Conte', 'Cerf-Volant - Un Conte'),
  name('Mireille & Odile: L’Affaire du Tricot', 'Mireille & Odile: L’Affaire du Tricot'),
  name('Quoi (?)', 'Quoi (?)'),
  name('Oh! La Mouette!', 'Oh! La Mouette!'),
  name('Mireille and the Backup', 'Mireille and the Backup'),
  name('Пароход на крыше (2012)', 'Пароход на крыше', 2012),
];

/** One word is the title, and it is also a code, a language or a marker (CHORE-TITLE-15). */
const TITLE_IS_A_CODE: readonly NameCase[] = [
  given(2031, name('EN | It | 2031', 'It', 2031, 'en')),
  name('EN | It (2031)', 'It', 2031, 'en'),
  name('EN | Us | Season 2', 'Us | Season 2', undefined, 'en'),
  name('Us | نحن', 'Us | نحن'),
  name('EN | Greek | Season 1', 'Greek | Season 1', undefined, 'en'),
  name('EN | Greek (2031)', 'Greek', 2031, 'en'),
  name('Greek | Season 1', 'Greek | Season 1'),
  name('EN | Sub | Season 1', 'Sub | Season 1', undefined, 'en'),
  name('AR | المترجم | الموسم الأول', 'المترجم | الموسم الأول', undefined, 'ar'),
  name('EN | US | SEASON 2', 'US | SEASON 2', undefined, 'en'),
  name('EN - IT - SEASON 2', 'IT - SEASON 2', undefined, 'en'),
  name('[EN] IT (2031)', 'IT', 2031, 'en'),
  untidy(
    name('Fr | Le Phare de Brumeval', 'Le Phare de Brumeval', undefined, 'fr'),
    'a code between pipes, not in capitals',
    'Fr | Le Phare de Brumeval',
  ),
];

/** The code that tells two series of one name apart stays, whatever stands beside it. */
const COUNTRY_KEPT: readonly NameCase[] = [
  name('Umbrella Court (US 2019)', 'Umbrella Court (US)', 2019),
  name('Umbrella Court (UK HD)', 'Umbrella Court (UK)', undefined, '', 'HD'),
  name('Umbrella Court - UK HD', 'Umbrella Court - UK', undefined, '', 'HD'),
  name('Umbrella Court (2019) US HD', 'Umbrella Court US', 2019, '', 'HD'),
  name('EN | Umbrella Court - 4K USA (2019)', 'Umbrella Court - USA', 2019, 'en', '4K'),
];

/**
 * A year without brackets: it goes where the provider's own year field says the same (OD-19), or alone
 * in the last field when that field is empty (OD-34), and is title in every other case. The first names
 * are the groups' above, with no such field.
 */
const BARE_YEAR: readonly NameCase[] = [
  name('FR - Le Boulanger de Montgrivel - 2018', 'Le Boulanger de Montgrivel', 2018, 'fr'),
  name('Two Spoons North 2021 4K', 'Two Spoons North 2021', undefined, '', '4K'),
  name(
    'فيلم فانوس الحديقة الزرقاء 2019 مترجم',
    'فيلم فانوس الحديقة الزرقاء 2019',
    undefined,
    'sub',
  ),
  given(2020, name('Two Spoons North 2021 4K', 'Two Spoons North 2021', undefined, '', '4K')),
  given(2017, name('EN - Larkhollow 2049', 'Larkhollow 2049', undefined, 'en')),
  given(2017, name('EN - Larkhollow 2049 (2017)', 'Larkhollow 2049', 2017, 'en')),
  given(2017, name('Larkhollow 2049 - 2017', 'Larkhollow 2049', 2017)),
  given(2012, name('2012', '2012')),
  given(2012, name('FR - 2012 [HD]', '2012', undefined, 'fr', 'HD')),
  given(2012, name('2012 | 2012', '2012', 2012)),
  given(2021, name('Le Gala de Brumeval 2021 (2021)', 'Le Gala de Brumeval 2021', 2021)),
  given(2021, name('Le Gala de Brumeval 2021 - 2021', 'Le Gala de Brumeval 2021', 2021)),
  given(2021, name('The Class of 2021', 'The Class of 2021')),
  given(2019, name('أغاني عام 2019', 'أغاني عام 2019')),
  given(2019, name('خباز شارع النعناع ٢٠١٩', 'خباز شارع النعناع', 2019)),
  given(2021, name('The Quiet Elevator 2021: Going Down', 'The Quiet Elevator 2021: Going Down')),
  given(2010, name('The Quiet Elevator 2010-2014', 'The Quiet Elevator 2010-2014')),
  given(
    2006,
    name(
      'Harbour of Paper Boats 2006 | مرفأ القوارب الورقية 2006',
      'Harbour of Paper Boats | مرفأ القوارب الورقية',
      2006,
    ),
  ),
  given(2022, name('VOSTFR | Cœur de Moquette 2022 HD', 'Cœur de Moquette', 2022, 'sub', 'HD')),
];

/** Marks around the name (CHORE-NAMES-20): they go; one between two words, or that is one, stays. */
const MARKS: readonly NameCase[] = [
  name('Quillsnout ✅✅', 'Quillsnout'),
  name('🔴 Le Phare de Brumeval', 'Le Phare de Brumeval'),
  name('FR - ★ Le Phare de Brumeval (2019) 4K ★', 'Le Phare de Brumeval', 2019, 'fr', '4K'),
  name('▶\uFE0F EN | Two Spoons North [HD]', 'Two Spoons North', undefined, 'en', 'HD'),
  name('Two Spoons North ✅ (2021)', 'Two Spoons North', 2021),
  given(2021, name('Two Spoons North 2021 ✅', 'Two Spoons North', 2021)),
  name('✅ AR | خباز شارع النعناع', 'خباز شارع النعناع', undefined, 'ar'),
  name('Lucky ☆ Umbrella (2014)', 'Lucky ☆ Umbrella', 2014),
  name('Oxwick, I ♥ You', 'Oxwick, I ♥ You'),
  name('FR | Quillsnout ∞ (2019) ✅', 'Quillsnout ∞', 2019, 'fr'),
  name('Quillsnout 2 ✅ (2021)', 'Quillsnout 2', 2021),
  name('Quillsnout ★★★★☆ (2019)', 'Quillsnout', 2019),
  untidy(name('EN - ★ (2016)', '★', 2016, 'en'), 'a title with no letter', 'EN - ★ (2016)'),
  untidy(
    name('Quillsnout 5★ (2019)', 'Quillsnout', 2019),
    'five stars, or the fifth film: with its star, the number is not read as the title’s',
    'Quillsnout 5★',
    2019,
  ),
];

/** A date that somebody added to the list with the film (CHORE-NAMES-20): not its year. */
const ADDED_DATE: readonly NameCase[] = [
  name('Larkhollow 12/2025', 'Larkhollow'),
  name('Quillsnout [18-12]', 'Quillsnout'),
  name('FR - Quillsnout [18-12]', 'Quillsnout', undefined, 'fr'),
  name('[25/11] Quillsnout', 'Quillsnout'),
  name('Quillsnout {30.06}', 'Quillsnout'),
  name('Le Phare de Brumeval (2019) 12/2025', 'Le Phare de Brumeval', 2019),
  name('Le Phare de Brumeval (2019) [18-12] VOSTFR', 'Le Phare de Brumeval', 2019, 'sub'),
  given(2024, name('Two Spoons North 2024 12/2025 4K', 'Two Spoons North', 2024, '', '4K')),
  name('EN | Two Spoons North | 03/2024', 'Two Spoons North', undefined, 'en'),
  name('Two Spoons North - 03/2024 - MULTI', 'Two Spoons North', undefined, '', 'MULTI'),
  name('Two Spoons North (18/12/2025)', 'Two Spoons North'),
  name('Two Spoons North [2025-12-18]', 'Two Spoons North'),
  name('Two Spoons North [18.12.25]', 'Two Spoons North'),
  name('Two Spoons North [12-2025]', 'Two Spoons North'),
  name('خباز شارع النعناع ١٢/٢٠٢٥', 'خباز شارع النعناع'),
  untidy(
    name('Quillsnout [05-12]', 'Quillsnout'),
    'may be the parts or the ages 5 to 12',
    'Quillsnout [05-12]',
  ),
  untidy(
    name('Quillsnout 18/12', 'Quillsnout'),
    'no brackets and no year: a title may end on a day (or on a match’s score)',
    'Quillsnout 18/12',
  ),
];

/** A title that is a date, or has one inside, or ends on numbers that look like one. */
const DATE_IS_TITLE: readonly NameCase[] = [
  name('9/11: The Long Morning of Oxwick', '9/11: The Long Morning of Oxwick'),
  name('The Long Morning of 9/11', 'The Long Morning of 9/11'),
  name('Oxwick (9/11)', 'Oxwick (9/11)'),
  name('Oxwick [9/11]', 'Oxwick [9/11]'),
  name('Les Heures du 26/11', 'Les Heures du 26/11'),
  name('Oxwick (26/11)', 'Oxwick (26/11)'),
  name('The 15:17 to Oxwick', 'The 15:17 to Oxwick'),
  name('12/2025', '12/2025'),
  name('FR | 12/2025', '12/2025', undefined, 'fr'),
  name('[18-12]', '[18-12]'),
  name('12/2025: Le Dernier Hiver', '12/2025: Le Dernier Hiver'),
  name('12/2025 - Le Dernier Hiver', '12/2025 - Le Dernier Hiver'),
  name('Le Dernier Hiver 12/2025, Brumeval', 'Le Dernier Hiver 12/2025, Brumeval'),
  name('Le Journal du 12/2025', 'Le Journal du 12/2025'),
  name('Lost Since 12/2025', 'Lost Since 12/2025'),
  name('Brumeval 06/06/1944', 'Brumeval 06/06/1944'),
  name('Brumeval (06/06/1944)', 'Brumeval (06/06/1944)'),
  name('Brumeval 05/1968', 'Brumeval 05/1968'),
  name('Brumeval [05/1968]', 'Brumeval [05/1968]'),
  // A whole date with no brackets: a day that a film is about.
  name('Brumeval 14/07/2016', 'Brumeval 14/07/2016'),
  // A year to come: no list has added a film in it.
  name('Quill 10/2077', 'Quill 10/2077'),
  name('Quill [11.22.63]', 'Quill [11.22.63]'),
  name('Oxwick 24/7', 'Oxwick 24/7'),
  name('Oxwick [24/7]', 'Oxwick [24/7]'),
  name('Two Spoons North (1/2)', 'Two Spoons North (1/2)'),
  name('Two Spoons North [02/10]', 'Two Spoons North [02/10]'),
  name('Two Spoons North (10-12)', 'Two Spoons North (10-12)'),
  name('Two Spoons North [16/9]', 'Two Spoons North [16/9]'),
  name('Two Spoons North [31-13]', 'Two Spoons North [31-13]'),
  name('Two Spoons North [18-12+]', 'Two Spoons North [18-12+]'),
  name('Two Spoons North [18-12/25]', 'Two Spoons North [18-12/25]'),
  name('Two Spoons North [Part 18-12]', 'Two Spoons North [Part 18-12]'),
  name('Two Spoons North 12-2025', 'Two Spoons North 12-2025'),
  name('Two Spoons North 13/2025', 'Two Spoons North 13/2025'),
  name('Two Spoons North 1/2025', 'Two Spoons North 1/2025'),
  name('Two Spoons North 12/2025!', 'Two Spoons North 12/2025!'),
  name('Two Spoons North & 12/2025', 'Two Spoons North & 12/2025'),
  given(2025, name('Le Journal du 12/2025', 'Le Journal du 12/2025')),
];

/** Nothing but tags: the raw name comes back, with no year and no tag (PRD US-29 AC4). */
const NOTHING_LEFT: readonly NameCase[] = [
  name('4K', '4K'),
  name('FR - 4K', 'FR - 4K'),
  name('[مترجم]', '[مترجم]'),
  name('(2019)', '(2019)'),
  name('FR | [2012]', 'FR | [2012]'),
  name('|FR| VOSTFR HD', '|FR| VOSTFR HD'),
  name('---', '---'),
  name('', ''),
];

export const NAME_GROUPS = {
  French: FRENCH,
  English: ENGLISH,
  Arabic: ARABIC,
  'Turkish and others': TURKISH_AND_OTHERS,
  'Must stay': MUST_STAY,
  'Title is a code': TITLE_IS_A_CODE,
  'Country kept': COUNTRY_KEPT,
  'Bare year': BARE_YEAR,
  Marks: MARKS,
  'Added date': ADDED_DATE,
  'Date is title': DATE_IS_TITLE,
  'Nothing left': NOTHING_LEFT,
} as const satisfies Record<string, readonly NameCase[]>;

export const NAME_CASES: readonly NameCase[] = Object.values(NAME_GROUPS).flat();
