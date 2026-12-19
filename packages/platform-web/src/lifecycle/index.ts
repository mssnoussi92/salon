// platform-web/lifecycle (L7, PLT; PLY-01e): the web adapter of the core's `Lifecycle` port
// (03 §3.4.7). The composition root makes one and passes it to the PlaybackController, whose own
// watchdog covers a device that reports nothing (GA-4; core/app/playback/DESIGN.md §9.1).
export { createWebLifecycle, type WebLifecycle, type WebLifecycleDeps } from './web-lifecycle.ts';
