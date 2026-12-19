// The ORIGINAL stream URL of a channel, a film or an episode (CORE-04c; ADR-0004 §1, ADR-0005;
// 03 §3.3, §3.4.1, §4.5; research §2.4). Built from the account without any network call, and
// built again on every call: the engine follows the provider's 302 to a short-lived token, so the
// URL is never cached, stored or logged (AGENTS.md rule 12). `PlaybackSource.url` is the only
// place it lives; the redactor masks its path (`/live|movie|series/<user>/<pass>/`) and the
// encoded credentials (`secretsForRedaction`).
import { fail } from '../../domain/index.ts';
import type { PlaybackPrefs, PlaybackSource, PlayTarget } from '../../ports/index.ts';
import { readContainer } from './lists.ts';
import { isProviderId } from './values.ts';

/** The panel's address (`normaliseServerUrl`'s `baseUrl`: scheme, host and port) and account. */
export interface StreamAccount {
  readonly baseUrl: string;
  readonly username: string;
  readonly password: string;
}

/** research §2.4: `/live/`, `/movie/`, and `/series/` for an episode. */
function streamFolder(kind: unknown): string | undefined {
  switch (kind) {
    case 'live':
      return 'live';
    case 'movie':
      return 'movie';
    case 'episode':
      return 'series';
    default:
      return undefined;
  }
}

const LIVE_FORMATS: readonly unknown[] = ['m3u8', 'ts'];

/**
 * `<baseUrl>/<folder>/<user>/<pass>/<id>.<ext>`: live in the format of `prefs.liveFormat` (the
 * profile's choice), a film or an episode in its own container (`target.container`, from the list
 * or the detail). Rejects with `UNKNOWN` for `play` and fixed `details` when the target can't make
 * a URL: an ID that isn't a provider ID, an unknown kind or live format, a film or episode without
 * a container (no extension is guessed).
 */
export function playbackSource(
  account: StreamAccount,
  target: PlayTarget,
  prefs: PlaybackPrefs,
): PlaybackSource {
  const folder = streamFolder(target.kind);
  if (folder === undefined || !isProviderId(target.id)) {
    throw fail('UNKNOWN', 'play', { details: 'invalid-target' });
  }
  const live = target.kind === 'live';
  const container = live
    ? LIVE_FORMATS.includes(prefs.liveFormat)
      ? prefs.liveFormat
      : undefined
    : readContainer(target.container);
  if (container === undefined) {
    throw fail('UNKNOWN', 'play', { details: live ? 'invalid-live-format' : 'no-container' });
  }
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  return {
    url: `${account.baseUrl}/${folder}/${user}/${pass}/${target.id}.${container}`,
    mode: live ? 'live' : 'vod',
    container,
  };
}
