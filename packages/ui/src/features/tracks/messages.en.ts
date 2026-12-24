// The audio and subtitle words in English (US-44a; 05 §4.11.1, §4.12.2, §4.18, §7.6; PRD US-44).
import { isolate } from '../../i18n/bidi.ts';

export const tracksEn = {
  /** The player's menus and their triggers (05 §4.11.1: "Subtitles: Off ▾"). */
  'tracks.subtitles': 'Subtitles',
  'tracks.audio': 'Audio',
  'tracks.off': 'Off',
  /** An icon-only trigger's name on the phone: what it opens and what is on now. */
  'tracks.subtitles.now': (value: string) => `Subtitles: ${value}`,
  'tracks.audio.now': (value: string) => `Audio: ${value}`,
  /** After the automatic choice in a menu, until the user picks something (05 §4.18). */
  'tracks.automatic': '(automatic)',
  /** The passive 4-s line when the app chose by itself (05 §4.18, §8.2 StatusChip). */
  'tracks.auto.subtitles': (name: string) => `Subtitles: ${name} · automatic`,
  'tracks.auto.audio': (name: string) => `Sound: ${name} · automatic`,

  /**
   * Français, العربية and English, each written in its own language, in both catalogues (05
   * §4.12.2, §7.6); other languages by name in the interface language (05 §4.18: "a small built-in
   * list"), else "Track 3".
   */
  'tracks.lang.fr': 'Français',
  'tracks.lang.ar': 'العربية',
  'tracks.lang.en': 'English',
  'tracks.other.de': 'German',
  'tracks.other.el': 'Greek',
  'tracks.other.es': 'Spanish',
  'tracks.other.fa': 'Persian',
  'tracks.other.he': 'Hebrew',
  'tracks.other.hi': 'Hindi',
  'tracks.other.it': 'Italian',
  'tracks.other.ja': 'Japanese',
  'tracks.other.ko': 'Korean',
  'tracks.other.ku': 'Kurdish',
  'tracks.other.nl': 'Dutch',
  'tracks.other.pl': 'Polish',
  'tracks.other.pt': 'Portuguese',
  'tracks.other.ro': 'Romanian',
  'tracks.other.ru': 'Russian',
  'tracks.other.sv': 'Swedish',
  'tracks.other.tr': 'Turkish',
  'tracks.other.ur': 'Urdu',
  'tracks.other.zh': 'Chinese',
  'tracks.track': (n: string) => `Track ${n}`,
  /** Two tracks with the same name: the place tells them apart. */
  'tracks.same': (name: string, n: string) => `${name} · Track ${n}`,

  /** Settings → Playback → Audio and subtitles (05 §4.12.2). */
  'tracks.settings.title': 'Audio and subtitles',
  'tracks.settings.back': 'Back',
  'tracks.settings.intro':
    'Salon picks the sound and the subtitles by itself when something starts to play.',
  'tracks.settings.audio': 'Sound, in order of preference',
  'tracks.settings.subtitles': 'Subtitles, in order of preference',
  'tracks.settings.auto': 'Subtitles for other languages',
  'tracks.settings.auto.hint':
    'When the sound isn’t in one of your languages, subtitles turn on by themselves.',
  'tracks.settings.manual.hint': 'Used when you turn subtitles on in the player.',
  'tracks.settings.footer':
    'Changes apply from the next film or channel. A track you pick in the player is remembered for that title and wins over these orders.',
  /** Announced after a move (05 §4.12.2: "Français, 2 of 3"). */
  'tracks.settings.place': (name: string, place: string, of: string) =>
    `${name}, ${place} of ${of}`,
  /** Announced after the switch changed (05 §4.12: "Autoplay next episode, on"). */
  'tracks.settings.on': (label: string) => `${label}, on`,
  'tracks.settings.off': (label: string) => `${label}, off`,
  'tracks.settings.unsaved': 'This changed for now, but this device didn’t keep it.',

  /** US-44 AC9, on a detail page (05 §4.18). */
  'tracks.notice': 'Subtitles may not show on this device.',

  /** A subtitle file from the device (PLY-07a): the Subtitles menu's last row, and its toasts. */
  'tracks.file.load': 'Load a subtitle file…',
  'tracks.file.added': (name: string) => `Subtitles added: ${isolate(name)}`,
  'tracks.file.large': 'This file is too large for subtitles. Choose one under 2 MB.',
  'tracks.file.empty': 'No subtitles found in this file. Choose an .srt or .vtt file.',
  'tracks.file.unreadable': 'This file couldn’t be read. Try another one.',
  'tracks.file.unloaded':
    'Part of Salon didn’t load. Check this device’s connection to the home server, then choose the file again.',
  'tracks.file.unsupported': 'Subtitles from a file can’t show on this film.',
  /** The file's timing, under the menu's options while its subtitles are on (PLY-07a). */
  'tracks.timing': 'Timing',
  'tracks.timing.earlier': '−0.5 s',
  'tracks.timing.later': '+0.5 s',
  /** The offset now: "+1.5", "−0.5", "0", in seconds. */
  'tracks.timing.value': (seconds: string) => `${seconds} s`,
  'tracks.timing.hint': 'Subtitles too early: +0.5 s. Too late: −0.5 s.',
};
