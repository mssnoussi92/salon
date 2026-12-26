// Phone-to-TV login (ONB-05, SRV-19; ADR-0012 as amended by DOC-0012b; 05 §4.3; OD-16): the
// screens over CORE-17's HandoffService, only where the companion offers the handoff.
// - Send to TV (US-05b; S05 at `#/send?code=`, 03 §3.6): the phone, the tablet and the desktop send
//   the saved accounts they tick, or a new one, to the TV that shows a code. Accounts' top action
//   and each account's menu open it (`sendToTvPath`), only with the companion; the TV's QR code
//   opens it with the code filled in. A lazy chunk (04 B7): this entry, in the first download,
//   holds the route.
import type { AccountId } from '@salon/core/domain';
import type { FeatureModule } from '../../shell/types.ts';
import type { SendToTvDeps } from './send-types.ts';

export type { HandoffAvailability, HandoffSender, SendForm, SendToTvDeps } from './send-types.ts';

/** Send to TV's route (03 §3.6: `#/send?code=`). */
export const SEND_PATH = '/send';

/** Send to TV; from an account's menu, with that account ticked (its random ID, never a credential). */
export function sendToTvPath(id?: AccountId): string {
  return id === undefined ? SEND_PATH : `${SEND_PATH}?id=${encodeURIComponent(id)}`;
}

export function sendToTvFeature(deps: SendToTvDeps): FeatureModule {
  return {
    id: 'send-to-tv',
    routes: [
      {
        pattern: SEND_PATH,
        touchLight: 'section',
        load: () => import('./send-screen.tsx').then((m) => m.sendScreen(deps)),
      },
    ],
  };
}
