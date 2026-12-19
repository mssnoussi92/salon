// "Subtitles may not show on this device." (US-44a; PRD US-44 AC9; 05 §4.18): the kit's Notice,
// one line with the info icon, never focusable, in both languages.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { kit, unmountKits } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from './messages.en.ts';
import { tracksFr } from './messages.fr.ts';
import { SubtitleNotice } from './notice.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  unmountKits();
  dom.restore();
});

describe('SubtitleNotice', () => {
  it('says it in one line with the info icon, and takes no focus', () => {
    const k = kit();
    k.show(<SubtitleNotice />);
    expect(k.host.textContent).toBe(tracksEn['tracks.notice']);
    expect(k.host.querySelector('svg')).not.toBeNull();
    expect(k.host.querySelector('button, [tabindex]')).toBeNull();
  });

  it('in French', () => {
    const k = kit('fr');
    k.show(<SubtitleNotice />);
    expect(k.host.textContent).toBe(tracksFr['tracks.notice']);
  });
});
