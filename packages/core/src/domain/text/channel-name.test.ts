// The marks around a name, and the headings among the channels (CHORE-NAMES-20). Every name is
// invented; only the shapes are the ones providers write (ADR-0001).
import { describe, expect, it } from 'vitest';
import { channelTitleOf, isHeading } from './channel-name.ts';
import { withoutMarks } from './marks.ts';

const NAME = 'Larkhollow News';

describe('the marks around a name', () => {
  it.each([
    ['↺ Larkhollow News', NAME],
    ['Larkhollow News ↺', NAME],
    ['Larkhollow News ✅✅', NAME],
    ['Larkhollow News✅', NAME],
    ['🔴 Larkhollow News', NAME],
    ['🔴 ⚽️ Larkhollow News', NAME],
    ['◉ Larkhollow News', NAME],
    ['▶ Larkhollow News', NAME],
    // The variation selector that follows a sign goes with it; so does what joins two emoji.
    ['▶\uFE0F Larkhollow News', NAME],
    ['▶\uFE0E Larkhollow News ⏺\uFE0F', NAME],
    ['👨\u200D🚀 Larkhollow News', NAME],
    ['★ Larkhollow News ★', NAME],
    ['• Larkhollow News', NAME],
    ['≡ Larkhollow News ⋆', NAME],
    ['\u200E↺\u200E Larkhollow News', NAME],
    ['↺ أخبار لاركهولو', 'أخبار لاركهولو'],
    // Beside a separator: what is before it is a code, or nothing.
    ['FR | ↺ Larkhollow News', 'FR | Larkhollow News'],
    ['FR: ↺ Larkhollow News HD', 'FR: Larkhollow News HD'],
    ['FR - ↺ Larkhollow News', 'FR - Larkhollow News'],
    ['|FR|↺Larkhollow News', '|FR| Larkhollow News'],
    ['[FR] ↺ Larkhollow News', '[FR] Larkhollow News'],
    ['Larkhollow News ✅ | FHD', 'Larkhollow News | FHD'],
    ['Larkhollow News ✅ (Backup)', 'Larkhollow News (Backup)'],
    // The separator that divided the mark from the name goes with it.
    ['↺ | Larkhollow News', NAME],
    ['Larkhollow News - ✅', NAME],
  ])('%s', (raw, clean) => {
    expect(withoutMarks(raw)).toBe(clean);
    expect(channelTitleOf(raw)).toBe(clean);
    expect(isHeading(raw)).toBe(false);
  });

  it.each([
    'Larkhollow News',
    '  Larkhollow   News ',
    // Between two words a sign is the title's.
    'Lucky ☆ Umbrella',
    'Lucky☆Umbrella',
    'Umbrella → Court',
    // It stands for a word, a letter or a number.
    'I ♥ Umbrella',
    'Umbrella, I ♥',
    'Umbrella ❤️',
    'Umbrella 💛',
    // Unicode has its hearts in five places.
    'Umbrella 🖤',
    'Umbrella 🧡',
    'Umbrella 🤍',
    'Umbrella 🤎',
    'Umbrella 🩵',
    'Umbrella 🩶',
    'Umbrella 🩷',
    '🖤 Umbrella',
    // A heart on fire, a mending one: a second sign is joined to the heart.
    'Umbrella ❤️\u200D🔥',
    'Umbrella ❤️\u200D🩹',
    'Umbrella in C♯',
    'Umbrella ✚',
    'Umbrella ➕',
    'Umbrella ①',
    // Infinity, the sign and the emoji, and what else mathematics reads as a word.
    'Umbrella ∞',
    '∞ Umbrella',
    'Umbrella ♾\uFE0F',
    'Umbrella √',
    'Umbrella ∑',
    'Umbrella ≠',
    'Umbrella ∆',
    '🆕 Umbrella',
    'Umbrella™',
    'Umbrella ½',
    // It says what no field says.
    '🇹🇳 Larkhollow News',
    '🔞 Larkhollow',
    // ASCII says too many things.
    '#1 Umbrella',
    'Umbrella*',
    'Umbrella+',
    'Umbrella #',
    '...Umbrella...',
    '¿Umbrella?',
    '«Umbrella»',
    // A name is never left empty.
    '★',
    '↺ ✅',
    '★ | ✅',
    '',
  ])('%j stays whole', (raw) => {
    expect(withoutMarks(raw)).toBe(raw);
    expect(channelTitleOf(raw)).toBe(raw);
  });

  it('leave a channel its number: a star beside it is no rating, as it may be in a film’s name', () => {
    expect(channelTitleOf('★ Larkhollow Sport 1 ★')).toBe('Larkhollow Sport 1');
    expect(withoutMarks('★ Larkhollow Sport 1 ★')).toBe('Larkhollow Sport 1 ★');
    expect(channelTitleOf('Larkhollow 5★ | FHD')).toBe('Larkhollow 5 | FHD');
  });

  it('is not kept busy by a hostile name', () => {
    const start = Date.now();
    for (const piece of [
      '★ ',
      '★',
      ' ★a',
      '# ',
      '#',
      '#★ ',
      '- ★ ',
      '★\uFE0F',
      '    ',
      '⚽ -',
      '5★ ',
    ]) {
      for (const end of ['', 'a', 'a★★', 'a##']) {
        channelTitleOf(piece.repeat(300).slice(0, 296) + end);
        channelTitleOf(piece.repeat(500_000) + end);
      }
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('the headings that providers sell as channels', () => {
  it.each([
    ['★☆★ LARKHOLLOW ★☆★', 'LARKHOLLOW'],
    ['##### SPORT #####', 'SPORT'],
    ['=== FR ===', 'FR'],
    ['---- NEWS ----', 'NEWS'],
    ['—— NEWS ——', 'NEWS'],
    ['** Larkhollow **', 'Larkhollow'],
    ['##SPORT##', 'SPORT'],
    ['# # SPORT # #', 'SPORT'],
    ['•●★ SPORT ★●•', 'SPORT'],
    ['▬▬▬▬ رياضة ▬▬▬▬', 'رياضة'],
    ['═══ NEWS ═══', 'NEWS'],
    ['  ##### SPORT #####  ', 'SPORT'],
    // Turned round at the other end, or in the same order.
    ['►► NEWS ◄◄', 'NEWS'],
    ['<<< NEWS >>>', 'NEWS'],
    ['>>> NEWS >>>', 'NEWS'],
    ['★☆ NEWS ★☆', 'NEWS'],
    // One sign more on a side, or an emoji beside the word.
    ['##### SPORT ####', 'SPORT'],
    ['##### ⚽ SPORT #####', 'SPORT'],
    ['★\uFE0F★\uFE0F SPORT ★★', 'SPORT'],
    // What it says may be anything, a channel's words too.
    ['##### FR: LARKHOLLOW HD #####', 'FR: LARKHOLLOW HD'],
    ['---- FR - NEWS ----', 'FR - NEWS'],
    ['#### 🇫🇷 FR ####', '🇫🇷 FR'],
  ])('%s', (raw, clean) => {
    expect(isHeading(raw)).toBe(true);
    expect(channelTitleOf(raw)).toBe(clean);
  });

  it.each(['############', '------------', '★☆★☆★', '= = = =', '★★★★'])(
    '%s, a line of ornaments: a heading that says nothing, so its raw name shows',
    (raw) => {
      expect(isHeading(raw)).toBe(true);
      expect(channelTitleOf(raw)).toBe(raw);
    },
  );

  it.each([
    NAME,
    'FR | Larkhollow Sport HD',
    // One sign at each end, or on one side only.
    '- NEWS -',
    '* Larkhollow *',
    '★ Larkhollow ★',
    '✅✅ Larkhollow',
    'Larkhollow ✅✅',
    '-- Larkhollow',
    '#1 Larkhollow #1',
    // Two different ones.
    '### Larkhollow ***',
    '★☆ Larkhollow ●●',
    // The ornament comes again: it goes around words of the name, not around the name.
    '**FR** Larkhollow **HD**',
    '==FR== Larkhollow ==HD==',
    // Pipes are brackets, and these end names.
    '||FR|| Larkhollow ||HD||',
    '|| Larkhollow ||',
    '++ Larkhollow ++',
    '..Larkhollow..',
    '!! Larkhollow !!',
    '((Larkhollow))',
    '[[ Larkhollow ]]',
    '♥♥ Larkhollow ♥♥',
    '∞∞ Larkhollow ∞∞',
    '🖤🖤 Larkhollow 🖤🖤',
    // Too few to be a line.
    '---',
    '★',
    '',
    ' ',
    '4718',
    '24/7',
  ])('%j is not surely one', (raw) => {
    expect(isHeading(raw)).toBe(false);
  });

  it('is none past the length of a name', () => {
    expect(isHeading(`## ${'a'.repeat(294)} ##`)).toBe(true);
    expect(isHeading(`## ${'a'.repeat(295)} ##`)).toBe(false);
  });
});
