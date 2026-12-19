// platform-web/external (L7, PLT; US-45a, US-45d): the web adapter of the core's
// `ExternalPlayerPort` (03 §3.4.7). The composition root makes one from the device's profile, the
// clock and the lifecycle, and passes it to the PlaybackController, which offers its kinds
// (`externalOptions`) and hands it the streams.
export { createWebExternalPlayer, type WebExternalPlayerDeps } from './web-external-player.ts';
