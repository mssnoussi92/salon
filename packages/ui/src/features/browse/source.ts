// Whose films the grid shows, under All accounts, when an account couldn't join the others (US-69, US-71
// AC11; ADR-0020 §11.2; 05 §4.7): its name, which the wall, the lines and the choices say. An account with
// two categories in the entry says which: "Backup · Action".
import { writable, type ReadableStore } from '@salon/core/ports';
import { isolate } from '../../i18n/bidi.ts';
import type { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import type { BrowseModel, SourceName, SourceShown } from './browse-view.ts';

const NO_SOURCE: ReadableStore<SourceShown | null> = writable(null);

/** "Backup", "Backup · Action", or "Together: Monday, Spare". */
export function sourceName(
  t: ReturnType<typeof useTranslator>['t'],
  { nicknames, together, category }: SourceName,
): string {
  if (together) return t('browse.together', nicknames.map(isolate).join(', '));
  const [nickname = ''] = nicknames;
  return category === undefined ? nickname : `${isolate(nickname)} · ${isolate(category)}`;
}

/** Whose films are shown, where it has to be said; null else, and with one account's screen. */
export const useSource = (model: BrowseModel): SourceShown | null =>
  useStore(model.across?.source ?? NO_SOURCE);
