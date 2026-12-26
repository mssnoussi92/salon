// Receive from my phone (S04, `#/receive`; US-05a; US-05 AC1, AC3, AC7, AC9–AC11; ADR-0012 §5,
// §8–§11; 05 §4.3.1): the TV's side of the phone-to-TV handoff. The code, a QR code for the same
// channel's tailnet origin and the time left; then one row per account received, with its check,
// and Keep. Only while the companion offers the handoff (`capabilities.features.handoff`): without
// it no entry shows (US-05 AC7), and a screen open when it stops answering says so, with Type the
// details instead. The address bar is never read at start, so a typed `#/receive` opens nothing.
// This entry stays in the first download: the route and the entries' store. The screen is a lazy
// chunk (04 B7), and the HandoffService (with Valibot) and lean-qr are lazy chunks of their own.
// The send side (S05, US-05b) shares the folder, not these files.
import type { FeatureModule } from '../../shell/types.ts';
import { RECEIVE_PATH, type ReceiveDeps } from './receive-types.ts';

export { RECEIVE_FROM_FORM, RECEIVE_PATH } from './receive-types.ts';
export type { ReceiveDeps, ReceiveEntry } from './receive-types.ts';

export function receiveFeature(deps: ReceiveDeps): FeatureModule {
  return {
    id: 'receive',
    routes: [
      {
        pattern: RECEIVE_PATH,
        stage: { tableTop: 768 },
        touchLight: 'home',
        load: () => import('./receive-screen.tsx').then((m) => m.receiveScreen(deps)),
      },
    ],
  };
}
