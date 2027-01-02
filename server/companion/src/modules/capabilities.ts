// `GET /api/v1/capabilities` (CMP-01; 03 §3.4.8; ADR-0003, ADR-0010 §2): what this companion can
// do, asked by every device once per start (CORE-12). A feature is true while its module runs here;
// the devices keep the screens of the others hidden.
import type { ServerCapabilities } from '@salon/core/ports';
import { inNetworks, type CompanionConfig } from '../config.ts';
import type { CompanionModule } from './module.ts';

/**
 * This channel's address on the LAN and on the tailnet, for the handoff's QR code (ADR-0012 §5).
 * SALON_APP_ORIGINS lists the LAN address first, then the tailnet's short name, then its aliases,
 * which are never advertised (docs/06 §4.2, OD-07): the first of each kind counts.
 */
export function appOriginsOf({
  appOrigins,
  lan: lanNetworks,
}: Pick<CompanionConfig, 'appOrigins' | 'lan'>): ServerCapabilities['appOrigins'] {
  const isLan = (origin: string) => inNetworks(lanNetworks, new URL(origin).hostname);
  const lan = appOrigins.find(isLan);
  const tailnet = appOrigins.find((origin) => !isLan(origin));
  return { ...(lan === undefined ? {} : { lan }), ...(tailnet === undefined ? {} : { tailnet }) };
}

export const capabilities: CompanionModule = {
  name: 'capabilities',
  routes(app, { config, build, now, features, people }) {
    const appOrigins = appOriginsOf(config);
    app.get('', (): ServerCapabilities => ({
      apiVersion: 1,
      buildId: build.buildId,
      serverTime: now(),
      features: {
        handoff: features.has('handoff'),
        searchIndex: features.has('searchIndex'),
        titles: features.has('titles'),
        salonTitles: features.has('salonTitles'),
        titleOrigins: features.has('titleOrigins'),
        // Without the film database's key there is nobody to ask: it may come and go.
        people: features.has('people') && people.isOn(),
        relay: features.has('relay'),
        sync: features.has('sync'),
        catalogueCache: features.has('catalogueCache'),
        qaSink: features.has('qaSink'),
      },
      appOrigins,
    }));
  },
};
