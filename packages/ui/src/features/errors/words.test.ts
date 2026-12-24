// The error words (US-51a; US-51 AC1; 05 §4.14.2, §7.6): every condition, action and operation has
// words in both languages, and no title or sentence is empty, says "Error" or shows a code, for
// every code, operation and context.
import { describeError, ERROR_ACTIONS, type ErrorContext } from '@salon/core/app';
import { appError, ERROR_CODES, OPERATION_IDS } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en.ts';
import { fr } from '../../i18n/fr.ts';
import { createTranslator } from '../../i18n/translator.ts';
import { errorsEn } from './messages.en.ts';
import { errorsFr } from './messages.fr.ts';
import { labelFor, wordsFor } from './test-support.ts';
import { actionLabel, errorWords } from './words.ts';

const CONTEXTS: readonly ErrorContext[] = [
  {},
  { tv: true },
  { live: true },
  { afterPlay: true },
  { live: true, afterPlay: true, tv: true },
  { expiresAt: Date.UTC(2026, 11, 7, 20, 40), maxConnections: 2, container: 'mkv' },
];

const translators = [createTranslator('en', en), createTranslator('fr', fr)];

/** French typography (05 §7.6): a narrow no-break space before ? ! : ; (an address or a time aside). */
const frenchSpacing = (text: string): boolean =>
  !/[^\u202f][?!:;]/.test(text.replace(/http:\/\/\S+|\d{1,2}:\d{2}/g, ''));

