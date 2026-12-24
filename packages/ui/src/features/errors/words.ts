// The error table's words (US-51a; 03 §6.1 "one table"; 05 §4.14.2): each condition's title and
// sentence, each action's label, each operation's "Couldn't …" (UNKNOWN's title, M9). Typed over
// the core's closed lists, so a new condition, action or operation without words fails the build.
import type { ErrorAction, ErrorCondition, ErrorDescription } from '@salon/core/app';
import type { OperationId } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import type { ErrorText, WordsFacts } from './facts.ts';
import type { errorsEn } from './messages.en.ts';

/** The catalogue keys whose message is a function of the facts. */
type TextKey = {
  [K in keyof typeof errorsEn]: (typeof errorsEn)[K] extends ErrorText ? K : never;
}[keyof typeof errorsEn];

interface ConditionWords {
  /** Null: the operation's words name what failed ("Couldn't open this category", 03 §6.1). */
  readonly title: TextKey | null;
  readonly sentence: TextKey;
  /**
   * A screen's own title for what failed to load ("Couldn't load ‹Action›", 05 §4.14.2) stands in
   * for this one. False where the condition's title says more (an account, the byte guard).
   */
  readonly subject: boolean;
}

/** Each condition's words (05 §4.14.2). */
const CONDITION_WORDS: Readonly<Record<ErrorCondition, ConditionWords>> = {
  'login-refused': {
    title: 'errors.login.refused',
    sentence: 'errors.login.refused.sentence',
    subject: false,
  },
  'account-expired': {
    title: 'errors.account.expired',
    sentence: 'errors.account.expired.sentence',
    subject: false,
  },
  'account-disabled': {
    title: 'errors.account.disabled',
    sentence: 'errors.account.disabled.sentence',
    subject: false,
  },
  'account-busy': {
    title: 'errors.account.busy',
    sentence: 'errors.account.busy.sentence',
    subject: false,
  },
  'provider-unreachable': {
    title: 'errors.provider.unreachable',
    sentence: 'errors.provider.unreachable.sentence',
    subject: true,
  },
  'provider-down': {
    title: 'errors.provider.down',
    sentence: 'errors.provider.down.sentence',
    subject: true,
  },
  'device-offline': {
    title: 'errors.device.offline',
    sentence: 'errors.device.offline.sentence',
    subject: true,
  },
  'not-xtream': {
    title: 'errors.not.xtream',
    sentence: 'errors.not.xtream.sentence',
    subject: false,
  },
  'format-unsupported': {
    title: 'errors.format.unsupported',
    sentence: 'errors.format.unsupported.sentence',
    subject: false,
  },
  'no-picture': {
    title: 'errors.no.picture',
    sentence: 'errors.no.picture.sentence',
    subject: false,
  },
  'title-removed': {
    title: 'errors.title.removed',
    sentence: 'errors.title.removed.sentence',
    subject: false,
  },
  'stream-failed': {
    title: 'errors.stream.failed',
    sentence: 'errors.stream.failed.sentence',
    subject: false,
  },
  'stream-stopped': {
    title: 'errors.stream.stopped',
    sentence: 'errors.stream.stopped.sentence',
    subject: false,
  },
  'channel-failed': {
    title: 'errors.channel.failed',
    sentence: 'errors.channel.failed.sentence',
    subject: false,
  },
  'channel-stopped': {
    title: 'errors.channel.stopped',
    sentence: 'errors.channel.stopped.sentence',
    subject: false,
  },
  'category-too-large': {
    title: 'errors.category.toolarge',
    sentence: 'errors.category.toolarge.sentence',
    subject: false,
  },
  'companion-unavailable': {
    title: 'errors.companion.unavailable',
    sentence: 'errors.companion.unavailable.sentence',
    subject: false,
  },
  'code-expired': {
    title: 'errors.code.expired',
    sentence: 'errors.code.expired.sentence',
    subject: false,
  },
  'code-limited': {
    title: 'errors.code.limited',
    sentence: 'errors.code.limited.sentence',
    subject: false,
  },
  'storage-full': {
    title: 'errors.storage.full',
    sentence: 'errors.storage.full.sentence',
    subject: false,
  },
  'storage-lost': {
    title: 'errors.storage.lost',
    sentence: 'errors.storage.lost.sentence',
    subject: false,
  },
  'data-partial': {
    title: 'errors.data.partial',
    sentence: 'errors.data.partial.sentence',
    subject: true,
  },
  unknown: { title: null, sentence: 'errors.unknown.sentence', subject: true },
};

