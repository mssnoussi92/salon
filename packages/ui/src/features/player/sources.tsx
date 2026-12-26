// Sources in the player (US-65; 05 §4.11.7; ADR-0020 §3), with two or more saved accounts, in words: what is done
// about the source under a failure (./halt.tsx draws it), an offer's, the notice "Now playing from “‹nickname›”"
// (`SourceNotice`: 4 s at the top, never focused, read politely by the status bar's live region), and the source
// line (`SourceLine`): " · ‹nickname›" after a title. The list is a part of its own (./sources-sheet.tsx,
// CHORE-SIZE-18). Choosing a copy plays it through the policy: the lease lets the playing or failed stream go
// first; the notice and the source line follow.
import type { AccountView, SourceCandidate } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { cx } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { PlayerModel } from './player-model.ts';
import playerStyles from './player.module.css';
import {
  COPY_LABEL_KEYS,
  copyLabel,
  nicknameOf,
  type PlayerSourcesModel,
  type SourcesRun,
} from './sources-model.ts';
import styles from './sources.module.css';

const NO_NAME: ReadableStore<string | null> = writable(null);

/** Choose the source, the first key under a failure (05 §4.14). */
export const SOURCES_LAST = 'sources-more';

type Line = NonNullable<ReturnType<PlayerSourcesModel['lineOf']>>;
type Accounts = readonly AccountView[];

/** The policy's line in words (05 §4.11.7; CORE-21): what it does, or what it found. Null with offers. */
export function sourceWords(
  run: SourcesRun,
  { line, accounts: ids }: Line,
  accounts: Accounts,
  t: Translator['t'],
): string | null {
  const name = (id: AccountId): string => nicknameOf(accounts, id);
  switch (line) {
    case 'looking':
      return t('player.sources.looking');
    case 'trying': {
      if (run.s === 'trying' && run.version === true) return t('player.sources.version.next');
      return ids[0] === undefined ? null : t('player.sources.trying', name(ids[0]));
    }
    case 'not-found':
      return t('player.sources.none');
    case 'partly':
      return t('player.sources.partly');
    case 'unsure':
      return t('player.sources.unsure');
    case 'also-tried':
      return t('player.sources.tried', ids.map((id) => isolate(name(id))).join(', '));
    case 'offers':
      return null;
  }
}

/**
 * Where copies were found, for the TV, whose offers aren't keys (05 §4.11.7): "Also in “Backup” and “Spare”"; the
 * account's own other version first (US-71).
 */
export function foundWords(
  run: Extract<SourcesRun, { readonly s: 'offers' }>,
  accounts: Accounts,
  t: Translator['t'],
): string {
  const quoted = (id: AccountId): string => t('player.sources.quoted', nicknameOf(accounts, id));
  const own = run.failure.ctx.accountId;
  const ids = [...new Set(run.offers.map(({ accountId }) => accountId))];
  const others = listOf(ids.filter((id) => id !== own).map(quoted), t);
  if (!ids.includes(own)) return t('player.sources.also', others);
  return others === ''
    ? t('player.sources.version.in', quoted(own))
    : t('player.sources.version.also', quoted(own), others);
}

/** "A, B and C". */
export function listOf(names: readonly string[], t: Translator['t']): string {
  const all = [...names];
  const last = all.pop() ?? '';
  return all.length === 0 ? last : t('player.fail.and', all.join(', '), last);
}

/** An offer in words (05 §4.11.7). */
export interface OfferWords {
  /** The account it plays from. */
  readonly words: string;
  /** The same in short, where three offers share a phone held sideways: the account's name. */
  readonly short: string;
  /** Why it isn't a sure match. */
  readonly note: string | undefined;
  /** All of it: its name. */
  readonly full: string;
}

export function offerWords(
  run: SourcesRun,
  offer: SourceCandidate,
  accounts: Accounts,
  t: Translator['t'],
): OfferWords {
  const { ctx } = run.failure;
  const label = copyLabel(offer, ctx.origin ?? ctx);
  const nickname = nicknameOf(accounts, offer.accountId);
  // The failed copy's own account: another version, known by the card (CORE-20).
  const own = offer.accountId === ctx.accountId;
  const words = own ? t('player.sources.version') : t('player.sources.offer', nickname);
  const note = label === null ? undefined : t(COPY_LABEL_KEYS[label]);
  return {
    words,
    short: own ? t('player.sources.version.short') : isolate(nickname),
    note,
    full: note === undefined ? words : `${words} · ${note}`,
  };
}

/**
 * "Now playing from “‹nickname›”", or "Now playing another version", for 4 s once a copy plays (05
 * §4.11.7): passive, never focused.
 */
export function SourceNotice({ sources }: { readonly sources: PlayerSourcesModel }) {
  const { t } = useTranslator();
  const name = useStore(sources.notice);
  if (name === null) return null;
  return (
    <p class={cx(playerStyles.status, styles.notice)}>
      <Icon name="info" />
      <span>
        {name === '' ? t('player.sources.version.now') : t('player.sources.notice', name)}
      </span>
    </p>
  );
}

/** The nickname the source line shows now, or null with one saved account: no line. */
export const useSourceName = (model: PlayerModel): string | null =>
  useStore(model.sources?.source ?? NO_NAME);

/**
 * The source line's account (05 §4.11.3, §4.11.4: "‹title› · ‹nickname›"), after a title, in
 * secondary text: two or more saved accounts only.
 */
export function SourceLine(props: {
  readonly model: PlayerModel;
  readonly class?: string | undefined;
}) {
  const name = useSourceName(props.model);
  if (name === null) return null;
  return (
    <span class={cx(styles.source, UTILITY_CLASSES.truncate, props.class)}>
      <span class={styles.dot} aria-hidden="true">
        ·
      </span>
      <span class={UTILITY_CLASSES.visuallyHidden}>{', '}</span>
      <bdi>{name}</bdi>
    </span>
  );
}
