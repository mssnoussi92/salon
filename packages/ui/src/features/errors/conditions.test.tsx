// Each playback and catalogue condition in its place (US-51b; 07 §4.3 row 46; PRD US-51; 05
// §4.14.2): the AppError the fixture panel gives (core/app/errors/conditions.test.ts drives the
// Xtream provider over FixtureTransport and the real failure classifier to each one), shown
// through AppErrorPanel as a grid, a detail page and the player show it, with 05's words and
// actions in English and French, the account's facts as the root passes them (its last status),
// and the offline panel's own Try again. Placeholders only (AGENTS.md rule 2).
import type { ErrorAction, ErrorContext } from '@salon/core/app';
import { appError, type AccountStatus, type AppError } from '@salon/core/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { sync } from '../../components/test-support.tsx';
import { closePanelPages, panelPage, type PanelPage } from './panel.test-support.tsx';
import { labelFor, wordsFor } from './test-support.ts';

afterEach(closePanelPages);

type Place = 'list' | 'detail' | 'player';
type Language = 'en' | 'fr';

/** What each screen passes (browse's grid, the film page, the player's panel on the desktop). */
const HANDLERS: Readonly<Record<Place, readonly ErrorAction[]>> = {
  list: ['retry', 'back'],
  detail: ['retry', 'back'],
  player: ['open-external', 'retry', 'back'],
};

/** The grid's own title where the condition lets it (05 §4.14.2 "Couldn't load ‹Action›"). */
const SUBJECT = { en: 'Couldn’t load Action', fr: 'Impossible de charger Action' } as const;
const DETAILS = { en: 'Details', fr: 'Détails' } as const;

/** The fixture panel's answers, as core/app/errors/conditions.test.ts pins them. */
const ACTIVE: AccountStatus = { state: 'active', maxConnections: 1, checkedAt: 0 };
/** `account/expired.json`'s `exp_date`: Mon 30 Nov 2026, in ms. */
const EXPIRES_AT = 1_796_083_200_000;
const EXPIRED: AccountStatus = {
  state: 'expired',
  expiresAt: EXPIRES_AT,
  maxConnections: 1,
  checkedAt: 0,
};

interface Shown {
  readonly page: PanelPage;
  readonly pressed: Partial<Record<ErrorAction, number>>;
}

/** `error` through AppErrorPanel as `place`'s screen shows it, the account's status as given. */
function show(
  error: AppError,
  place: Place,
  language: Language,
  options: { readonly status?: AccountStatus | null; readonly context?: ErrorContext } = {},
): Shown {
  const page = panelPage('desktop', language);
  sync(() => page.status.set(options.status ?? null));
  const pressed: Partial<Record<ErrorAction, number>> = {};
  const on: Partial<Record<ErrorAction, () => void>> = {};
  for (const action of HANDLERS[place]) {
    on[action] = () => {
      pressed[action] = (pressed[action] ?? 0) + 1;
    };
  }
  page.show({
    error,
    on,
    ...(place === 'list' ? { title: SUBJECT[language] } : {}),
    ...(place === 'player' ? { labels: { 'open-external': 'Copy stream link' } } : {}),
    ...(options.context === undefined ? {} : { context: options.context }),
  });
  return { page, pressed };
}

/** The title, the sentence and the buttons the page shows. */
function screen(page: PanelPage): { title: string; sentence: string; buttons: string[] } {
  return {
    title: page.host.querySelector('h2')?.textContent ?? '',
    sentence: page.host.querySelector('h2 + p')?.textContent ?? '',
    buttons: page.buttons(),
  };
}

/** What US-51a's words say for `error` in `place` (the expected text). */
function expected(error: AppError, place: Place, language: Language, context: ErrorContext = {}) {
  return wordsFor(error, context, language, place === 'list' ? SUBJECT[language] : undefined);
}

const LANGUAGES = ['en', 'fr'] as const;

