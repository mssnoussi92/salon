// How the menus name a track (US-44a; PRD US-44 AC1, AC2; 05 §4.18, §7.6): Français, العربية and
// English in their own language, with `lang` set; other languages by name from a small built-in
// list in the interface language (`Intl.DisplayNames` needs Chromium 81, above the TV floor); else
// the name the stream gives the track (its playlist NAME, a `<track>` label); else "Track 3". Two
// tracks with the same name get their place too. Pure: the view passes the translator.
import type { TrackLang } from '@salon/core/domain';
import type { PlaybackTrack } from '@salon/core/ports';
import type { MessageKey, Translator } from '../../i18n/types.ts';

/** The three household languages, each written in its own language (05 §4.12.2, §7.6). */
export const OWN_NAME = {
  fr: 'tracks.lang.fr',
  ar: 'tracks.lang.ar',
  en: 'tracks.lang.en',
} as const satisfies Readonly<Record<TrackLang, MessageKey>>;

/** The built-in list (05 §4.18): ISO 639-1 codes, and the 639-2 ones (B and T) that differ. */
const OTHER: Readonly<Record<string, MessageKey>> = {
  de: 'tracks.other.de',
  deu: 'tracks.other.de',
  ger: 'tracks.other.de',
  el: 'tracks.other.el',
  ell: 'tracks.other.el',
  gre: 'tracks.other.el',
  es: 'tracks.other.es',
  spa: 'tracks.other.es',
  fa: 'tracks.other.fa',
  fas: 'tracks.other.fa',
  per: 'tracks.other.fa',
  he: 'tracks.other.he',
  heb: 'tracks.other.he',
  hi: 'tracks.other.hi',
  hin: 'tracks.other.hi',
  it: 'tracks.other.it',
  ita: 'tracks.other.it',
  ja: 'tracks.other.ja',
  jpn: 'tracks.other.ja',
  ko: 'tracks.other.ko',
  kor: 'tracks.other.ko',
  ku: 'tracks.other.ku',
  kur: 'tracks.other.ku',
  nl: 'tracks.other.nl',
  nld: 'tracks.other.nl',
  dut: 'tracks.other.nl',
  pl: 'tracks.other.pl',
  pol: 'tracks.other.pl',
  pt: 'tracks.other.pt',
  por: 'tracks.other.pt',
  ro: 'tracks.other.ro',
  ron: 'tracks.other.ro',
  rum: 'tracks.other.ro',
  ru: 'tracks.other.ru',
  rus: 'tracks.other.ru',
  sv: 'tracks.other.sv',
  swe: 'tracks.other.sv',
  tr: 'tracks.other.tr',
  tur: 'tracks.other.tr',
  ur: 'tracks.other.ur',
  urd: 'tracks.other.ur',
  zh: 'tracks.other.zh',
  zho: 'tracks.other.zh',
  chi: 'tracks.other.zh',
};

/** A track's name as the menus show it. */
export interface TrackName {
  readonly text: string;
  /** Set for a language's own name (05 §7.6: VoiceOver reads it in that language). */
  readonly lang?: TrackLang;
}

type Words = Pick<Translator, 't'>;

/** The first subtag of a code, lower case: `tr-TR` → `tr`. */
const primary = (code: string): string => (code.trim().toLowerCase().split(/[-_]/)[0] ?? '').trim();

/** One track's name before two equal names are told apart. `n` is its place, from 1. */
function nameOf(track: PlaybackTrack, n: string, { t }: Words): TrackName {
  if (track.trackLang !== undefined) {
    return { text: t(OWN_NAME[track.trackLang]), lang: track.trackLang };
  }
  const other = track.lang === undefined ? undefined : OTHER[primary(track.lang)];
  if (other !== undefined) return { text: t(other) };
  const label = track.label?.trim() ?? '';
  return { text: label === '' ? t('tracks.track', n) : label };
}

/** The names of one menu's tracks, in the list's order, all different (US-44 AC1, AC2). */
export function trackNames(
  list: readonly PlaybackTrack[],
  words: Pick<Translator, 't' | 'format'>,
): readonly TrackName[] {
  const places = list.map((_, i) => words.format.number(i + 1));
  const names = list.map((track, i) => nameOf(track, places[i] ?? '', words));
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name.text, (counts.get(name.text) ?? 0) + 1);
  return names.map((name, i) =>
    (counts.get(name.text) ?? 0) > 1
      ? { ...name, text: words.t('tracks.same', name.text, places[i] ?? '') }
      : name,
  );
}
