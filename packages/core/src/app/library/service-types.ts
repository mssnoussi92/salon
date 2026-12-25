// The LibraryService's shapes (CORE-11b; 03 §2.3, §3.4.4, §3.5 `library.index`, §4.6). Not
// contracts: L3's own, over the frozen records (domain/library.ts) and LibraryRepository.
import type { LibraryRepository } from '../../data/index.ts';
import type {
  CatalogueKind,
  Favourite,
  ItemKey,
  LastChannel,
  LibraryKey,
  LibrarySnapshot,
  Progress,
  ProgressInput,
  ProgressState,
} from '../../domain/index.ts';
import type { Clock, Lifecycle, Logger, ReadableStore } from '../../ports/index.ts';
import type { ActiveLibrary, ContentLanguageService } from '../languages/index.ts';
import type { LibraryStore } from './library-repository.ts';

export interface LibraryServiceDeps {
  /**
   * `SessionService.active` (CORE-11a), or the root's own store. Only its `libraryKey` is read: the
   * library belongs to the provider host, so another account on the same host keeps it (LIB-05).
   */
  readonly active: ReadableStore<ActiveLibrary | null>;
  /**
   * `salon-library` (CORE-08). Absent when the browser keeps no data for Salon (the page session,
   * 03 §6.4): the library then lasts for the page.
   */
  readonly library?: Pick<
    LibraryRepository,
    'favourites' | 'setFavourite' | 'progress' | 'saveProgress' | 'removeProgress' | 'clearProgress'
  >;
  /**
   * The one visibility rule (CORE-18b), as it is for what the person chose or has begun: the rows
   * leave out what was hidden by hand or what the adult rule hides (US-16 AC5), and "Show adult
   * categories" is its switch (PAR-02 lite).
   */
  readonly languages: Pick<ContentLanguageService, 'state' | 'isRecordVisible' | 'setShowAdult'>;
  /** Stamps the records kept in memory and paces the progress writes. */
  readonly clock: Clock;
  readonly log: Logger;
  /** The page lifecycle: the paced progress writes are flushed on `hidden` and `frozen` (03 §4.6). */
  readonly lifecycle?: Pick<Lifecycle, 'on'>;
  /**
   * What is stored in the library this service holds, its own writes included (CORE-11c): its memory
   * follows it. For a service that records no position itself: an older one of its own would come
   * back over a newer one. The app's own service, whose memory is ahead of the library, is told of
   * imports only (US-41), and of the adult marks that come the same way (CHORE-CARDS-20).
   */
  readonly onStored?: LibraryStore['onStored'];
  /** The channel watched last on the device, whatever its server (last-channel.ts). Absent: none. */
  readonly lastChannel?: ReadableStore<LastChannel | null>;
}

/** The active host and whether its library has been read (Home waits for it before "empty"). */
export interface LibraryState {
  /** The active host; null with no active account. */
  readonly libraryKey: LibraryKey | null;
  /** False while the host's library is being read: the rows and badges are empty meanwhile. */
  readonly loaded: boolean;
}

/** What a tile shows of the library (US-31 AC1, US-25, US-39 AC1). */
export interface LibraryBadge {
  /** A favourite: the star. */
  readonly fav: boolean;
  /** CORE-09a's rule: `none` draws nothing, `inProgress` the bar, `watched` the Watched tick. */
  readonly progress: ProgressState;
  /** The bar's width, 0–1 to the hundredth, while in progress with a known duration. */
  readonly pct?: number;
}

/** The badge index (03 §3.5 `library.index`): one lookup per tile, O(1). */
export interface BadgeIndex {
  /** The item's badge; one with no star and no marker when the library has nothing for it. */
  get(itemKey: ItemKey): LibraryBadge;
  /** How many items have a star or a marker. */
  readonly size: number;
}

/** Options of {@link LibraryService.recordProgress}. */
export interface RecordOptions {
  /** Playback reached the end: the item is saved as watched (US-31 AC1 "or when playback reached the end"). */
  readonly ended?: boolean;
}

