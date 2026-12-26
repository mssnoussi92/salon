// What a device offers for a film besides playing it here (US-45; 05 §4.8), for every look of its page:
// "Copy stream link" (US-45a, the desktop) and "Open in another app" (US-45d, an Android phone or tablet),
// and which one the route puts before Play.
import type { ItemSummary } from '@salon/core/domain';
import type { ExternalKind } from '@salon/core/ports';
import { useApp } from '../../shell/context.ts';
import { appKindOf, opensApp } from '../stream-link/kinds.ts';
import { openInApp } from '../stream-link/open-in-app.tsx';
import { openStreamLink } from '../stream-link/stream-link.tsx';
import type { MovieDetailModel } from './movie-detail-model.ts';
import type { Playable } from './playability.ts';

/**
 * What this device offers for the film besides playing it here, each opened at the press with
 * the warning while it is due: "Copy stream link" (US-45a, the desktop: the link, asked for then)
 * and "Open in another app" (US-45d, an Android phone or tablet: the film handed over then).
 */
export interface ExternalActions {
  readonly copyLink?: () => void;
  readonly openApp?: () => void;
}

export function useExternal(
  model: MovieDetailModel,
  item: ItemSummary | null,
  playable: Playable | null,
): ExternalActions {
  const { overlays, clock } = useApp();
  if (item === null || playable === null) return {};
  const warned = { title: item.title, warning: model.linkWarning, now: () => clock.now() };
  const app = appKindOf(playable.external);
  const copy = playable.external.includes('copy-link');
  return {
    ...(copy
      ? {
          copyLink: () =>
            openStreamLink(overlays, { ...warned, resolve: () => model.resolveLink() }),
        }
      : {}),
    ...(app === undefined
      ? {}
      : { openApp: () => openInApp(overlays, { ...warned, open: () => model.openApp(app) }) }),
  };
}

/** The other app the route puts first, where a screen draws it (US-45a, US-45d); else null. */
export function leadKind(playable: Playable | null): ExternalKind | null {
  const lead = playable?.lead ?? null;
  return lead === 'copy-link' || opensApp(lead) ? lead : null;
}
