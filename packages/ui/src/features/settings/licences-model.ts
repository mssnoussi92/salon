// About → Open-source licences (US-54, SET-05; 04 §8): the model of the page that lists the
// open-source packages of this build with their licences. The list is a file of the build
// (tools/licences.ts) that the root reads from the build's own assets, only when this page opens:
// no request to anyone else (US-54 AC1's sentence). Read once per page load, as the version is;
// a failure keeps the page's words and offers Try again (05 §4.14, P6).
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import { parseLicenceList } from './licences.ts';
import type { LicencesState, SettingsShared } from './types.ts';

export interface LicencesModel extends ScreenModel {
  readonly state: ReadableStore<LicencesState>;
  /** Reads the list unless it is known; again after a failure. */
  load(): void;
  /** ‹ Back (05 P4): what the Back key does. */
  back(): void;
}

export function createLicencesModel(ctx: AppContext, shared: SettingsShared): LicencesModel {
  const known = shared.knownLicences;
  const state = writable<LicencesState>(
    known === null ? { s: 'loading' } : { s: 'ready', packages: known },
  );
  let disposed = false;
  let reading = false;
  return {
    state,
    load() {
      const read = shared.licences;
      if (read === undefined || reading || state.get().s === 'ready') return;
      reading = true;
      state.set(
        state.get().s === 'unavailable' ? { s: 'unavailable', retrying: true } : { s: 'loading' },
      );
      const done = (next: LicencesState): void => {
        reading = false;
        if (!disposed) state.set(next);
      };
      read().then(
        (body) => {
          const packages = parseLicenceList(body);
          if (packages !== null) shared.knownLicences = packages;
          done(
            packages === null ? { s: 'unavailable', retrying: false } : { s: 'ready', packages },
          );
        },
        () => done({ s: 'unavailable', retrying: false }),
      );
    },
    back() {
      ctx.navigation.back();
    },
    dispose() {
      disposed = true;
    },
  };
}
