// What the rows and the sections say (UI-19; 05 §4.12): a name, a line that explains it, and a state. One
// place, so that the wall (TV, laptop) and the row itself (phone, Fold) use the same words.
import type { Translator } from '../../i18n/types.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import type { DataScope } from './data-model.ts';
import type { LanguagesSummary, SummarySwitch } from './languages-summary.ts';
import { OTHER_SOURCES_WORDS, type SettingsModel } from './settings-model.ts';
import type { DataRowId, RowId, SectionId } from './types.ts';

export interface Words {
  readonly label: string;
  /** What it does, or what it is set to. */
  readonly hint: string;
  /** Whom it is about, or what it is set to: at the row's end, or under its name. */
  readonly state?: string;
}

export const SECTION_TITLE = {
  accounts: 'settings.section.accounts',
  playback: 'settings.section.playback',
  content: 'settings.section.content',
  display: 'settings.section.display',
  data: 'settings.section.data',
  diagnostics: 'settings.section.diagnostics',
  about: 'settings.section.about',
} as const satisfies Readonly<Record<SectionId, MessageKey>>;

const LABEL = {
  accounts: 'settings.accounts',
  'live-together': 'settings.live',
  ...((import.meta.env.SALON_ANDROID && { homeserver: 'server.title' }) as {
    homeserver: 'server.title';
  }),
  start: 'settings.start',
  autoplay: 'settings.autoplay',
  'other-sources': 'settings.sources',
  tracks: 'settings.tracks',
  languages: 'settings.languages',
  'salon-hidden': 'settings.salon.hidden',
  adult: 'settings.adult',
  'interface-language': 'settings.language',
  'interface-mode': 'settings.mode',
  export: 'settings.export',
  import: 'settings.import',
  'clear-cache': 'settings.data.cache',
  'clear-progress': 'settings.data.progress',
  // US-10's words, as the Accounts manager says it.
  'remove-accounts': 'accounts.clear',
  'reset-app': 'settings.data.reset',
  diagnostics: 'settings.diagnostics',
  about: 'settings.about.open',
} as const satisfies Readonly<Record<RowId, MessageKey>>;

const HINT = {
  accounts: 'settings.accounts.hint',
  'live-together': 'settings.live.hint',
  ...((import.meta.env.SALON_ANDROID && { homeserver: 'server.hint' }) as {
    homeserver: 'server.hint';
  }),
  start: 'settings.start.hint',
  autoplay: 'settings.autoplay.hint',
  tracks: 'settings.tracks.hint',
  languages: 'settings.languages.hint',
  'salon-hidden': 'settings.salon.hidden.hint',
  adult: 'settings.adult.hint',
  'interface-language': 'settings.language.hint',
  'interface-mode': 'settings.mode.hint',
  export: 'settings.export.hint',
  import: 'settings.import.hint',
  'clear-cache': 'settings.data.cache.hint',
  'clear-progress': 'settings.data.progress.hint',
  'remove-accounts': 'settings.data.accounts.hint',
  'reset-app': 'settings.data.reset.hint',
  diagnostics: 'settings.diagnostics.hint',
  about: 'settings.about.lead',
} as const satisfies Readonly<Record<Exclude<RowId, 'other-sources'>, MessageKey>>;

/** The switches' names: Français, العربية and English in their own words (US-63 AC2). */
const SWITCH_NAME = {
  fr: 'languages.switch.fr',
  ar: 'languages.switch.ar',
  en: 'languages.switch.en',
  sub: 'languages.switch.sub',
} as const satisfies Readonly<Record<SummarySwitch, MessageKey>>;

/** The languages on, each its own isolate, so that العربية keeps its comma and its place (05 §7.6). */
function languagesOn({ on }: LanguagesSummary, t: Translator['t']): string {
  if (on.length === 0) return t('settings.languages.none');
  return on.map((id) => isolate(t(SWITCH_NAME[id]))).join(', ');
}

/** Whom a row of Data and privacy acts on (OD-11). */
function scopeWords(row: DataRowId, scope: DataScope, { t, format }: Translator): string {
  switch (row) {
    case 'clear-cache':
      return t('settings.data.cache.scope');
    case 'clear-progress':
      if (scope.progressOfAll) return t('settings.data.progress.scope.all');
      return scope.inUse === null
        ? t('settings.data.progress.none')
        : t('settings.data.progress.scope', isolate(scope.inUse));
    case 'remove-accounts':
      return scope.saved === 0
        ? t('settings.data.accounts.none')
        : t('settings.data.accounts.scope', format.number(scope.saved));
    case 'reset-app':
      return t('settings.data.reset.scope');
  }
}

/** The words of one row, as they are now. */
export function useRowWords(model: SettingsModel, row: RowId): Words {
  const words = useTranslator();
  const { t, format } = words;
  const view = useStore(model.accountsView);
  const sources = useStore(model.otherSources);
  const summary = useStore(model.languagesSummary);
  const scope = useStore(model.dataScope);
  const label = t(LABEL[row]);
  if (import.meta.env.SALON_ANDROID && row === 'homeserver') {
    return { label, hint: t(HINT[row]), state: model.serverAddress?.() ?? t('server.none') };
  }
  switch (row) {
    case 'other-sources':
      return { label, hint: t(OTHER_SOURCES_WORDS[sources].help) };
    case 'live-together':
      return { label, hint: t(view === 'one' ? 'settings.live.hint.one' : HINT[row]) };
    case 'languages': {
      if (summary === null) return { label, hint: t(HINT[row]) };
      const { counts } = summary;
      const hint = languagesOn(summary, t);
      return counts === null
        ? { label, hint }
        : {
            label,
            hint,
            state: t(
              'settings.languages.count',
              format.number(counts.shown),
              format.number(counts.total),
            ),
          };
    }
    case 'clear-progress': {
      const hint = scope.progressOfAll ? 'settings.data.progress.hint.all' : HINT[row];
      return { label, hint: t(hint), state: scopeWords(row, scope, words) };
    }
    case 'clear-cache':
    case 'remove-accounts':
    case 'reset-app':
      return { label, hint: t(HINT[row]), state: scopeWords(row, scope, words) };
    default:
      return { label, hint: t(HINT[row]) };
  }
}

/** What the wall has room for on a narrow laptop: Data and privacy has six rows. */
const NAMES_AT_MOST = 3;

/** A section on the wall: its name, and the names of its (first) rows. */
export function sectionWords(id: SectionId, rows: readonly RowId[], t: Translator['t']): Words {
  const label = t(SECTION_TITLE[id]);
  if (id === 'about' || id === 'diagnostics') return { label, hint: t(HINT[id]) };
  const names = rows.slice(0, NAMES_AT_MOST).map((row) => t(LABEL[row]));
  return { label, hint: `${names.join(', ')}${rows.length > NAMES_AT_MOST ? '…' : ''}` };
}