describe('the catalogue conditions in a grid, Live TV’s list and a detail page', () => {
  it('device offline: Try again, and again by itself once the device is back (03 §6.1)', () => {
    const error = appError('DEVICE_OFFLINE', 'load-category');
    for (const language of LANGUAGES) {
      const { page, pressed } = show(error, 'list', language);
      const shown = screen(page);
      expect(shown).toMatchObject(expected(error, 'list', language));
      expect(shown.buttons).toEqual([labelFor('retry', language), DETAILS[language]]);
      sync(() => page.online.set(false));
      expect(pressed.retry).toBeUndefined();
      sync(() => page.online.set(true));
      expect(pressed.retry).toBe(1);
    }
    // The grid's own title (US-51a: the condition lets it), the offline sentence under it.
    expect(screen(show(error, 'list', 'en').page)).toMatchObject({
      title: 'Couldn’t load Action',
      sentence: 'Reconnect to the internet. You can still browse what was already loaded.',
    });
    // The player has no title of its own: the condition's.
    expect(screen(show(appError('DEVICE_OFFLINE', 'play'), 'player', 'en').page).title).toBe(
      'This device is offline',
    );
  });

  it('provider unreachable or no answer in time: the grid’s own title, Try again', () => {
    const error = appError('PROVIDER_UNREACHABLE', 'load-category');
    expect(screen(show(error, 'list', 'en').page)).toEqual({
      title: 'Couldn’t load Action',
      sentence: 'The provider didn’t answer in time.',
      buttons: ['Try again', 'Details'],
    });
    expect(screen(show(error, 'list', 'fr').page)).toEqual({
      title: 'Impossible de charger Action',
      sentence: 'Le fournisseur n’a pas répondu à temps.',
      buttons: ['Réessayer', 'Détails'],
    });
  });

  it('provider down: its status in the words, Try again only, no retry by itself', () => {
    for (const status of [503, 521]) {
      const error = appError('PROVIDER_DOWN', 'load-category', { httpStatus: status });
      const { page, pressed } = show(error, 'list', 'en');
      expect(screen(page)).toEqual({
        title: 'Couldn’t load Action',
        sentence: `Their server answered with an error (${String(status)}). This isn’t a problem with this device.`,
        buttons: ['Try again', 'Details'],
      });
      sync(() => page.online.set(false));
      sync(() => page.online.set(true));
      expect(pressed.retry).toBeUndefined();
      expect(screen(show(error, 'list', 'fr').page).sentence).toBe(
        `Son serveur a répondu par une erreur (${String(status)}). Le problème ne vient pas de cet appareil.`,
      );
    }
  });

  it('a login the provider refuses on a list: the account’s own title, Try again', () => {
    const error = appError('AUTH_REFUSED', 'load-category');
    expect(screen(show(error, 'list', 'en').page)).toEqual({
      title: 'Login refused',
      sentence: 'The provider refused this username or password.',
      buttons: ['Try again', 'Details'],
    });
    expect(screen(show(error, 'list', 'fr').page).title).toBe('Connexion refusée');
  });

  it('a detail page the provider can’t give: Try again (the page keeps its own Back)', () => {
    const error = appError('PROVIDER_DOWN', 'load-detail', { httpStatus: 503 });
    for (const language of LANGUAGES) {
      const shown = screen(show(error, 'detail', language).page);
      expect(shown).toMatchObject(expected(error, 'detail', language));
      expect(shown.buttons).toEqual([labelFor('retry', language), DETAILS[language]]);
    }
    // A title the provider removed: Back, the only way on (03 §6.1).
    const removed = screen(show(appError('TITLE_REMOVED', 'load-detail'), 'detail', 'en').page);
    expect(removed).toMatchObject({ title: 'No longer available', buttons: ['Back', 'Details'] });
  });
});

