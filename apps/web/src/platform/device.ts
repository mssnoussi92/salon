// This browser as the core sees it (03 §3.4.7 `DeviceInfo`; PLT-03's user-agent table). WSK-01's
// stand-in until PLT's `createWebPlatform()`. The UI mode built from its hint is ../ui-mode.ts.
import { detectDevice } from '@salon/core/capabilities';
import type { DeviceInfo } from '@salon/core/ports';

/** What `webDevice` reads of the page. */
export interface DeviceEnv {
  readonly document: Document;
  readonly navigator: Pick<Navigator, 'userAgent'>;
  readonly screen: Pick<Screen, 'width' | 'height'>;
  readonly devicePixelRatio: number;
  readonly isSecureContext: boolean;
}

/** iOS Safari's Home Screen app (`navigator.standalone`, not in the DOM types). */
function standalone(navigator: object): boolean {
  return Reflect.get(navigator, 'standalone') === true;
}

export function webDevice(env: DeviceEnv): DeviceInfo {
  const { userAgent } = env.navigator;
  const detected = detectDevice({ userAgent, standalone: standalone(env.navigator) });
  // A detached element answers `canPlayType` without loading anything: no stream, no second player.
  const probe = env.document.createElement('video');
  return {
    ...detected,
    screen: { w: env.screen.width, h: env.screen.height, dpr: env.devicePixelRatio },
    secureContext: env.isSecureContext,
    userAgent,
    canPlayType: (mime) => probe.canPlayType(mime),
  };
}
