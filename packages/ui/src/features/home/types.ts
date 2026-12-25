// What Home takes and shows (US-16; 05 §4.5). In their own file so the feature's entry (index.ts,
// in the first download) and its lazy screen share them without an import cycle.
import type { AccountsView, GroupedChannel } from '@salon/core/app';
import type {
  AccountId,
  Favourite,
  ItemKey,
  ItemSummary,
  LastChannel,
  Progress,
  SeriesDetail,
} from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { ExpiryBannerSlot } from '../accounts/index.ts';
import type { ItemOpener } from '../browse/types.ts';
import type { GroupedZapLists } from '../live/zap-rows.ts';
import type { PlayerLauncher } from '../player/types.ts';
import type { MainAction } from '../series-detail/episodes.ts';
import type { EveningProgrammes } from './evening-programmes.ts';

/** The active account, as far as Home needs it: whose catalogue a PlayContext names. */
export interface HomeAccount {
  readonly id: AccountId;
}

/** What `homeFeature` takes from the composition root. The library comes through `AppServices`. */
export interface HomeDeps {
  /** The session's active account (CORE-11a's `ActiveSession` fits, and WSK-02's root store). */
  readonly account: ReadableStore<HomeAccount | null>;
  /** The player feature's launcher (US-42): a Continue watching card or a channel plays at once. */
  readonly player: PlayerLauncher;
  /** The pages of a favourite film (US-27) and series (US-33): Home hands them what it knows. */
  readonly details: Readonly<Record<'movie' | 'series', ItemOpener>>;
  /** Several saved accounts together (US-69b); absent, Home is always the account in use's. */
  readonly accounts?: HomeAccounts;
  /** The expiry banner's place above Home (US-09): Home's chunk has the banner (CHORE-SIZE-17). */
  readonly banner?: Pick<ExpiryBannerSlot, 'show'>;
}

/** What Home takes for "All accounts", beside `AppContext.accounts` and `AppServices.across`. */
export interface HomeAccounts {
  /** The accounts whose live categories Home warms (CORE-19e; ADR-0020 §10.6), the one in use first. */
  readonly takingPart: AccountsView['takingPart'];
  /**
   * Where the favourite channels' zap list keeps its rows, as Live TV's Favourites does (US-67b): a
   * channel that fails then has its other sources, and the list over the video its stars.
   */
  readonly zap: Pick<GroupedZapLists, 'keep'>;
}

/**
 * A library record and, under All accounts, the account its card opens or plays from (CORE-11c's
 * `OnAccount`). None: the account in use, whose Home names no account.
 */
export type HomeRecord<T extends Favourite | Progress> = T & { readonly accountId?: AccountId };

/** The channel watched last on the device (J1; CORE-11e), with its account under All accounts. */
export type HomeLastChannel = LastChannel & { readonly accountId?: AccountId };

/** A channel as its programmes are asked for (05 §2.17): of which account, and under which key. */
export interface EveningChannel {
  readonly key: ItemKey;
  readonly item: ItemSummary;
  readonly accountId?: AccountId;
}

/** A favourite channel: the account in use's record, or a channel and its sources (CORE-19d2). */
export type HomeChannel = HomeRecord<Favourite> | GroupedChannel;

/**
 * Home's rows, in 05 §4.5's order: Continue watching, Up next (US-34), the favourite channels,
 * films and series. Recently added is Later (`HOME-03`).
 */
export type HomeRowId = 'continue' | 'upnext' | 'channels' | 'movies' | 'series';

/**
 * One Up next card (US-34 AC2; 05 §4.5): a series and the episode its page's main button plays,
 * "S02E05". Worked out from the series' details and the library's records, never a request per card.
 */
export interface UpNextCard {
  /** The series' ItemKey: the rail's key, so the focus stays on the series when its episode moves on. */
  readonly key: ItemKey;
  readonly seriesId: string;
  /** The series' title and poster. */
  readonly title: string;
  readonly image?: string;
  /**
   * The series' episode played last: its category facts give the chips and the player's hint, and
   * its account, under All accounts, is the one the card plays from.
   */
  readonly last: HomeRecord<Progress>;
  /** What OK plays: the series page's main button (US-34 AC1), the episode and where it starts. */
  readonly action: MainAction;
  /** The episode as the player takes it, and its key in the library. */
  readonly item: ItemSummary;
  readonly episodeKey: ItemKey;
  /** The bar's share when the episode resumes (0–1); none for an episode played from its start. */
  readonly share?: number;
}

/**
 * One row with something in it (05 §4.15.2: an empty row is hidden, never shown empty). Its
 * `items` are the library's own arrays (Up next's, Home's own), so a row keeps its array (and the
 * rail its place) until the library changes it.
 */
export type HomeRow =
  | { readonly id: 'continue'; readonly items: readonly HomeRecord<Progress>[] }
  | { readonly id: 'upnext'; readonly items: readonly UpNextCard[] }
  | { readonly id: 'channels'; readonly items: readonly HomeChannel[] }
  | { readonly id: 'movies'; readonly items: readonly HomeRecord<Favourite>[] }
  | { readonly id: 'series'; readonly items: readonly HomeRecord<Favourite>[] };

/**
 * A card of the row "Continue" (J1; 05 §4.5 item 1): a film or an episode begun, or the next episode
 * of a series whose last one is finished.
 */
export type ContinueItem = HomeRecord<Progress> | UpNextCard;

/**
 * Up next's series details, kept by the feature for the app's life (not by a screen, which closes
 * when covered): Back to Home draws its Up next row at once, with the focus where it was (05 §5.5).
 * By the series' ItemKey, which names the host; read again when older than `UP_NEXT_FRESH_MS`.
 */
export interface UpNextMemory {
  readonly details: Map<ItemKey, { readonly detail: SeriesDetail; readonly readAt: number }>;
}

/** What Home keeps between two visits, so that the second draws at once what the first one read. */
export interface HomeMemory extends UpNextMemory {
  /** What the favourite channels show now and next (05 §2.17). */
  evening?: EveningProgrammes;
}
