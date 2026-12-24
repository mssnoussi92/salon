// The platform pieces in happy-dom: PLT-03's key maps through the input source (US-11b), and
// WSK-01's stand-in for the device. The page lifecycle is platform-web's (PLY-01e); the UI mode
// is ../ui-mode.test.ts (US-15).
import { actionForKey, keyMapFor } from '@salon/core/capabilities';
import type { DeviceFamily, InputAction } from '@salon/core/ports';
import { createInputSource } from '@salon/ui';
import { afterEach, describe, expect, it } from 'vitest';
import { webDevice } from './device.ts';

afterEach(() => {
  document.body.replaceChildren();
});

/** The input source (US-11b) with PLT-03's key map for a device family, as the root builds it. */
function inputFor(family: DeviceFamily, major = 120) {
  const keyMap = keyMapFor({ family, engine: { name: 'chromium', major } });
  const input = createInputSource({
    document,
    keys: (key) => actionForKey(keyMap, key),
    clock: { monotonic: () => 0, after: () => () => undefined },
    mode: 'keys',
  });
  const seen: InputAction[] = [];
  input.subscribe((event) => {
    if (event.phase === 'down') seen.push(event.action);
  });
  /** One press, down and up: the action it gave, if any. */
  const press = (key: string, keyCode = 0): InputAction | undefined => {
    const before = seen.length;
    const init = { key, keyCode, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent('keydown', init));
    document.body.dispatchEvent(new KeyboardEvent('keyup', init));
    return seen.length > before ? seen[before] : undefined;
  };
  return { input, press };
}

describe('the input source with PLT-03’s key maps (US-11b; 05 §5.7, §6.1)', () => {
  it('desktop: arrows, Enter = OK, Escape and Backspace = Back, Space = play/pause, PageUp/PageDown = CH±', () => {
    const { input, press } = inputFor('desktop-chromium');
    const names = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'];
    expect([...names, 'Backspace'].map((name) => press(name))).toEqual([
      'up',
      'down',
      'left',
      'right',
      'ok',
      'back',
      'back',
    ]);
    expect([' ', 'PageUp', 'PageDown', '7', 'MediaPlayPause'].map((name) => press(name))).toEqual([
      'playPause',
      'channelUp',
      'channelDown',
      'digit7',
      'playPause',
    ]);
    expect(press('q')).toBeUndefined();
    input.dispose();
  });

  it('the LG browser: by code when webOS names a key "" or Unidentified; Back is 461; no digits or CH±', () => {
    const { input, press } = inputFor('lg-webos-browser', 79);
    expect(press('', 461)).toBe('back');
    expect(press('Unidentified', 38)).toBe('up');
    expect(press('Unidentified', 13)).toBe('ok');
    expect(press('ArrowLeft', 37)).toBe('left');
    expect([press('', 415), press('', 19), press('', 413), press('', 403)]).toEqual([
      'play',
      'pause',
      'stop',
      'red',
    ]);
    expect([press('5', 53), press('ChannelUp', 33), press('Escape', 27)]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    input.dispose();
  });

  it('the CHiQ launcher: the remote’s names, digits and CH±; Back is the bridge, or the Escape its app sends', () => {
    const { input, press } = inputFor('android-launcher');
    const names = ['ArrowUp', 'Enter', 'MediaPlayPause', 'ChannelUp', '5', 'ColorF0Red'];
    expect(names.map((name) => press(name))).toEqual([
      'up',
      'ok',
      'playPause',
      'channelUp',
      'digit5',
      'red',
    ]);
    expect([press('Escape'), press('', 461), press('GoBack')]).toEqual([
      'back',
      undefined,
      undefined,
    ]);
    input.dispose();
  });

  it.each(['android-tv-browser', 'android-browser'] as const)(
    'the default TV and an Android phone or tablet (%s, OD-13): the same keys, Back through the history (US-12)',
    (family) => {
      const { input, press } = inputFor(family);
      const names = ['ArrowDown', 'Enter', 'ChannelDown', 'MediaFastForward'];
      expect(names.map((name) => press(name))).toEqual([
        'down',
        'ok',
        'channelDown',
        'fastForward',
      ]);
      expect(press('Escape')).toBeUndefined();
      input.dispose();
    },
  );

  it('the iPhone has no keys', () => {
    const { input, press } = inputFor('ios-safari');
    expect([press('ArrowUp'), press('Enter')]).toEqual([undefined, undefined]);
    input.dispose();
  });
});

describe('the device', () => {
  const env = (userAgent: string, standalone = false) => ({
    document,
    navigator: Object.assign({ userAgent }, standalone ? { standalone } : {}),
    screen: { width: 1920, height: 1080 },
    devicePixelRatio: 1,
    isSecureContext: false,
  });

  it('describes a desktop Chrome from its user agent', () => {
    const device = webDevice(
      env(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      ),
    );
    expect(device).toMatchObject({
      family: 'desktop-chromium',
      engine: { name: 'chromium', major: 120 },
      uiModeHint: 'desktop',
      screen: { w: 1920, h: 1080, dpr: 1 },
      secureContext: false,
    });
    expect(['', 'maybe', 'probably']).toContain(device.canPlayType('video/mp4'));
  });
});