describe('the playback conditions in the player’s panel', () => {
  it('account busy: the screens the account reports, from its last check; Try again, Back', () => {
    const error = appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 });
    expect(screen(show(error, 'player', 'en', { status: ACTIVE }).page)).toEqual({
      title: 'Account in use',
      sentence:
        'Your provider won’t accept another screen on this account right now. The account reports 1 screen at a time. Stop watching on another device, then try again.',
      buttons: ['Try again', 'Back', 'Details'],
    });
    const fr = screen(show(error, 'player', 'fr', { status: ACTIVE }).page);
    expect(fr.title).toBe('Compte déjà utilisé');
    expect(fr.sentence).toContain('Le compte annonce 1 écran à la fois.');
    expect(fr.buttons).toEqual(['Réessayer', 'Retour', 'Détails']);
    // No status known yet: the sentence without the number.
    expect(screen(show(error, 'player', 'en').page).sentence).not.toContain('reports');
  });

  it('account expired: its date from the account check, Try again and Back', () => {
    const error = appError('ACCOUNT_EXPIRED', 'play');
    for (const language of LANGUAGES) {
      const shown = screen(show(error, 'player', language, { status: EXPIRED }).page);
      expect(shown).toMatchObject(expected(error, 'player', language, { expiresAt: EXPIRES_AT }));
      expect(shown.buttons.slice(0, 2)).toEqual([
        labelFor('retry', language),
        labelFor('back', language),
      ]);
    }
    expect(screen(show(error, 'player', 'en', { status: EXPIRED }).page).sentence).toMatch(
      /^This account expired on \w{3} \d{1,2} \w{3}, \d{2}:\d{2}\.$/,
    );
    expect(screen(show(error, 'player', 'fr', { status: EXPIRED }).page).sentence).toMatch(
      /^Ce compte a expiré le /,
    );
  });

  it('account disabled or banned: "Account disabled"', () => {
    const error = appError('ACCOUNT_DISABLED', 'play');
    expect(screen(show(error, 'player', 'en').page).title).toBe('Account disabled');
    expect(screen(show(error, 'player', 'fr').page).title).toBe('Compte désactivé');
  });

  it('title removed: "No longer available", Back only', () => {
    const error = appError('TITLE_REMOVED', 'play', { httpStatus: 404 });
    expect(screen(show(error, 'player', 'en').page)).toEqual({
      title: 'No longer available',
      sentence: 'The provider has removed this title.',
      buttons: ['Back', 'Details'],
    });
    expect(screen(show(error, 'player', 'fr').page)).toMatchObject({
      title: 'Ce titre n’est plus disponible',
      buttons: ['Retour', 'Détails'],
    });
    // A channel: its own word.
    const live = { context: { live: true } };
    expect(screen(show(error, 'player', 'en', live).page).sentence).toBe(
      'The provider has removed this channel.',
    );
    expect(screen(show(error, 'player', 'fr', live).page)).toMatchObject({
      title: 'Cette chaîne n’est plus disponible',
      sentence: 'Le fournisseur l’a retirée.',
    });
  });

  it('provider down or unreachable: their own words, Try again and Back', () => {
    const down = appError('PROVIDER_DOWN', 'play', { httpStatus: 503 });
    expect(screen(show(down, 'player', 'en').page)).toEqual({
      title: 'The provider is having problems',
      sentence: 'Their server answered with an error (503). This isn’t a problem with this device.',
      buttons: ['Try again', 'Back', 'Details'],
    });
    const unreachable = appError('PROVIDER_UNREACHABLE', 'play');
    expect(screen(show(unreachable, 'player', 'en').page)).toMatchObject({
      title: 'Can’t reach the provider',
      sentence: 'Check this device’s internet connection, or try again in a few minutes.',
    });
  });

  it('device offline: Play shows it, and plays again by itself once the device is back', () => {
    const error = appError('DEVICE_OFFLINE', 'play');
    for (const language of LANGUAGES) {
      const { page, pressed } = show(error, 'player', language);
      expect(screen(page)).toMatchObject(expected(error, 'player', language));
      sync(() => page.online.set(false));
      sync(() => page.online.set(true));
      expect(pressed.retry).toBe(1);
    }
  });

  it('a format this device can’t play: its container, another app, Try here anyway, Back', () => {
    const error = appError('FORMAT_UNSUPPORTED', 'play');
    const context = { container: 'mkv' };
    expect(screen(show(error, 'player', 'en', { context }).page)).toEqual({
      title: 'Can’t play this format here',
      sentence: 'This video is MKV, which this device can’t play.',
      buttons: ['Copy stream link', 'Try here anyway', 'Back', 'Details'],
    });
    expect(screen(show(error, 'player', 'fr', { context }).page)).toEqual({
      title: 'Impossible de lire ce format ici',
      sentence: 'Cette vidéo est au format MKV, que cet appareil ne sait pas lire.',
      buttons: ['Copy stream link', 'Essayer ici quand même', 'Retour', 'Détails'],
    });
  });

  it('never shows the account, the host or a stream path, Details open (US-51 AC3)', () => {
    const errors = [
      appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 }),
      appError('ACCOUNT_EXPIRED', 'play'),
      appError('PROVIDER_DOWN', 'load-category', { httpStatus: 521 }),
      appError('FORMAT_UNSUPPORTED', 'play'),
    ];
    for (const error of errors) {
      const { page } = show(error, 'player', 'en', { status: EXPIRED });
      page.focus('panel.details');
      page.press('ok');
      expect(page.host.textContent).toContain(error.code);
      expect(page.host.textContent).not.toMatch(/USER|PASS|provider\.example|\/movie\/|\/live\//);
    }
  });
});
