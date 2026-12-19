// Subtitles from outside the stream on the one `<video>` (PLY-07a; core/app/playback DESIGN.md
// §10.2): a `<track kind="subtitles">` whose `src` is a `blob:` URL of the WebVTT text the
// controller made (CSP `media-src` keeps `blob:`, 03 §7.3). Off is the `hidden` mode: the cues stay
// loaded, so turning them on again shows them at once. A new text (another file, another offset)
// replaces the element; the same text only changes the mode. The engine removes it when it lets its
// source go, and the URL is revoked with it. The looks are the player's `::cue` rule: no style
// attribute (CSP). Never logged; the words live in the blob and the element only.
import type { OutsideTextTrack } from '@salon/core/app';
import type { TextTrackLike } from './html5-tracks.ts';

export class OutsideTrack {
  private readonly video: HTMLVideoElement;
  private element: HTMLTrackElement | null = null;
  private url: string | null = null;
  private vtt: string | null = null;

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  /** Its text track while it is on the element: the engine leaves it out of the stream's own. */
  get textTrack(): TextTrackLike | null {
    return this.element?.track ?? null;
  }

  /** On the element as given, or gone for null. */
  show(next: OutsideTextTrack | null): void {
    if (next === null) {
      this.clear();
      return;
    }
    if (this.element === null || this.vtt !== next.vtt) this.replace(next);
    const track = this.element?.track;
    const mode: TextTrackMode = next.showing ? 'showing' : 'hidden';
    if (track !== undefined && track.mode !== mode) track.mode = mode;
  }

  /** Off the element, its URL revoked. */
  clear(): void {
    const element = this.element;
    if (element !== null) {
      // Disabled first: a track element removed while showing can leave its last cue on screen.
      element.track.mode = 'disabled';
      element.remove();
    }
    if (this.url !== null) URL.revokeObjectURL(this.url);
    this.element = null;
    this.url = null;
    this.vtt = null;
  }

  private replace(next: OutsideTextTrack): void {
    this.clear();
    const element = this.video.ownerDocument.createElement('track');
    element.kind = 'subtitles';
    element.label = next.label;
    this.url = URL.createObjectURL(new Blob([next.vtt], { type: 'text/vtt' }));
    element.src = this.url;
    this.video.appendChild(element);
    this.element = element;
    this.vtt = next.vtt;
  }
}
