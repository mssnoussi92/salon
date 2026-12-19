// Subtitles from outside the stream, as text (PLY-07a; DESIGN.md §10.2): SubRip and WebVTT read
// into cues, and cues written back as WebVTT with the timing offset. Every line below is written
// for the test: no real film's subtitles.
import { describe, expect, it } from 'vitest';
import { cueTextOf, parseSubtitles, toWebVtt } from './subtitles.ts';
import type { SubtitleCue } from './types.ts';

const SRT = [
  '1',
  '00:00:01,000 --> 00:00:02,500',
  'Bonjour, voici une ligne.',
  '',
  '2',
  '00:00:03,250 --> 00:00:05,000',
  'Deux lignes,',
  'pour voir.',
  '',
].join('\r\n');

describe('parseSubtitles: SubRip (PLY-07a)', () => {
  it('reads comma decimals, drops the numbering, keeps the lines of a cue', () => {
    expect(parseSubtitles(SRT)).toEqual([
      { start: 1, end: 2.5, text: 'Bonjour, voici une ligne.' },
      { start: 3.25, end: 5, text: 'Deux lignes,\npour voir.' },
    ]);
  });

  it('reads the hours left out, a short fraction, none at all, and a lone CR or LF', () => {
    const text = '1\r01:02,5 --> 01:04\rUne\r\r2\n1:00:00.05 --> 1:00:01.100\nDeux\n';
    expect(parseSubtitles(text)).toEqual([
      { start: 62.5, end: 64, text: 'Une' },
      { start: 3600.05, end: 3601.1, text: 'Deux' },
    ]);
  });

  it('takes a number just above the next timing line as that cue’s number, not words', () => {
    const text = [
      '1',
      '00:00:01,000 --> 00:00:02,000',
      'Sans ligne vide',
      '2',
      '00:00:03,000 --> 00:00:04,000',
      '42',
    ].join('\n');
    expect(parseSubtitles(text)).toEqual([
      { start: 1, end: 2, text: 'Sans ligne vide' },
      { start: 3, end: 4, text: '42' },
    ]);
  });

  it('drops the BOM, cues with no words, cues that end before they start; sorts by start', () => {
    const text = [
      '\uFEFF1',
      '00:00:09,000 --> 00:00:10,000',
      'Plus tard',
      '',
      '2',
      '00:00:05,000 --> 00:00:04,000',
      'À l’envers',
      '',
      '3',
      '00:00:06,000 --> 00:00:07,000',
      '{\\an8}<i></i>',
      '',
      '4',
      '00:00:01,000 --> 00:00:02,000',
      'Plus tôt',
      '',
      '5',
      '00:00:01,000 --> 00:00:03,000',
      'En même temps',
    ].join('\n');
    expect(parseSubtitles(text).map((c) => c.text)).toEqual([
      'Plus tôt',
      'En même temps',
      'Plus tard',
    ]);
  });

  it('finds nothing in a text with no timing line', () => {
    expect(parseSubtitles('')).toEqual([]);
    expect(parseSubtitles('Juste du texte\n\nEt encore\n')).toEqual([]);
    expect(parseSubtitles('00:00:01 -> 00:00:02\nflèche courte\n')).toEqual([]);
  });
});

describe('parseSubtitles: WebVTT (PLY-07a)', () => {
  it('skips the header, notes, identifiers and cue settings', () => {
    const text = [
      'WEBVTT - un essai',
      '',
      'NOTE écrit pour le test',
      '',
      'intro',
      '00:01.000 --> 00:02.000 line:0 align:start',
      '<v Narrateur>Une voix</v>',
      '',
      '00:00:03.000 --> 00:00:04.000',
      '<c.jaune>Couleur</c> et <i.fort>style</i>',
      '',
    ].join('\n');
    expect(parseSubtitles(text)).toEqual([
      { start: 1, end: 2, text: 'Une voix' },
      { start: 3, end: 4, text: 'Couleur et <i>style</i>' },
    ]);
  });
});

