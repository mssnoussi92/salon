// How the root keeps two device settings (US-15, UI-09; 03 §5.2, §5.3; ADR-0007 §7): a `Setting`
// record each in salon-library, which holds them, and a copy in `salon.boot`, so the first paint
// has them, read synchronously while IndexedDB opens: the UI mode (`uiMode`) and the interface
// language (`uiLanguage`). Each start, the record's value mends the copy when they differ. The
// marker is the eviction canary's (CORE-08): a copy goes only into a marker the canary has
// written, and keeps the rest of it.
import { BOOT_MARKER_KEY, type BootStorage } from '@salon/core/app';

/** A device setting in `salon-library` (03 §5.2 `Setting`). */
export interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

/** The settings `salon.boot` holds a copy of; absent means automatic. */
type BootCopy = 'uiMode' | 'uiLanguage';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `salon.boot` as the canary wrote it (`v: 1` and an installId), else undefined. */
function readMarker(boot: BootStorage): Readonly<Record<string, unknown>> | undefined {
  let value: unknown;
  try {
    const text = boot.getItem(BOOT_MARKER_KEY);
    if (text === null) return undefined;
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.v !== 1) return undefined;
  return typeof value.installId === 'string' && value.installId !== '' ? value : undefined;
}

/** A copy as stored (unchecked: the caller parses it), or undefined. */
export function readBootCopy(boot: BootStorage, copy: BootCopy): unknown {
  return readMarker(boot)?.[copy];
}

/**
 * Writes a copy (undefined removes it), keeping the rest of the marker; nothing without a marker.
 * False when localStorage refused the write: the caller logs it.
 */
export function writeBootCopy(
  boot: BootStorage,
  copy: BootCopy,
  value: string | undefined,
): boolean {
  const marker = readMarker(boot);
  if (marker === undefined) return true;
  const next: Record<string, unknown> = { ...marker };
  if (value === undefined) delete next[copy];
  else next[copy] = value;
  try {
    boot.setItem(BOOT_MARKER_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}
