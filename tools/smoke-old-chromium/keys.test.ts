import { describe, expect, it } from 'vitest';
import {
  DPAD_KEYS,
  LG_BACK,
  LG_BACK_GO_BACK,
  checkPress,
  chromeMajor,
  parseKeyLog,
  pressParams,
  type KeyLogEntry,
  type KeySpec,
} from './keys.ts';

const ARROW_DOWN = DPAD_KEYS.find((spec) => spec.key === 'ArrowDown') as KeySpec;
const ENTER = DPAD_KEYS.find((spec) => spec.key === 'Enter') as KeySpec;

/** What a browser logs for a real press of `spec`. */
function logOf(spec: KeySpec, overrides: Partial<KeyLogEntry> = {}): KeyLogEntry[] {
  const base = {
    key: spec.key,
    code: spec.code,
    keyCode: spec.keyCode,
    which: spec.keyCode,
    isTrusted: true,
  };
  return [
    { type: 'keydown', ...base, ...overrides },
    { type: 'keyup', ...base, ...overrides },
  ];
}

describe('the keys', () => {
  it('are the D-pad and Enter with their DOM key codes', () => {
    expect(DPAD_KEYS.map((spec) => [spec.key, spec.keyCode])).toEqual([
      ['ArrowUp', 38],
      ['ArrowDown', 40],
      ['ArrowLeft', 37],
      ['ArrowRight', 39],
      ['Enter', 13],
    ]);
    expect(LG_BACK).toMatchObject({ key: '', code: '', keyCode: 461 });
    expect(LG_BACK_GO_BACK).toMatchObject({ key: 'GoBack', keyCode: 461 });
  });
});

describe('pressParams', () => {
  it('sends a non-text key as rawKeyDown then keyUp', () => {
    expect(pressParams(ARROW_DOWN)).toEqual([
      { type: 'rawKeyDown', windowsVirtualKeyCode: 40, key: 'ArrowDown', code: 'ArrowDown' },
      { type: 'keyUp', windowsVirtualKeyCode: 40, key: 'ArrowDown', code: 'ArrowDown' },
    ]);
  });

  it('sends Enter as keyDown with its text, so the page also gets keypress', () => {
    expect(pressParams(ENTER)[0]).toEqual({
      type: 'keyDown',
      windowsVirtualKeyCode: 13,
      key: 'Enter',
      code: 'Enter',
      text: '\r',
      unmodifiedText: '\r',
    });
  });

  it('sends LG Back as windowsVirtualKeyCode 461 and nothing else (04 §6.5)', () => {
    expect(pressParams(LG_BACK)).toEqual([
      { type: 'rawKeyDown', windowsVirtualKeyCode: 461 },
      { type: 'keyUp', windowsVirtualKeyCode: 461 },
    ]);
    expect(pressParams(LG_BACK_GO_BACK)[0]).toEqual({
      type: 'rawKeyDown',
      windowsVirtualKeyCode: 461,
      key: 'GoBack',
    });
  });
});

describe('checkPress', () => {
  it('passes a trusted keydown and keyup that match', () => {
    const result = checkPress(ARROW_DOWN, logOf(ARROW_DOWN));
    expect(result).toEqual({
      label: 'ArrowDown',
      pass: true,
      detail: 'keydown key="ArrowDown" code="ArrowDown" keyCode=40 which=40 trusted',
    });
  });

  it('accepts "" or "Unidentified" when the key has no DOM key value', () => {
    expect(checkPress(LG_BACK, logOf(LG_BACK)).pass).toBe(true);
    expect(checkPress(LG_BACK, logOf(LG_BACK, { key: 'Unidentified' })).pass).toBe(true);
    expect(checkPress(LG_BACK, logOf(LG_BACK, { key: 'GoBack' })).pass).toBe(false);
  });

  it('fails when nothing arrived', () => {
    expect(checkPress(ENTER, [])).toMatchObject({
      pass: false,
      detail: 'no keydown event; no keyup event',
    });
  });

  it('fails on a wrong key, code, keyCode or which', () => {
    const result = checkPress(
      ARROW_DOWN,
      logOf(ARROW_DOWN, { key: 'Down', code: 'Numpad2', keyCode: 98, which: 0 }),
    );
    expect(result.pass).toBe(false);
    expect(result.detail).toContain('keydown: key "Down", expected "ArrowDown"');
    expect(result.detail).toContain('keydown: code "Numpad2", expected "ArrowDown"');
    expect(result.detail).toContain('keydown: keyCode 98, expected 40');
    expect(result.detail).toContain('keyup: which 0, expected 40');
  });

  it('fails on a code where the key has none', () => {
    const result = checkPress(LG_BACK, logOf(LG_BACK, { code: 'BrowserBack' }));
    expect(result.detail).toContain('code "BrowserBack", expected ""');
  });

  it('fails on a synthetic (untrusted) event', () => {
    const result = checkPress(LG_BACK, logOf(LG_BACK, { isTrusted: false }));
    expect(result.pass).toBe(false);
    expect(result.detail).toContain('isTrusted is false');
  });

  it('fails when the events come in the wrong order or there are extra ones', () => {
    const [down, up] = logOf(ENTER) as [KeyLogEntry, KeyLogEntry];
    expect(checkPress(ENTER, [up, down]).detail).toContain('expected keydown, got keyup');
    const extra = checkPress(ENTER, [down, up, down]);
    expect(extra.pass).toBe(false);
    expect(extra.detail).toBe(
      '1 extra event(s): keydown key="Enter" code="Enter" keyCode=13 which=13 trusted',
    );
  });
});

describe('parseKeyLog', () => {
  it('keeps well-formed entries and drops other fields', () => {
    const [entry] = logOf(ENTER);
    expect(parseKeyLog([{ ...entry, extra: 1 }])).toEqual([entry]);
  });

  it('refuses anything else', () => {
    expect(() => parseKeyLog(undefined)).toThrow('no key log');
    expect(() => parseKeyLog([null])).toThrow('entry 0');
    expect(() => parseKeyLog([{ type: 'keydown', key: 'x' }])).toThrow('entry 0');
  });
});

describe('chromeMajor', () => {
  it('reads the Chrome major version, headless or not', () => {
    expect(
      chromeMajor(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/79.0.3945.0 Safari/537.36',
      ),
    ).toBe(79);
    expect(chromeMajor('Mozilla/5.0 (Linux) Chrome/159.0.8154.6 Safari/537.36')).toBe(159);
  });

  it('returns undefined without a Chrome token', () => {
    expect(
      chromeMajor('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'),
    ).toBeUndefined();
    expect(chromeMajor('NotChrome/79.0')).toBeUndefined();
  });
});
