// Placeholder items, contexts and routes for the controller's specs (PLY-01a design PR). No
// content (ADR-0001): channels are "Channel 1", ...; the host is provider.example. Test code only.
import type {
  AccountId,
  ItemKey,
  ItemSummary,
  LangTag,
  LibraryKey,
} from '../../../domain/index.ts';
import { accountIdFromBytes, itemKeyOf, libraryKeyOf, sourceKeyOf } from '../../../domain/index.ts';
import type {
  CapabilityProfile,
  DeviceInfo,
  ExternalKind,
  PlaybackRoute,
  PlayContext,
  ZapEntry,
} from '../../../ports/index.ts';

export const ACCOUNT: AccountId = accountIdFromBytes(new Array<number>(16).fill(1));
const LIBRARY: LibraryKey = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

export const keyOf = (item: ItemSummary): ItemKey => itemKeyOf(LIBRARY, item.kind, item.id);

/** Live channel `n`: id `100 + n`, number `n`. */
export function channel(n: number): ItemSummary {
  return {
    kind: 'live',
    id: String(100 + n),
    name: `Channel ${String(n)}`,
    title: `Channel ${String(n)}`,
    categoryIds: ['1'],
    num: n,
  };
}

/** A category's channels 1..count as a zap list; `langHint` on every entry when given. */
export function channelList(count: number, langHint?: readonly LangTag[]): readonly ZapEntry[] {
  return Array.from({ length: count }, (_, i) => {
    const item = channel(i + 1);
    const entry: ZapEntry = { itemKey: keyOf(item), item };
    return langHint === undefined ? entry : { ...entry, langHint };
  });
}

/** Playing entry `index` of `entries` from the list `listId`. */
export function liveContext(
  entries: readonly ZapEntry[],
  index: number,
  listId = 'live:1',
): PlayContext {
  const entry = entries[index];
  if (entry === undefined) throw new RangeError(`no entry ${String(index)}`);
  return {
    accountId: ACCOUNT,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId, entries, index },
  };
}

export function film(id = '201', container = 'mp4'): ItemSummary {
  return { kind: 'movie', id, name: 'Film', title: 'Film', categoryIds: ['2'], container };
}

export function episode(id = '301', container = 'mkv'): ItemSummary {
  return { kind: 'episode', id, name: 'Episode', title: 'Episode', categoryIds: [], container };
}

export function vodContext(item: ItemSummary, startAtSec?: number): PlayContext {
  const ctx: PlayContext = { accountId: ACCOUNT, item, itemKey: keyOf(item) };
  return startAtSec === undefined ? ctx : { ...ctx, startAtSec };
}

export const HTML5: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'expected' };
export const HLSJS: PlaybackRoute = { via: 'direct', engine: 'hlsjs', confidence: 'unknown' };
export const RELAY: PlaybackRoute = { via: 'relay', confidence: 'expected' };
export const externalRoute = (kind: ExternalKind): PlaybackRoute => ({
  via: 'external',
  external: kind,
  confidence: 'unknown',
});

/** A desktop-like profile; `startsMuted` as given (OD-08 default: absent). */
export function profile(startsMuted?: boolean): CapabilityProfile {
  const base: CapabilityProfile = {
    id: 'desktop-chromium',
    match: { family: 'desktop-chromium' },
    limits: { maxCategoryBytes: 32_000_000 },
    dataRuntime: 'worker',
    rules: [{ when: {}, routes: [HTML5] }],
  };
  return startsMuted === undefined ? base : { ...base, startsMuted };
}

export const DEVICE: DeviceInfo = {
  family: 'desktop-chromium',
  engine: { name: 'chromium', major: 120 },
  uiModeHint: 'desktop',
  screen: { w: 1920, h: 1080, dpr: 1 },
  secureContext: false,
  userAgent: 'test',
  canPlayType: () => '',
};