describe('the error words', () => {
  it('words every code, operation and context in both languages, never "Error" or a code (US-51 AC1)', () => {
    for (const translator of translators) {
      for (const code of ERROR_CODES) {
        for (const op of OPERATION_IDS) {
          for (const context of CONTEXTS) {
            const words = errorWords(describeError(appError(code, op), context), translator);
            const where = `${translator.locale} ${code} ${op} ${JSON.stringify(context)}`;
            // The title never says "Error"; neither shows a code (codes go under Details).
            expect(words.title, where).not.toMatch(/\berror\b|\berreur\b/i);
            for (const text of [words.title, words.sentence]) {
              expect(text.trim(), where).not.toBe('');
              expect(text, where).not.toMatch(/[A-Z]{2,}_[A-Z]|^errors\./);
              expect(translator.locale !== 'fr' || frenchSpacing(text), where).toBe(true);
            }
          }
        }
      }
    }
  });

  it('labels every action in both languages', () => {
    for (const action of ERROR_ACTIONS) {
      expect(labelFor(action).trim(), action).not.toBe('');
      expect(labelFor(action, 'fr').trim(), action).not.toBe('');
    }
    expect(labelFor('retry')).toBe('Try again');
    expect(labelFor('retry', 'fr')).toBe('Réessayer');
  });

  it('labels a format failure’s Try again as the film page does (US-28 AC4, US-51b)', () => {
    const [english, french] = translators;
    if (english === undefined || french === undefined) throw new Error('no translators');
    expect(actionLabel('retry', english, 'format-unsupported')).toBe('Try here anyway');
    expect(actionLabel('retry', french, 'format-unsupported')).toBe('Essayer ici quand même');
    expect(actionLabel('retry', french, 'no-picture')).toBe('Essayer ici quand même');
    expect(actionLabel('back', english, 'format-unsupported')).toBe('Back');
    expect(actionLabel('retry', english, 'provider-down')).toBe('Try again');
  });

  it('has the same keys in both catalogues', () => {
    expect(Object.keys(errorsFr).sort()).toEqual(Object.keys(errorsEn).sort());
  });

  it('writes 05 §4.14.2’s words, with the facts it has', () => {
    expect(wordsFor(appError('AUTH_REFUSED', 'check-account'))).toEqual({
      title: 'Login refused',
      sentence: 'The provider refused this username or password.',
    });
    // OD-10 (amended): the refusal is the fact; the reported number is a hint, never the limit.
    expect(wordsFor(appError('ACCOUNT_BUSY', 'play')).sentence).toBe(
      'Your provider won’t accept another screen on this account right now. Stop watching on another device, then try again.',
    );
    expect(wordsFor(appError('ACCOUNT_BUSY', 'play'), { maxConnections: 1 }).sentence).toBe(
      'Your provider won’t accept another screen on this account right now. The account reports 1 screen at a time. Stop watching on another device, then try again.',
    );
    expect(wordsFor(appError('ACCOUNT_BUSY', 'play'), { maxConnections: 2 }).sentence).toContain(
      'The account reports 2 screens at a time.',
    );
    expect(wordsFor(appError('ACCOUNT_BUSY', 'play'), {}, 'fr').sentence).toBe(
      'Votre fournisseur n’accepte pas d’autre écran sur ce compte pour l’instant. Arrêtez la lecture sur un autre appareil, puis réessayez.',
    );
    expect(
      wordsFor(appError('ACCOUNT_BUSY', 'play'), { maxConnections: 1 }, 'fr').sentence,
    ).toContain('Le compte annonce 1 écran à la fois.');
    expect(
      wordsFor(appError('ACCOUNT_BUSY', 'play'), { maxConnections: 3 }, 'fr').sentence,
    ).toContain('Le compte annonce 3 écrans à la fois.');
    expect(wordsFor(appError('PROVIDER_DOWN', 'play', { httpStatus: 521 })).sentence).toBe(
      'Their server answered with an error (521). This isn’t a problem with this device.',
    );
    expect(wordsFor(appError('FORMAT_UNSUPPORTED', 'play'), { container: 'mkv' }).sentence).toBe(
      'This video is MKV, which this device can’t play.',
    );
    // The sound without the picture (CHORE-CARDS-18): the container isn't why, so it isn't named.
    const noPicture = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
    expect(wordsFor(noPicture, { container: 'mp4' })).toEqual({
      title: 'Sound, but no picture',
      sentence: 'This device plays the sound of this video, but can’t show its picture in Salon.',
    });
    expect(wordsFor(noPicture, { container: 'mp4', tv: true }, 'fr')).toEqual({
      title: 'Du son, mais pas d’image',
      sentence:
        'Ce téléviseur lit le son de cette vidéo, mais ne peut pas en afficher l’image dans Salon.',
    });
    const expired = wordsFor(appError('ACCOUNT_EXPIRED', 'check-account'), {
      expiresAt: new Date(2026, 11, 7, 21, 40).getTime(),
    });
    expect(expired.sentence).toBe('This account expired on Mon 7 Dec, 21:40.');
    expect(wordsFor(appError('ACCOUNT_EXPIRED', 'check-account')).sentence).toBe(
      'The provider says this account has expired.',
    );
  });

  it('says where a category failed to load in the area’s own words (05 §4.14.2)', () => {
    const error = appError('PROVIDER_UNREACHABLE', 'load-category');
    expect(wordsFor(error, {}, 'en', 'Couldn’t load Action')).toEqual({
      title: 'Couldn’t load Action',
      sentence: 'The provider didn’t answer in time.',
    });
    // An account's own title says more than the area's.
    expect(wordsFor(appError('ACCOUNT_EXPIRED', 'load-category'), {}, 'en', 'x').title).toBe(
      'Account expired',
    );
    // The account check isn't about an area: the provider's own words.
    expect(wordsFor(appError('PROVIDER_UNREACHABLE', 'check-account')).sentence).toBe(
      'Check this device’s internet connection, or try again in a few minutes.',
    );
  });

  it('names the operation for anything else (03 §6.1, M9)', () => {
    expect(wordsFor(appError('UNKNOWN', 'load-category')).title).toBe(
      'Couldn’t open this category',
    );
    expect(wordsFor(appError('UNKNOWN', 'play')).title).toBe('Couldn’t play this');
    expect(wordsFor(appError('UNKNOWN', 'play'), {}, 'fr').title).toBe('Lecture impossible');
  });

  it('keeps "This video stopped" after a first frame, and names the TV for the byte guard', () => {
    const failed = appError('STREAM_FAILED', 'play');
    expect(wordsFor(failed, { afterPlay: true }).title).toBe('This video stopped');
    expect(wordsFor(failed, { afterPlay: true }).sentence).not.toMatch(/didn’t start/);
    expect(wordsFor(failed, { live: true, afterPlay: true }).title).toBe(
      'This channel isn’t playing',
    );
    const big = appError('CATEGORY_TOO_LARGE', 'load-category');
    expect(wordsFor(big, { tv: true }).title).toBe('This category is too big to open on this TV');
    expect(wordsFor(big, { tv: true, live: true }, 'fr').sentence).toContain(
      'plus de chaînes que ce téléviseur',
    );
  });
});
