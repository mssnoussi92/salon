// The web ExternalPlayerPort (03 §3.4.7; PLY-13, US-45; core/app/playback DESIGN.md §11): which
// other apps this device offers for an item, and handing a stream to one. Which kind works on
// which route is profile data (PLT-03): `options` lists the external routes of the profile's rule
// for the item (its mode and container; no URL, so a page can draw its buttons) that this platform
// implements, in the rule's order, once each.
// - `copy-link` (desktop, US-45a): the controller gives the link to the UI, which shows it in a
//   field to select (no Clipboard API, ADR-0013), so `open` is never called for it.
// - `vlc-ios` (US-45c) and the CHiQ's `launcher-bridge` / `android-intent` (US-45b) are not here
//   yet: a device whose rules list only those is offered nothing, and the screens say what the
//   table means instead (US-28's badge).
import { selectRule } from '@salon/core/capabilities';
import type {
  CapabilityProfile,
  ExternalKind,
  ExternalOpenResult,
  ExternalPlayerPort,
} from '@salon/core/ports';

/** The kinds this platform can hand a stream to today. */
const IMPLEMENTED: readonly ExternalKind[] = ['copy-link'];

export interface WebExternalPlayerDeps {
  /** This device's capability profile (`capabilityProfileFor`). */
  readonly profile: CapabilityProfile;
  /** `DeviceInfo.engine.major`, for the rules' engine ranges. */
  readonly engineMajor: number;
}

export function createWebExternalPlayer(deps: WebExternalPlayerDeps): ExternalPlayerPort {
  const { profile, engineMajor } = deps;
  return {
    options(media) {
      const rule = selectRule(
        profile,
        { mode: media.mode, container: media.container },
        engineMajor,
      );
      const kinds: ExternalKind[] = [];
      for (const route of rule?.routes ?? []) {
        if (
          route.via === 'external' &&
          IMPLEMENTED.includes(route.external) &&
          !kinds.includes(route.external)
        ) {
          kinds.push(route.external);
        }
      }
      return kinds;
    },
    // Never called for `copy-link` (the port's contract); no other kind is offered yet.
    open: (): Promise<ExternalOpenResult> => Promise.resolve('failed'),
  };
}