describe('cueTextOf: the words a cue shows', () => {
  it('keeps <i>, <b> and <u>, in lower case, and drops every other tag, keeping its words', () => {
    expect(cueTextOf(['<I>Penché</I> <b>gras</b> <u>souligné</u>'])).toBe(
      '<i>Penché</i> <b>gras</b> <u>souligné</u>',
    );
    expect(cueTextOf(['<font color="#ffff00">Jaune</font> <span>ici</span>'])).toBe('Jaune ici');
    expect(cueTextOf(['<00:00:01.500>Karaoké'])).toBe('Karaoké');
  });

  it('drops {\\an8}-style codes and makes <br> a new line', () => {
    expect(cueTextOf(['{\\an8}{\\i1}En haut{\\i0}'])).toBe('En haut');
    expect(cueTextOf(['Un<br>Deux<br/>Trois'])).toBe('Un\nDeux\nTrois');
  });

  it('reads the entities a file carries, then escapes &, < and > once', () => {
    expect(cueTextOf(['Tom &amp; Léa &lt;3 &#233;t&#xE9; &nbsp;fin &bogus;'])).toBe(
      'Tom &amp; Léa &lt;3 été \u00A0fin &amp;bogus;',
    );
    expect(cueTextOf(['a < b > c & d'])).toBe('a &lt; b &gt; c &amp; d');
    expect(cueTextOf(['&#0; &#99999999;'])).toBe('&amp;#0; &amp;#99999999;');
  });

  it('trims each line and drops blank ones; nothing left is ""', () => {
    expect(cueTextOf(['  un  ', '   ', ' deux'])).toBe('un\ndeux');
    expect(cueTextOf(['<b> </b>', '{\\an8}'])).toBe('');
  });

  it('keeps Arabic words and their direction marks', () => {
    expect(cueTextOf(['\u200Fمرحبا بكم&rlm;'])).toBe('\u200Fمرحبا بكم\u200F');
  });
});

describe('toWebVtt: one WebVTT file, the offset applied (PLY-07a)', () => {
  const cues: SubtitleCue[] = [
    { start: 0.4, end: 1.5, text: 'Tôt' },
    { start: 3, end: 4.25, text: '<i>Ensuite</i>' },
    { start: 3_725.5, end: 3_727, text: 'Une heure après' },
  ];

  it('writes the header, then each cue as HH:MM:SS.mmm --> HH:MM:SS.mmm and its words', () => {
    expect(toWebVtt(cues)).toBe(
      [
        'WEBVTT',
        '',
        '00:00:00.400 --> 00:00:01.500',
        'Tôt',
        '',
        '00:00:03.000 --> 00:00:04.250',
        '<i>Ensuite</i>',
        '',
        '01:02:05.500 --> 01:02:07.000',
        'Une heure après',
        '',
      ].join('\n'),
    );
  });

  it('moves every cue later by a positive offset', () => {
    expect(toWebVtt(cues, 1.5)).toContain('00:00:01.900 --> 00:00:03.000\nTôt');
    expect(toWebVtt(cues, 1.5)).toContain('01:02:07.000 --> 01:02:08.500');
  });

  it('moves them earlier by a negative one: cut at 0, or left out when they end by then', () => {
    const vtt = toWebVtt(cues, -1.5);
    expect(vtt).not.toContain('Tôt');
    expect(vtt).toContain('00:00:01.500 --> 00:00:02.750\n<i>Ensuite</i>');
    expect(toWebVtt(cues, -1)).toContain('00:00:00.000 --> 00:00:00.500\nTôt');
  });

  it('reads back the cues it writes', () => {
    expect(parseSubtitles(toWebVtt(cues, 0.5))).toEqual(
      cues.map((c) => ({ ...c, start: c.start + 0.5, end: c.end + 0.5 })),
    );
  });
});
