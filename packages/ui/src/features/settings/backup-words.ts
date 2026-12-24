// What Export and Import library say once they are done (US-41; 05 §4.12), a sentence each. Built
// from counts and codes at each render, so an import that changes the interface language is told in
// the new one.
import type { BackupExport, ImportRefusal, ImportReport } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey, Translator } from '../../i18n/types.ts';

/** A file was made: its name, and what is in it. */
export interface ExportDone {
  readonly file: string;
  /** Counts only: the text, which may hold passwords, went to the download. */
  readonly made: Omit<BackupExport, 'text'>;
}

export type ImportDone =
  | { readonly kind: 'imported'; readonly report: ImportReport }
  /** Nothing changed. */
  | { readonly kind: 'refused'; readonly why: ImportRefusal };

const REFUSED = {
  'too-large': 'settings.import.toolarge',
  'not-salon': 'settings.import.notsalon',
  newer: 'settings.import.newerfile',
  damaged: 'settings.import.damaged',
} as const satisfies Readonly<Record<ImportRefusal, MessageKey>>;

/** A count and its noun, in the language's plurals. */
type CountKey =
  | 'settings.backup.favourites'
  | 'settings.backup.started'
  | 'settings.backup.positions'
  | 'settings.backup.watched'
  | 'settings.backup.accounts'
  | 'settings.backup.pictures';

/** "12 favourites and 5 resume points", without what there is none of; '' when there is nothing. */
function listOf({ t }: Translator, counts: readonly (readonly [CountKey, number])[]): string {
  const parts = counts.filter(([, n]) => n > 0).map(([key, n]) => t(key, n));
  return parts.length === 0 ? '' : t('settings.backup.list', parts);
}

export function exportWords({ file, made }: ExportDone, translator: Translator): string[] {
  const { t } = translator;
  const held = listOf(translator, [
    ['settings.backup.favourites', made.favourites],
    ['settings.backup.started', made.progress],
    ['settings.backup.accounts', made.accounts],
  ]);
  const left = listOf(translator, [
    ['settings.backup.favourites', made.leftOut.favourites],
    ['settings.backup.started', made.leftOut.progress],
    ['settings.backup.pictures', made.leftOut.pictures],
  ]);
  return [
    t('settings.export.done', file, held === '' ? t('settings.export.choices') : held),
    ...(left === '' ? [] : [t('settings.export.left', left)]),
  ];
}

/** The first sentence is the outcome; the others, if any, what else there is to know. */
export function importWords(
  done: ImportDone,
  translator: Translator,
  nickname: (id: AccountId) => string,
): string[] {
  const { t } = translator;
  if (done.kind === 'refused') return [t(REFUSED[done.why])];
  const { report } = done;
  const { added, updated, watched } = report.progress;
  const positions = [
    ['settings.backup.positions', added + updated - watched],
    ['settings.backup.watched', watched],
  ] as const;
  // The report has one count of watched marks for both, so either all are new, or all took the
  // place of an older one, or a sentence says how many did.
  const replaced = updated > 0 && added === 0;
  const fresh = listOf(translator, [
    ['settings.backup.favourites', report.favourites],
    ...(replaced ? [] : positions),
    ['settings.backup.accounts', report.accounts.added.length],
  ]);
  const choices = report.choices + report.settings.length;
  const waiting = report.waiting.favourites + report.waiting.progress;
  const changed = [
    ...(fresh === '' ? [] : [t('settings.import.added', fresh)]),
    ...(replaced ? [t('settings.import.updated', listOf(translator, positions))] : []),
    ...(updated > 0 && added > 0
      ? [t('settings.import.newer', { n: updated, marks: watched === added + updated })]
      : []),
    ...(choices > 0 ? [t('settings.import.choices', choices)] : []),
  ];
  return [
    ...(changed.length === 0 ? [t('settings.import.nothing')] : changed),
    ...(waiting > 0 ? [t('settings.import.waiting', waiting)] : []),
    ...report.accounts.otherPassword.map((id) =>
      t('settings.import.password', isolate(nickname(id))),
    ),
    ...(report.clocksApart ? [t('settings.import.clocks')] : []),
  ];
}
