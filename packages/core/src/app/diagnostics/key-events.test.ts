// The key log's events (CORE-14; ADR-0006 §1; 03 §5.3 `keys`): what US-11b's input source gives,
// kept with its known fields, and read back from salon-diag.
import { describe, expect, it } from 'vitest';
import { MAX_KEY_NAME_LENGTH, keyEventOf, readKeyEvent, type KeyEvent } from './key-events.ts';

const AT = Date.UTC(2026, 11, 12, 20);

describe('keyEventOf', () => {
  it('keeps the key’s fields with an epoch time, not the input source’s monotonic one', () => {
    const entry = {
      at: 1_234.5,
      phase: 'down',
      key: 'ArrowDown',
      code: 'ArrowDown',
      keyCode: 40,
      action: 'down',
      consumed: true,
    } as const;
    expect(keyEventOf(entry, AT)).toEqual({ ...entry, at: AT });
  });

  it('a key with no action, a Back the trap caught, a name too long', () => {
    expect(
      keyEventOf({ phase: 'up', key: '', code: '', keyCode: 461, consumed: false }, AT),
    ).toEqual({ at: AT, phase: 'up', key: '', code: '', keyCode: 461, consumed: false });
    expect(
      keyEventOf(
        {
          phase: 'down',
          key: '',
          code: '',
          keyCode: 0,
          action: 'back',
          consumed: true,
          delivery: 'popstate',
        },
        AT,
      ),
    ).toMatchObject({ action: 'back', delivery: 'popstate' });
    const long = keyEventOf(
      { phase: 'down', key: 'K'.repeat(80), code: 'C'.repeat(80), keyCode: 1, consumed: false },
      AT,
    );
    expect(long.key).toHaveLength(MAX_KEY_NAME_LENGTH);
    expect(long.code).toHaveLength(MAX_KEY_NAME_LENGTH);
  });
});

describe('readKeyEvent', () => {
  const event: KeyEvent = {
    at: AT,
    phase: 'repeat',
    key: 'MediaPlayPause',
    code: 'MediaPlayPause',
    keyCode: 179,
    action: 'playPause',
    consumed: true,
  };

  it('reads an event back as it was, its known fields only', () => {
    expect(readKeyEvent(event)).toEqual(event);
    expect(readKeyEvent({ ...event, delivery: 'popstate', extra: 'x' })).toEqual({
      ...event,
      delivery: 'popstate',
    });
    expect(readKeyEvent({ ...event, action: 'launch', delivery: 'gesture' })).toEqual({
      at: AT,
      phase: 'repeat',
      key: 'MediaPlayPause',
      code: 'MediaPlayPause',
      keyCode: 179,
      consumed: true,
    });
  });

  it('drops what isn’t a key event', () => {
    for (const bad of [
      undefined,
      42,
      { ...event, at: 'now' },
      { ...event, at: Number.NaN },
      { ...event, phase: 'press' },
      { ...event, key: 7 },
      { ...event, code: null },
      { ...event, keyCode: 1.5 },
      { ...event, keyCode: '40' },
      { ...event, consumed: 'yes' },
    ]) {
      expect(readKeyEvent(bad)).toBeUndefined();
    }
  });
});