/**
 * The household's library for the active provider host (03 §2.3, §3.4.4, §3.5, §4.6; LIB-01 to
 * LIB-03, LIB-05, PAR-02 lite): favourites, progress and the watched state, read once per host and
 * kept in memory, so the rows and badges need no request (US-16 AC4). Main thread.
 */
export interface LibraryService {
  readonly state: ReadableStore<LibraryState>;
  /** Resolves once the active host's library is read; never rejects (a failed read is logged). */
  ready(): Promise<void>;
  /** The O(1) badge index; a new value only when a badge changed (not at every position saved). */
  readonly badges: ReadableStore<BadgeIndex>;
  /**
   * Every film and episode with a record, watched ones too, newest first, without those the
   * visibility rule hides: what the two rows below are taken from, and what the cards across the
   * accounts read by title (CORE-20).
   */
  readonly progress: ReadableStore<readonly Progress[]>;
  /**
   * Every record, those that the visibility rule hides too, in no order. For no row and no screen: it
   * says that a title is adult, and what is taken off by title (CORE-20).
   */
  readonly records: ReadableStore<readonly (Progress | Favourite)[]>;
  /**
   * Continue watching (US-40 AC4, US-16 AC2): films and episodes in progress, newest first, at most
   * {@link CONTINUE_WATCHING_LIMIT}, without those the visibility rule hides (US-16 AC5).
   */
  readonly continueWatching: ReadableStore<readonly Progress[]>;
  /**
   * Up next's series (US-34 AC2, 05 §4.5): per series, the episode record updated last, watched or
   * not, newest first, without those the visibility rule hides. Home works each series' next
   * episode out from its details (CORE-09a `nextEpisode`, which reads the others with `progressOf`).
   */
  readonly lastEpisodes: ReadableStore<readonly Progress[]>;
  /**
   * Favourite channels, films and series in the order they were added (US-25 AC2, US-39 AC2),
   * without those the visibility rule hides: Home's rows and each section's Favourites category.
   */
  readonly favourites: Readonly<Record<CatalogueKind, ReadableStore<readonly Favourite[]>>>;
  /**
   * The channel watched last (CORE-11e; 05 §4.5, J1), when it is the active host's and the
   * visibility rule shows it; null otherwise. The device keeps one, whatever the host.
   */
  readonly lastChannel: ReadableStore<LastChannel | null>;
  isFavourite(itemKey: ItemKey): boolean;
  /** The item's progress record on the active host, if any (US-34's `nextEpisode` reads it). */
  progressOf(itemKey: ItemKey): Progress | undefined;
  /** Where "Resume from 42:10" starts (US-40 AC2): the position while in progress, else undefined. */
  resumeAt(itemKey: ItemKey): number | undefined;
  /**
   * Adds or removes a favourite (LIB-01). Applied at once, then stored; a write that fails puts the
   * old value back and rejects with an AppFailure, op `save-library`.
   */
  setFavourite(item: LibrarySnapshot, on: boolean): Promise<void>;
  /** The star (US-25 AC1, US-39 AC1): resolves with the new state. */
  toggleFavourite(item: LibrarySnapshot): Promise<boolean>;
  /**
   * A film's or an episode's position (LIB-02; the seam PLY-01b calls). Applied at once in memory;
   * stored at most once per item per {@link PROGRESS_WRITE_GAP_MS}, the latest position winning.
   * Never throws: an invalid record or a failed write is logged with a code. Live is refused
   * (US-40 AC5).
   */
  recordProgress(input: ProgressInput, o?: RecordOptions): void;
  /** Stores every paced position now (pause, Back, error, hidden; 03 §4.6). Never rejects. */
  flush(): Promise<void>;
  /** "Remove from Continue watching" (US-40 AC4). Rejects with an AppFailure, op `clear-progress`. */
  removeProgress(itemKey: ItemKey): Promise<void>;
  /** Every progress record of the active host (US-53 "Clear watch progress"); op `clear-progress`. */
  clearProgress(): Promise<void>;
  /** "Show adult categories" (US-49 AC2), the ContentLanguageService's: off by default. */
  readonly showAdult: ReadableStore<boolean>;
  setShowAdult(on: boolean): Promise<void>;
  /** Stops following the account and the lifecycle, and drops the paced writes: flush first. */
  dispose(): void;
}