/** Each action's label. */
const ACTION_WORDS = {
  retry: 'errors.action.retry',
  back: 'errors.action.back',
  replace: 'errors.action.replace',
  'switch-account': 'errors.action.switch',
  'check-account': 'errors.action.check',
  'edit-address': 'errors.action.edit.address',
  'edit-details': 'errors.action.edit.details',
  'save-anyway': 'errors.action.save.anyway',
  'next-channel': 'errors.action.next.channel',
  'open-external': 'errors.action.open.external',
  'clear-cache': 'errors.action.clear.cache',
  reload: 'errors.action.reload',
  'new-code': 'errors.action.new.code',
  'receive-from-phone': 'errors.action.receive',
} as const satisfies Readonly<Record<ErrorAction, MessageKey>>;

/**
 * A condition's own label for an action, where the table's reads wrong: a format failure's Try
 * again is US-28's "Try here anyway" (AC4: the user can always try), as on the film page.
 */
const CONDITION_ACTION_WORDS: Partial<
  Readonly<Record<ErrorCondition, Partial<Readonly<Record<ErrorAction, MessageKey>>>>>
> = {
  'format-unsupported': { retry: 'errors.action.try.here' },
  'no-picture': { retry: 'errors.action.try.here' },
};

/** What each operation couldn't do: UNKNOWN's title (03 §6.1, M9). */
const OPERATION_WORDS = {
  start: 'errors.op.start',
  'check-account': 'errors.op.check.account',
  'save-account': 'errors.op.save.account',
  'replace-account': 'errors.op.replace.account',
  'switch-account': 'errors.op.switch.account',
  'rename-account': 'errors.op.rename.account',
  'remove-account': 'errors.op.remove.account',
  'remove-all-accounts': 'errors.op.remove.all.accounts',
  'load-categories': 'errors.op.load.categories',
  'load-category': 'errors.op.load.category',
  'load-detail': 'errors.op.load.detail',
  'load-epg': 'errors.op.load.epg',
  play: 'errors.op.play',
  'open-external': 'errors.op.open.external',
  'load-library': 'errors.op.load.library',
  'save-library': 'errors.op.save.library',
  'clear-progress': 'errors.op.clear.progress',
  'save-settings': 'errors.op.save.settings',
  'clear-cache': 'errors.op.clear.cache',
  'reset-app': 'errors.op.reset.app',
  'probe-companion': 'errors.op.probe.companion',
  search: 'errors.op.search',
  'send-handoff': 'errors.op.send.handoff',
  'receive-handoff': 'errors.op.receive.handoff',
  export: 'errors.op.export',
  import: 'errors.op.import',
} as const satisfies Readonly<Record<OperationId, MessageKey>>;

/** The facts in the interface language: the date in its own form, the container in capitals. */
function wordsFacts(description: ErrorDescription, translator: Translator): WordsFacts {
  const { facts } = description;
  const words: { -readonly [K in keyof WordsFacts]: WordsFacts[K] } = {
    place: facts.place,
    tv: facts.tv,
    live: facts.live,
  };
  if (facts.httpStatus !== undefined) words.status = String(facts.httpStatus);
  if (facts.expiresAt !== undefined) words.expired = translator.format.dateTime(facts.expiresAt);
  if (facts.maxConnections !== undefined) words.streams = facts.maxConnections;
  if (facts.container !== undefined) words.format = facts.container.toUpperCase();
  return words;
}

export interface ErrorWords {
  readonly title: string;
  readonly sentence: string;
}

/**
 * A description's title and sentence. `subject`: the screen's own title for what failed to load
 * ("Couldn't load ‹Action›"), used where the condition lets it (`ConditionWords.subject`).
 */
export function errorWords(
  description: ErrorDescription,
  translator: Translator,
  subject?: string,
): ErrorWords {
  const { t } = translator;
  const words = CONDITION_WORDS[description.condition];
  const facts = wordsFacts(description, translator);
  let title: string;
  if (subject !== undefined && words.subject) title = subject;
  else if (words.title === null) title = t(OPERATION_WORDS[description.op]);
  else title = t(words.title, facts);
  return { title, sentence: t(words.sentence, facts) };
}

/** An action's label, in the words of `condition` where it has its own (US-51b). */
export function actionLabel(
  action: ErrorAction,
  translator: Translator,
  condition?: ErrorCondition,
): string {
  const own = condition === undefined ? undefined : CONDITION_ACTION_WORDS[condition]?.[action];
  return translator.t(own ?? ACTION_WORDS[action]);
}
