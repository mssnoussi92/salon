// The Arabic-aware text normaliser (CORE-18a; ADR-0019 §7 as amended by AM-21; 03 §3.1 rule 1).
// One pure function, `normaliseText`, used by the content-language classifier (v0.1), and from v0.2
// by `core/search` on the device and in the companion's index, which import it from here and never
// keep a copy. Written with explicit code-point ranges and nothing newer than Chromium 79 has: no
// Unicode property escapes, no `u` flag, no lookbehind. Every invisible or combining character is
// written as an escape, never literally.
//
// The steps, in ADR-0019 §7's order:
// 1. Unicode NFC.
// 2. Remove the bidirectional and zero-width controls and tatweel.
// 3. Remove the Arabic diacritics.
// 4. Fold أ إ آ ٱ → ا, ة → ه, ى → ي, and the Persian ی → ي, ک → ك.
// 5. Arabic-Indic digits (both blocks) → 0–9.
// 6. Latin: strip accents (NFD, remove U+0300–U+036F), lower-case, œ → oe, æ → ae, ß → ss.
// 7. Punctuation and symbols become a space; words split on spaces.
// 8. An Arabic word that starts with ال and has at least 4 letters also yields the word without ال.
// Nothing else is folded: the hamza seats ؤ and ئ stay as they are, and other scripts keep their
// marks (ADR-0019 §7 lists every mapping; a new one is an ADR change).

/**
 * Steps 2 and 3 in one pass: the controls U+200B–U+200F, U+061C, U+202A–U+202E, U+2066–U+2069,
 * U+FEFF; tatweel U+0640; the diacritics U+064B–U+065F (harakat, hamza and madda marks), U+0670
 * (superscript alef) and U+06D6–U+06ED (Quranic marks).
 */
const REMOVED =
  /[\u200B-\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;

/**
 * Steps 4 and 5: أ U+0623, إ U+0625, آ U+0622, ٱ U+0671 → ا; ة U+0629 → ه; ى U+0649 and ی U+06CC → ي;
 * ک U+06A9 → ك; the digits U+0660–U+0669 and U+06F0–U+06F9 → 0–9.
 */
const ARABIC_FOLD = /[\u0622\u0623\u0625\u0671\u0629\u0649\u06A9\u06CC\u0660-\u0669\u06F0-\u06F9]/g;

/** Step 6: Latin letters that may carry an accent, and combining marks left over after NFC. */
const LATIN_ACCENTED = /[\u00C0-\u024F\u1E00-\u1EFF\u0300-\u036F]/g;
const COMBINING_MARKS = /[\u0300-\u036F]/g;
/** œ, æ, ß. */
const LIGATURES = /[\u0153\u00E6\u00DF]/g;

/**
 * Step 7: what separates words. ASCII and Latin-1 punctuation and symbols, the Arabic comma,
 * semicolon, question mark and other Arabic punctuation, the general punctuation block (spaces,
 * dashes, quotes, bullets), currency and letter-like symbols (™), arrows, maths, box drawing,
 * shapes, dingbats, CJK and full-width punctuation, variation selectors, and emoji (surrogate pairs
 * in U+1F000–U+1FBFF).
 */
const SEPARATORS =
  /(?:[\u0000-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00BF\u00D7\u00F7\u060C\u060D\u061B\u061E\u061F\u066A-\u066D\u06D4\u2000-\u206F\u20A0-\u20CF\u2100-\u214F\u2190-\u2BFF\u2E00-\u2E7F\u3000-\u303F\uFD3E\uFD3F\uFE00-\uFE1F\uFE30-\uFE6F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65\uFFF9-\uFFFD]|[\uD83C-\uD83E][\uDC00-\uDFFF])+/g;

/** Anything outside ASCII: the Unicode steps (1–6) run only then, so ASCII names stay cheap. */
const NON_ASCII = /[^\u0000-\u007F]/;

/** The Arabic article ال: alef, lam. */
const ARTICLE = '\u0627\u0644';

/** The shortest word, article included, that also yields its article-free form (step 8). */
const ARTICLE_MIN_LENGTH = 4;

const ALEF = '\u0627';
const HEH = '\u0647';
const YEH = '\u064A';
const KAF = '\u0643';

function foldArabic(char: string): string {
  const code = char.charCodeAt(0);
  if (code >= 0x0660 && code <= 0x0669) return String.fromCharCode(code - 0x0660 + 0x30);
  if (code >= 0x06f0 && code <= 0x06f9) return String.fromCharCode(code - 0x06f0 + 0x30);
  switch (code) {
    case 0x0629: // teh marbuta
      return HEH;
    case 0x0649: // alef maqsura
    case 0x06cc: // Farsi yeh
      return YEH;
    case 0x06a9: // keheh
      return KAF;
    default: // alef with hamza above or below, with madda, wasla
      return ALEF;
  }
}

/** Each accented letter's bare form, computed once: at most the ~1,000 code points of the ranges. */
const bareLatin = new Map<string, string>();

function stripLatinAccent(char: string): string {
  let bare = bareLatin.get(char);
  if (bare === undefined) {
    bare = char.normalize('NFD').replace(COMBINING_MARKS, '');
    bareLatin.set(char, bare);
  }
  return bare;
}

function foldLigature(char: string): string {
  return char === '\u0153' ? 'oe' : char === '\u00E6' ? 'ae' : 'ss';
}

/**
 * The words of a text after steps 1–7, in order, repeats kept: no article-free extras. The
 * classifier matches its phrases on these; `normaliseText` adds step 8.
 */
export function foldWords(input: string): string[] {
  let text = input;
  if (NON_ASCII.test(text)) {
    text = text
      .normalize('NFC')
      .replace(REMOVED, '')
      .replace(ARABIC_FOLD, foldArabic)
      .replace(LATIN_ACCENTED, stripLatinAccent);
  }
  text = text.toLowerCase();
  if (NON_ASCII.test(text)) text = text.replace(LIGATURES, foldLigature);
  return text
    .replace(SEPARATORS, ' ')
    .split(' ')
    .filter((word) => word !== '');
}

/**
 * Step 8 for one folded word: the word without its article ال, when it starts with one and has at
 * least 4 letters ("الجزيره" → "جزيره"); otherwise `undefined`.
 */
export function withoutArticle(word: string): string | undefined {
  return word.length >= ARTICLE_MIN_LENGTH && word.startsWith(ARTICLE) ? word.slice(2) : undefined;
}

/**
 * ADR-0019 §7: the normalised words of a provider name, a title or a query. Each word is lower-case
 * Latin without accents, digits, or Arabic in its folded form; a word with the article ال is
 * followed by its article-free form, so "جزيرة" finds "الجزيرة". In order, repeats kept.
 *
 *   normaliseText('French Movies | أفلام فرنسية')  // ['french', 'movies', 'افلام', 'فرنسيه']
 *   normaliseText('Séries [مترجم] ٢٠٢٤')            // ['series', 'مترجم', '2024']
 *   normaliseText('المكتبة')                       // ['المكتبه', 'مكتبه']
 */
export function normaliseText(input: string): string[] {
  const words = foldWords(input);
  const out: string[] = [];
  for (const word of words) {
    out.push(word);
    const bare = withoutArticle(word);
    if (bare !== undefined) out.push(bare);
  }
  return out;
}
