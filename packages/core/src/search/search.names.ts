// The Arabic and mixed-script test set of the search (US-38 AC9): films as providers write them, and
// what a person types for each. Every title is INVENTED for this file: no real film, series, channel
// or provider (ADR-0001; the repository is public). Marks, tatweel and invisible characters are
// written as escapes.

interface SearchCase {
  /** The provider's raw name. */
  readonly raw: string;
  /** Each of these finds it. */
  readonly found: readonly string[];
  /** None of these does. */
  readonly notFound?: readonly string[];
}

/** Every film of the set is in one catalogue. */
export const SEARCH_CASES: readonly SearchCase[] = [
  // Hamza and alef forms: أ إ آ ٱ are ا (AC5).
  { raw: 'أحلام الخباز', found: ['احلام', 'أحلام', 'احلام الخباز', 'إحلام'] },
  { raw: 'إبريق من فضة', found: ['ابريق', 'إبريق فضه', 'أبريق'] },
  { raw: 'آخر قطار إلى الوادي', found: ['اخر قطار', 'آخر', 'الى الوادي', 'أخر قطار الى'] },
  { raw: 'ٱلقنديل', found: ['القنديل', 'قنديل'] },
  { raw: 'أسرار آل زعتر', found: ['اسرار ال زعتر', 'زعتر'] },
  { raw: 'إكليل أزرق', found: ['اكليل ازرق', 'أزرق'], notFound: ['زرق'] },
  { raw: 'رسائل إلى أمينة', found: ['رسائل امينه', 'أمينة'] },
  // The seats of hamza ؤ and ئ are letters of their own (ADR-0019 §7).
  { raw: 'لؤلؤة القاع', found: ['لؤلؤه', 'لؤلؤة'], notFound: ['لولوه'] },
  // ة is ه (AC5).
  { raw: 'مدرسة الغيوم', found: ['مدرسه', 'مدرسة الغيوم', 'مدرسه غيوم'] },
  { raw: 'حديقة بلا سور', found: ['حديقه', 'حديقة سور'] },
  { raw: 'شجره التوت', found: ['شجرة', 'شجرة التوت'] },
  { raw: 'قبعة العمدة', found: ['قبعه العمده', 'عمدة'] },
  { raw: 'ساعة واحدة', found: ['ساعه واحده', 'واحدة'] },
  // ى is ي, and so are the Persian ی and ک (AC5, ADR-0019 §7).
  { raw: 'مصطفى والمركب', found: ['مصطفي', 'مصطفى'] },
  { raw: 'ليلى تصلح الراديو', found: ['ليلي', 'ليلى الراديو'] },
  { raw: 'مقهی الزاوية', found: ['مقهى', 'مقهي الزاويه'] },
  { raw: 'کتاب الملح', found: ['كتاب', 'کتاب ملح'] },
  { raw: 'صدى الجبل', found: ['صدي الجبل', 'صدى جبل'] },
  // Vowel marks and tatweel (AC6).
  { raw: 'م\u064Fن\u064Eار\u0629 الضباب', found: ['منارة', 'مناره الضباب', 'م\u064Fنارة'] },
  { raw: 'سـ\u0640\u0640لم الطوابق', found: ['سلم', 'س\u0640لم الطوابق'] },
  { raw: 'ق\u0650طّ\u064C أليف', found: ['قط اليف', 'أليف'] },
  { raw: 'الش\u0651\u064Eمعدان', found: ['الشمعدان', 'شمعدان'] },
  { raw: 'بائع الظ\u0644\u0640\u0640ال', found: ['بائع الظلال', 'ظلال'] },
  // Direction marks and zero-width characters (AC6).
  { raw: '\u200Fمظلة الشتاء\u200E', found: ['مظله', 'مظلة الشتاء'] },
  { raw: '\u202Bطباخ\u202C \u2066القطار\u2069', found: ['طباخ القطار', 'طباخ'] },
  { raw: 'دف\u200Bتر الخرائط', found: ['دفتر', 'دفتر خرائط'] },
  { raw: 'نافذة \uFEFFالجيران', found: ['نافذه الجيران'] },
  // The article (AC8), both ways round.
  { raw: 'المدينة النائمة', found: ['مدينة', 'المدينة', 'مدينه نائمه', 'المدينه النا'] },
  { raw: 'مدينة القبعات', found: ['مدينة', 'مدينة قبعات', 'المدينة'] },
  { raw: 'الجزيرة الصغيرة', found: ['جزيرة', 'الجزيره', 'جزيره صغ'] },
  { raw: 'البرتقالة الأخيرة', found: ['برتقالة', 'برتقاله اخيره', 'الاخيرة'] },
  { raw: 'الألعاب الورقية', found: ['العاب', 'الالعاب', 'ألعاب ورقية'] },
  { raw: 'ألم خفيف', found: ['الم خفيف', 'ألم'] },
  // Arabic-Indic and Persian digits (AC8).
  { raw: 'رصيف ٢٠٢٤', found: ['2024', 'رصيف 2024', '٢٠٢٤'] },
  { raw: 'غرفة رقم ۱۷', found: ['غرفه 17', '١٧', '۱۷'] },
  { raw: 'سبعة طوابق 7', found: ['٧', 'سبعه ٧'] },
  { raw: 'الحلقة ٣', found: ['حلقة 3', 'الحلقة ٣'] },
  // Both halves of a bilingual name, and a query in both scripts (AC7).
  { raw: 'The Paper Bridge | جسر الورق', found: ['paper', 'جسر', 'bridge ورق', 'جسر paper'] },
  { raw: 'سوق النحاس - Copper Market', found: ['copper market', 'النحاس', 'سوق copper'] },
  { raw: 'Le Jardin d’Émilande | بستان إميلاند', found: ['emilande', 'jardin بستان', 'اميلاند'] },
  { raw: 'خمسة أبواب (Five Doors)', found: ['five', 'خمسه ابواب', 'ابواب doors'] },
  { raw: 'Moonwell مونويل', found: ['moonwell', 'مونويل', 'moon مون'] },
  { raw: 'Tamarind Street شارع التمر', found: ['tamarind شارع', 'street تمر'] },
  { raw: 'Les Marées مواسم البحر', found: ['marees', 'مواسم بحر', 'les البحر'] },
  { raw: 'Kervanlı Yol | طريق القافلة', found: ['yol', 'طريق قافله'] },
  // Tags are not words of the title, in the name or in the query (AC1).
  { raw: 'AR - صندوق الرمل (2018)', found: ['صندوق', 'صندوق الرمل 2018', 'رمل ٢٠١٨'] },
  { raw: 'بحيرة الفوانيس [مترجم]', found: ['فوانيس', 'بحيرة الفوانيس مترجم'] },
  { raw: '|AR| خياط الريح 4K', found: ['خياط', 'خياط الريح 4k'], notFound: ['4k'] },
  { raw: 'ساحة الحمام [مدبلج] FHD', found: ['ساحه الحمام'], notFound: ['مدبلج'] },
  { raw: 'أخت القمر | Moon Sister [AR-DUB]', found: ['moon sister', 'اخت قمر'], notFound: ['dub'] },
  // One typing mistake in a word of five letters or more (AC3).
  { raw: 'المستودع القديم', found: ['المستوذع', 'مستدوع', 'مستودعع', 'القدم المستودع'] },
  { raw: 'زرافة الميناء', found: ['زرافظ', 'الميناذ', 'زارفة'], notFound: ['زظفة'] },
  { raw: 'عربة البطيخ', found: ['بطيخ', 'البطخ'], notFound: ['عظبة'] },
  { raw: 'Glasswing أجنحة الزجاج', found: ['glaswing', 'glasswnig', 'اجنحة زجاج', 'اجنخه'] },
  { raw: 'Orvelane | أورفلان', found: ['orvelnae', 'اورفلن', 'orvlane'], notFound: ['orvlnae'] },
  { raw: 'Le Moulin Bleu طاحونة زرقاء', found: ['moulni', 'طاحونه', 'طحونة bleu'] },
];
