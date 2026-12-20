// The player's other apps (US-45a, US-45d; 05 §4.11.1, §4.14.2): Copy stream link on the desktop
// and Open in another app on an Android phone or tablet, from the failure's panel and from ⋯ More.
// Each shows the app's link warning the first time (SEC-04), then asks the model at the press:
// the controller lets the playback go first (PLY-13).
import type { ExternalKind } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { openInApp } from '../stream-link/open-in-app.tsx';
import { openStreamLink } from '../stream-link/stream-link.tsx';
import type { PlayerModel } from './player-model.ts';

/** The warning the first time, then the link or the other app, for the item on screen. */
export function openExternal(
  model: PlayerModel,
  { overlays, clock }: Pick<AppContext, 'overlays' | 'clock'>,
  kind: ExternalKind,
): void {
  const warned = {
    title: model.channel.get()?.title ?? model.heading.get(),
    warning: model.linkWarning,
    now: () => clock.now(),
  };
  if (kind === 'copy-link') {
    openStreamLink(overlays, { ...warned, resolve: () => model.openExternal('copy-link') });
  } else {
    openInApp(overlays, { ...warned, open: () => model.openExternal(kind) });
  }
}
