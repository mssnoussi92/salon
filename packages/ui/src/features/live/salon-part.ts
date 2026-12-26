// Salon's own categories of Live TV on the screens (US-72; ADR-0024): the lists from the composition
// root and the model over them, both lazy. In the first download, so nothing else is here.
import type { SalonView } from '@salon/core/domain';
import type { LiveShared, SalonLive } from './types.ts';

type Models = typeof import('./salon-model.ts');

export interface SalonPart {
  readonly live: SalonLive;
  readonly models: Models;
}

/** What the host shares besides the models, which know nothing of this (./live-host.ts). */
export interface HostShared extends LiveShared {
  /** Null before, or without them. */
  salon: SalonPart | null;
  /** The list chosen in this session, Salon's or the providers'; null: as the household starts. */
  chosen: SalonView | null;
}

/** Of its own, so that a stylesheet that fails is caught too (04 B7). */
async function loadModels(): Promise<Models> {
  return await import('./salon-model.ts');
}

/** Null: one saved account, or a chunk that didn't load. The next opening asks again. */
export async function loadSalon(
  lists: (() => Promise<SalonLive | null>) | undefined,
): Promise<SalonPart | null> {
  if (lists === undefined) return null;
  const [live, models] = await Promise.all([lists(), loadModels().catch((): null => null)]);
  return live === null || models === null ? null : { live, models };
}
