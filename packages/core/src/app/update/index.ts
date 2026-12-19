// App updates without a service worker (CORE-13; SRV-20, US-62 AC4; ADR-0009 §4, ADR-0013): the
// UpdateService, which compares this page's build with `/version.json` and offers the reload.
export {
  buildIdFromBase,
  createUpdateService,
  deployedBuildId,
  type UpdateOffer,
  type UpdateService,
  type UpdateServiceDeps,
} from './update-service.ts';
