// Which of the device's external kinds a screen draws as what (US-45a, US-45d): `copy-link` is
// "Copy stream link" (the desktop); the kinds that open another app are "Open in another app"
// (`android-intent`, an Android phone or tablet). US-45b adds the CHiQ's `launcher-bridge` here,
// US-45c "Open in VLC" (`vlc-ios`) beside it.
import type { ExternalKind } from '@salon/core/ports';

/** The kinds drawn as "Open in another app". */
const APP_KINDS: readonly ExternalKind[] = ['android-intent'];

/** The kind opens another app ("Open in another app"). */
export const opensApp = (kind: ExternalKind | null | undefined): boolean =>
  kind !== null && kind !== undefined && APP_KINDS.includes(kind);

/** The first of `kinds` that opens another app, in the route's order; undefined when none. */
export const appKindOf = (kinds: readonly ExternalKind[] | undefined): ExternalKind | undefined =>
  kinds?.find((kind) => opensApp(kind));
