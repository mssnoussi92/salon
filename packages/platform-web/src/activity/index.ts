// platform-web/activity (L7, PLT; US-47): taps, clicks and mouse moves as input for the
// PlaybackController's live idle count and watchdog (core/app/playback `ActivitySource`), which
// the frozen InputSource, key presses only, doesn't carry. The composition root makes one.
export {
  createPointerActivity,
  type PointerActivity,
  type PointerActivityDeps,
} from './pointer-activity.ts';
