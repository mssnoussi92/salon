// platform-web/engines (L7, PLT): the web player engines behind the frozen PlayerEngine port
// (ADR-0005 §2; 03 §3.4.5) and the one `<video>` they share. `html5` (PLY-01c), in the first
// download; `hlsjs` (PLY-01d), whose factory loads the engine and hls.js as lazy chunks. The
// composition root makes one host from its `<video>` and passes the factories to the
// PlaybackController.
export { createHtml5EngineFactory } from './html5-engine.ts';
export { createHlsjsEngineFactory } from './hlsjs-factory.ts';
export { createVideoHost } from './video-host.ts';
