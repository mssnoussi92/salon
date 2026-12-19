// A fake SourceProvider for the controller's specs, and the DataClient slice that carries it to
// the main thread (PLY-01a design PR; DESIGN.md §12). The real provider lives in the data worker
// (ADR-0008); the controller only ever calls `DataClient.resolvePlayback(accountId, target, prefs)`,
// which `resolverFor` plays. Placeholders only (AGENTS.md rule 2): http://provider.example:8080,
// USER, PASS. Test code only.
import type { AccountId, AppError, SourceKey } from '../../../domain/index.ts';
import { AppFailure, sourceKeyOf } from '../../../domain/index.ts';
import type {
  PlaybackPrefs,
  PlaybackSource,
  PlayTarget,
  SourceProvider,
} from '../../../ports/index.ts';
import type { PlaybackResolver } from '../types.ts';

export const FAKE_ORIGIN = 'http://provider.example:8080';
const FAKE_SECRETS: readonly string[] = ['USER', 'PASS'];

const PATHS: Readonly<Record<PlayTarget['kind'], string>> = {
  live: 'live',
  movie: 'movie',
  episode: 'series',
};

/** The original URL the Xtream adapter builds, with the placeholder account (03 §4.5). */
export function fakeSourceFor(target: PlayTarget, prefs: PlaybackPrefs): PlaybackSource {
  const live = target.kind === 'live';
  const container = live ? prefs.liveFormat : (target.container ?? 'mp4');
  return {
    url: `${FAKE_ORIGIN}/${PATHS[target.kind]}/USER/PASS/${target.id}.${container}`,
    mode: live ? 'live' : 'vod',
    container,
  };
}

interface Held {
  readonly go: () => void;
}

/** The provider calls the controller needs: `resolvePlayback` and the redaction list. */
export type FakeProviderSlice = Pick<
  SourceProvider,
  'type' | 'sourceKey' | 'resolvePlayback' | 'secretsForRedaction'
>;

export class FakeSourceProvider implements FakeProviderSlice {
  readonly type = 'xtream';
  readonly sourceKey: SourceKey = sourceKeyOf('xtream', {
    scheme: 'http',
    host: 'provider.example',
    port: 8080,
  });
  /** Every call, in order: what was asked, never the URL. */
  readonly calls: { readonly target: PlayTarget; readonly prefs: PlaybackPrefs }[] = [];
  /** While true, each call waits for `releaseHeld()` (a slow worker round trip). */
  hold = false;
  private failures: AppError[] = [];
  private held: Held[] = [];

  /** The next call rejects with this AppError (an AppFailure, as every provider method does). */
  failNext(error: AppError): void {
    this.failures = [...this.failures, error];
  }

  /** Calls waiting while `hold` was true. */
  get heldCount(): number {
    return this.held.length;
  }

  /** Lets every held call go on. */
  releaseHeld(): void {
    const held = this.held;
    this.held = [];
    for (const h of held) h.go();
  }

  resolvePlayback(target: PlayTarget, prefs: PlaybackPrefs): Promise<PlaybackSource> {
    this.calls.push({ target, prefs });
    const [failure, ...rest] = this.failures;
    this.failures = rest;
    const answer = (): Promise<PlaybackSource> =>
      failure === undefined
        ? Promise.resolve(fakeSourceFor(target, prefs))
        : Promise.reject(new AppFailure(failure));
    if (!this.hold) return answer();
    return new Promise<void>((resolve) => {
      this.held.push({ go: resolve });
    }).then(answer);
  }

  secretsForRedaction(): readonly string[] {
    return FAKE_SECRETS;
  }
}

/** The DataClient as the controller sees it: the account picks the session, here one provider. */
export function resolverFor(
  provider: FakeProviderSlice,
  accounts: AccountId[] = [],
): PlaybackResolver {
  return {
    resolvePlayback(accountId, target, prefs) {
      accounts.push(accountId);
      return provider.resolvePlayback(target, prefs);
    },
  };
}
