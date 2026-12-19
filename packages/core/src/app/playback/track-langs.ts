// What language an engine's track is in (PLY-01f; ADR-0019 §6 "a small data table"; US-44 AC1,
// AC2). Engines report a code (`fr`, `fre`, `fr-CA`), a name (`Français`) or nothing, in `lang`,
// `label` or both (hls.js: the playlist's LANGUAGE and NAME; `<video>`: `language` and `label`).
// DATA: languages only, never a provider's names (ADR-0001).
import { normaliseText, TRACK_LANGS, type TrackLang } from '../../domain/index.ts';
import type { Track } from '../../ports/index.ts';

/** ISO 639-1 and 639-2 (B and T) codes, matched with the first subtag of `lang`, any case. */
const CODES: Readonly<Record<string, TrackLang>> = {
  fr: 'fr',
  fre: 'fr',
  fra: 'fr',
  ar: 'ar',
  ara: 'ar',
  en: 'en',
  eng: 'en',
};

/**
 * Language names, matched as words of a label (or of a `lang` holding a name) after
 * `normaliseText`: accents, case and Arabic letter forms don't matter. ADR-0019 §6's names, plus
 * "Arabe" (the French word, next to its "Anglais") and "عربي" (the adjective, as in the classifier's
 * rules).
 */
const NAMES: Readonly<Record<TrackLang, readonly string[]>> = {
  fr: ['Français', 'French'],
  ar: ['العربية', 'Arabic', 'Arabe', 'عربي'],
  en: ['English', 'Anglais'],
};

/** Codes that say the language is unknown, missing or not a language (ISO 639-2 special codes). */
const NO_LANGUAGE = new Set(['und', 'mis', 'mul', 'zxx', 'unknown']);

/** NAMES as normalised words. Made at first use: no work at module level. */
let words: ReadonlyMap<string, TrackLang> | undefined;

function wordMap(): ReadonlyMap<string, TrackLang> {
  if (words !== undefined) return words;
  const map = new Map<string, TrackLang>();
  for (const lang of TRACK_LANGS) {
    for (const name of NAMES[lang]) for (const word of normaliseText(name)) map.set(word, lang);
  }
  words = map;
  return map;
}

/** The first subtag of a code, lower-case: `fr-CA` → `fr`, `ara` → `ara`, ` EN_us ` → `en`. */
function primary(code: string): string {
  return (code.trim().toLowerCase().split(/[-_]/)[0] ?? '').trim();
}

/** The language a text names: the first of its words that is a language name. */
function named(text: string): TrackLang | undefined {
  const map = wordMap();
  for (const word of normaliseText(text)) {
    const lang = map.get(word);
    if (lang !== undefined) return lang;
  }
  return undefined;
}

/**
 * ADR-0019 §6: the track's language when it is one of the three, else undefined. In order: `lang`
 * as a code, `lang` as a name, a language name in `label`, then a `label` that is only a code
 * ("FR"). A code inside a longer label doesn't count: "Audio en français" is French.
 */
export function trackLangOf(track: Pick<Track, 'lang' | 'label'>): TrackLang | undefined {
  const { lang, label } = track;
  if (lang !== undefined) {
    const code = CODES[primary(lang)];
    if (code !== undefined) return code;
    const name = named(lang);
    if (name !== undefined) return name;
  }
  if (label === undefined) return undefined;
  const name = named(label);
  if (name !== undefined) return name;
  const words = normaliseText(label);
  return words.length === 1 ? CODES[words[0] ?? ''] : undefined;
}

/**
 * The track names a language: one of the three, or another one by its code (`tr`, `deu`). A track
 * with no `lang` (or `und`) and no recognised name carries none: the category hint decides
 * (ADR-0019 §6 step 3). A label alone in another language ("Türkçe") isn't read: it counts as none.
 */
export function carriesLanguage(track: Pick<Track, 'lang' | 'label'>): boolean {
  if (trackLangOf(track) !== undefined) return true;
  const code = track.lang === undefined ? '' : primary(track.lang);
  return code !== '' && !NO_LANGUAGE.has(code);
}
