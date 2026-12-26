// Other sources in the player (US-65; 05 §4.11.7; ADR-0020 §3), with two or more saved accounts:
// - the failure panel's part (`SourceOffers`), under its actions, above the bottom row (US-51c):
//   "Looking in your other accounts… Back to stop.", up to 3 "Play from “‹nickname›”" offers (sure
//   matches first, the others labelled), each as soon as it is found and never moved by the next
//   (CORE-21b), "Trying “‹nickname›”…", "Not in your other accounts" (or that some couldn't be searched
//   whole, or have a copy that isn't sure, CORE-21) or "Also tried: …", and **Other sources…** in every
//   one of these states. The panel's first action keeps the focus while they arrive: Down reaches the
//   offers, then Other sources…, then the bottom row. A row of buttons on TV and the desktop, one under
//   the other when they come one by one; on touch, the phone's and the tablet's, full-width buttons one
//   above the other, and on a phone held sideways one row of equal widths. When they come one by one the
//   panel has their room from the start, the line in the first place that is free: nothing in it moves
//   under a finger, whatever the look brings, as long as that failure is there (CORE-21b);
// - the notice (`SourceNotice`), "Now playing from “‹nickname›”", 4 s at the top, passive, never
//   focused, read politely by screen readers (the status bar's live region);
// - the source line (`SourceLine`), " · ‹nickname›" after the title in secondary text, under it
//   and without the dot on a phone upright (BUG-PLY-14).
// The sheet, from ⋯ More or from Other sources… on the panel, is a part of its own
// (./sources-sheet.tsx, CHORE-SIZE-18). Choosing a copy plays it through the policy (the lease lets
// the playing or failed stream go first); the notice and the source line follow.
import type { AccountView, FailedPlay, SourceCandidate } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { Spinner } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FocusZone } from '../../shell/focus/index.ts';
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

/** Other sources… on the panel: the last control of the failure's part (Down stays there). */
export const SOURCES_LAST = 'sources-more';

/** The offers the panel has room for: one an account, the failed copy's own too. */
const PLACES = 3;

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
 * The panel's part under its actions (05 §4.11.7 "Ask me", "Switch automatically"), while the
 * policy handles this screen's failure; nothing otherwise. `openSheet`: Other sources….
 */
export function SourceOffers(props: {
  readonly sources: PlayerSourcesModel;
  readonly openSheet: () => void;
}) {
  const { sources, openSheet } = props;
  const { t } = useTranslator();
  const run = useStore(sources.run);
  const accounts = useStore(sources.accounts);
  const line = sources.lineOf(run);
  // Offers come into this failure's panel, or may: nothing moves in it until another one.
  const still = useRef<FailedPlay | null>(null);
  if ((run.s === 'looking' && run.offering) || (run.s === 'offers' && run.looking)) {
    still.current = run.failure;
  }
  if (run.s === 'idle' || line === null) return null;
  const offers = run.s === 'offers' ? run.offers : [];
  const words = sourceWords(run, line, accounts, t);
  const busy = line.line === 'looking' || line.line === 'trying';
  const isStill = still.current === run.failure;
  const places = Math.min(PLACES, accounts.length);
  const keys = offers.map((offer, i) => (
    <Button
      key={`${offer.accountId}-${offer.itemKey}`}
      id={`offer-${String(i)}`}
      label={offerWords(run, offer, accounts, t).full}
      onPress={() => sources.choose(offer)}
      class={styles.offer}
    />
  ));
  return (
    <div class={cx(styles.offers, isStill && styles.still)}>
      <FocusZone id="sources" layout="column" class={styles.choices} order={1}>
        <div class={styles.places} data-places={isStill ? places : undefined}>
          {offers.length > 0 &&
            (isStill ? (
              <div class={styles.row}>{keys}</div>
            ) : (
              <FocusZone id="offers" layout="row" class={styles.row} rememberLast={false}>
                {keys}
              </FocusZone>
            ))}
          <p class={styles.line} role="status">
            {words !== null && busy && <Spinner size="inline" delayed={false} />}
            {words !== null && <span>{words}</span>}
          </p>
        </div>
        <Button
          id={SOURCES_LAST}
          label={t('player.sources.more')}
          variant="ghost"
          haspopup="dialog"
          onPress={openSheet}
          class={styles.more}
          // Under the offers by keys too: they register after it, once found.
          focus={{ order: 1 }}
        />
      </FocusZone>
    </div>
  );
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
