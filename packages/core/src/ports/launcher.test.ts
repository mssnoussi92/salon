import { describe, expect, it } from 'vitest';
import {
  LAUNCHER_UA_TOKEN,
  SALON_HOST_PROTOCOL,
  isLauncherUserAgent,
  parseSalonHostEvent,
  parseSalonHostInfo,
  parseSalonHostOpenResult,
} from './index.ts';

const UA =
  'Mozilla/5.0 (Linux; Android 11; TV Build/X; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36';

describe('the SalonHost bridge helpers (DIST-07)', () => {
  it('recognises the launcher by its user-agent token (04 §4.2)', () => {
    expect(LAUNCHER_UA_TOKEN).toBe('SalonLauncher/1');
    expect(isLauncherUserAgent(`${UA} SalonLauncher/1`)).toBe(true);
    expect(isLauncherUserAgent(UA)).toBe(false);
    expect(isLauncherUserAgent(`${UA} SalonLauncher/10`)).toBe(false);
    expect(isLauncherUserAgent(`${UA}SalonLauncher/1`)).toBe(false);
  });

  it('accepts a well-formed info() answer', () => {
    expect(parseSalonHostInfo('{"protocol":1,"versionName":"1.0.0","sdkInt":28}')).toEqual({
      protocol: SALON_HOST_PROTOCOL,
      versionName: '1.0.0',
      sdkInt: 28,
    });
    expect(
      parseSalonHostInfo('{"protocol":1,"versionName":"1.0.0","sdkInt":28,"webView":"120.0"}'),
    ).toEqual({ protocol: 1, versionName: '1.0.0', sdkInt: 28, webView: '120.0' });
    // Versions are additive: a newer launcher is still used.
    expect(parseSalonHostInfo('{"protocol":2,"versionName":"2.0.0","sdkInt":28}')?.protocol).toBe(
      2,
    );
  });

  it.each([
    undefined,
    42,
    '',
    'not json',
    'null',
    '[]',
    '{"versionName":"1.0.0","sdkInt":28}',
    '{"protocol":1.5,"versionName":"1.0.0","sdkInt":28}',
    '{"protocol":0,"versionName":"1.0.0","sdkInt":28}',
    '{"protocol":1,"versionName":1,"sdkInt":28}',
    '{"protocol":1,"versionName":"1.0.0","sdkInt":"28"}',
    '{"protocol":1,"versionName":"1.0.0","sdkInt":28,"webView":120}',
  ])('refuses the info answer %j', (raw) => {
    expect(parseSalonHostInfo(raw)).toBeNull();
  });

  it('accepts bridged keys and lifecycle events', () => {
    expect(parseSalonHostEvent('{"type":"key","action":"back","phase":"down"}')).toEqual({
      type: 'key',
      action: 'back',
      phase: 'down',
    });
    expect(parseSalonHostEvent('{"type":"key","action":"channelUp","phase":"up"}')).toEqual({
      type: 'key',
      action: 'channelUp',
      phase: 'up',
    });
    expect(parseSalonHostEvent('{"type":"key","action":"down","phase":"repeat"}')).toEqual({
      type: 'key',
      action: 'down',
      phase: 'repeat',
    });
    expect(parseSalonHostEvent('{"type":"lifecycle","event":"hidden"}')).toEqual({
      type: 'lifecycle',
      event: 'hidden',
    });
  });

  it.each([
    undefined,
    { type: 'key', action: 'back', phase: 'down' }, // an object, not the JSON string
    '{"type":"key","action":"jump","phase":"down"}',
    '{"type":"key","action":"back","phase":"hold"}',
    '{"type":"lifecycle","event":"sleep"}',
    '{"type":"navigate","url":"http://provider.example:8080/"}',
    '"back"',
  ])('ignores the event detail %j', (detail) => {
    expect(parseSalonHostEvent(detail)).toBeNull();
  });

  it('reads openExternal() results, anything unexpected as failed', () => {
    expect(parseSalonHostOpenResult('opened')).toBe('opened');
    expect(parseSalonHostOpenResult('no-app')).toBe('no-app');
    expect(parseSalonHostOpenResult('failed')).toBe('failed');
    expect(parseSalonHostOpenResult('OPENED')).toBe('failed');
    expect(parseSalonHostOpenResult(undefined)).toBe('failed');
  });
});
