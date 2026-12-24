// The BackupService's lazy chunk (US-41; 04 B7): core's service, with Valibot for the file, and the
// settings a file carries, each with its owner here, which reads its record again after an import.
// What isn't in this list stays on the device (docs/briefs/US-41.md §3): the interface mode, the
// view of the accounts, the channel watched last, the hints' and the link warning's counters.
import {
  createBackupService,
  GROUPED_LIVE_SETTING,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  parseTrackPreferences,
  readSmartCategories,
  SMART_CATEGORIES_SETTING,
  TRACK_PREFS_SETTING,
  type AccountServices,
  type BackupService,
  type BackupServiceDeps,
  type PortableSetting,
} from '@salon/core/app';
import type { parseLanguageChoice } from '@salon/ui';
import type { AccountStorage } from './accounts.ts';
import { AUTOPLAY_SETTING, LANGUAGE_SETTING } from './setting-keys.ts';

/** Reads the stored record again; never rejects. */
type Reload = () => Promise<void>;

export interface WebBackupDeps extends Pick<
  BackupServiceDeps,
  'flush' | 'buildId' | 'randomBytes' | 'clock' | 'log'
> {
  readonly stored: Pick<AccountStorage, 'db' | 'library' | 'secrets'>;
  readonly services: Pick<AccountServices, 'accounts' | 'session' | 'account'>;
  readonly reload: {
    readonly tracks: Reload;
    readonly autoplay: Reload;
    readonly otherSources: Reload;
    readonly groupedLive: Reload;
    readonly language: Reload;
  };
  /** `parseLanguageChoice`, given and not imported: see setting-keys.ts. */
  readonly parseLanguage: typeof parseLanguageChoice;
}

const isSwitch = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const portableSettings = ({
  reload,
  parseLanguage,
}: Pick<WebBackupDeps, 'reload' | 'parseLanguage'>): readonly PortableSetting[] => [
  { key: TRACK_PREFS_SETTING, read: parseTrackPreferences, changed: reload.tracks },
  { key: AUTOPLAY_SETTING, read: isSwitch, changed: reload.autoplay },
  {
    key: OTHER_SOURCES_SETTING,
    read: (value) => OTHER_SOURCES_MODES.find((mode) => mode === value),
    changed: reload.otherSources,
  },
  { key: GROUPED_LIVE_SETTING, read: isSwitch, changed: reload.groupedLive },
  { key: LANGUAGE_SETTING, read: parseLanguage, changed: reload.language },
  // Nothing in the page holds it before the rails do (US-64, pull request 5): they read it when they
  // open, and from then on an import has to tell them.
  { key: SMART_CATEGORIES_SETTING, read: readSmartCategories, changed: () => Promise.resolve() },
];

export function webBackupService(deps: WebBackupDeps): BackupService {
  const { stored, services, reload, parseLanguage, ...rest } = deps;
  return createBackupService({
    ...rest,
    db: stored.db,
    library: stored.library,
    secrets: stored.secrets,
    accounts: services.accounts,
    session: services.session,
    account: services.account,
    settings: portableSettings({ reload, parseLanguage }),
  });
}
