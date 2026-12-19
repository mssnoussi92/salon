// The stream-link warning's "Don't show this again" (US-45 AC4, SEC-04; 05 §4.16; 03 §5.2 `Setting`:
// "warning dismissals"). The warning shows before each link on a device until the box is ticked
// there; then never on that device. The choice is a `Setting` record in salon-library, read once
// when the app starts. Until the answer comes, and where the library didn't open or refuses, the
// warning shows: it can show once too often, never once too few. A boolean only: nothing about the
// user, the provider or the link.
import { LIBRARY_STORES } from '@salon/core/app';
import type { Db } from '@salon/core/ports';

/** The `Setting` record's key; its value is `true` once "Don't show this again" was ticked. */
export const LINK_WARNING_SETTING = 'externalLink.warningOff';

/** salon-library's `settings` store. */
export type LinkSettings = Pick<Db, 'get' | 'put'>;

/** A `Setting` record (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

export interface LinkWarning {
  /** The warning shows before the next link. */
  due(): boolean;
  /** "Don't show this again" ticked at `now` (epoch ms): kept for this device. */
  dismiss(now: number): void;
}

const ignore = (): void => undefined;

/** One per app, shared by every screen that shows a link (the film page, the player). */
export function createLinkWarning(settings?: LinkSettings): LinkWarning {
  let off = false;
  settings?.get<SettingRecord>(LIBRARY_STORES.settings, LINK_WARNING_SETTING).then((record) => {
    if (record?.value === true) off = true;
  }, ignore);
  return {
    due: () => !off,
    dismiss(now) {
      off = true;
      const record: SettingRecord = { key: LINK_WARNING_SETTING, value: true, updatedAt: now };
      // A write that fails shows the warning again after a restart: never less.
      settings?.put<SettingRecord>(LIBRARY_STORES.settings, record).catch(ignore);
    },
  };
}
