// The samples both sides of the `SalonNative` bridge test (AND-01, ADR-0021 §5): the page's language
// here, the app's in Kotlin (AND-02). Every message has a valid one, every refusal says its code, and
// no refusal says anything of the content.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  NATIVE_ANSWERS,
  NATIVE_ERROR_CODES,
  NATIVE_LATER_TYPES,
  NATIVE_PROTOCOL,
  NATIVE_SECRET_TYPES,
  type AppMessageType,
  type NativeRefusal,
  type PageMessageType,
} from '@salon/core/ports';
import { readAppMessage, readPageMessage } from '@salon/core/schemas';

interface Refused extends NativeRefusal {
  readonly why: string;
  readonly text?: string;
  readonly message?: unknown;
}
interface Side {
  readonly valid: readonly { readonly type: string; readonly id: number }[];
  readonly refused: readonly Refused[];
}
const samples = JSON.parse(
  readFileSync(new URL('messages.json', import.meta.url), 'utf8'),
) as Record<'page' | 'app', Side> & { readonly protocol: number };

/** Records, so that a message added to the contract and not here doesn't compile. */
const PAGE: Readonly<Record<PageMessageType, true>> = {
  hello: true,
  'player.load': true,
  'player.play': true,
  'player.pause': true,
  'player.seek': true,
  'player.mute': true,
  'player.selectAudio': true,
  'player.selectText': true,
  'player.release': true,
  'player.layout': true,
  'session.meta': true,
  'session.mode': true,
  'http.send': true,
  'http.abort': true,
  'secrets.get': true,
  'secrets.set': true,
  'secrets.delete': true,
  'secrets.clear': true,
  'library.save': true,
  'library.load': true,
  'app.openExternal': true,
  'app.saveFile': true,
  'app.exit': true,
  error: true,
};
const APP: Readonly<Record<AppMessageType, true>> = {
  'hello.ok': true,
  ok: true,
  'player.firstFrame': true,
  'player.playing': true,
  'player.paused': true,
  'player.stalled': true,
  'player.ended': true,
  'player.released': true,
  'player.time': true,
  'player.tracks': true,
  'player.error': true,
  media: true,
  'http.answer': true,
  'secrets.value': true,
  'library.copy': true,
  key: true,
  back: true,
  lifecycle: true,
  insets: true,
  error: true,
};
const SIDES = [
  ['page', samples.page, PAGE, readPageMessage],
  ['app', samples.app, APP, readAppMessage],
] as const;

describe.each(SIDES)('the messages of the %s', (_name, side, types, read) => {
  it('has a valid sample of each, and each is taken as it is', () => {
    expect([...new Set(side.valid.map(({ type }) => type))].sort()).toEqual(
      Object.keys(types).sort(),
    );
    for (const message of side.valid) {
      expect(read(JSON.stringify(message)), message.type).toEqual({ ok: true, value: message });
    }
  });

  it('drops a field it doesn’t know: a newer side may have more', () => {
    for (const message of side.valid) {
      const newer = JSON.stringify({ ...message, since: 'a later protocol' });
      expect(read(newer), message.type).toEqual({ ok: true, value: message });
    }
  });

  it.each(side.refused.map((sample) => [sample.why, sample] as const))(
    'refuses %s, by its code alone',
    (_why, { text, message, to, code, fields }) => {
      const answer = read(text ?? JSON.stringify(message));
      const refusal = { ...(to && { to }), code, ...(fields && { fields }) };
      expect(answer).toEqual({ ok: false, error: refusal });
      expect(JSON.stringify(answer)).not.toMatch(
        /USER|PASS|TOKEN|provider\.example|192\.0\.2|\/\//,
      );
    },
  );

  it('names a login or an address in the messages that never reach a log, and in no other', () => {
    const secret: readonly string[] = NATIVE_SECRET_TYPES;
    const telling = side.valid
      .filter((message) => /USER|PASS|TOKEN|https?:/.test(JSON.stringify(message)))
      .map(({ type }) => type);
    expect(telling.filter((type) => !secret.includes(type))).toEqual([]);
  });
});

describe('the lists of the contract', () => {
  it('are the ones the samples were written for', () => {
    expect(samples.protocol).toBe(NATIVE_PROTOCOL.newest);
  });

  it('a stream’s address is in the two messages that play it, and the app never says one', () => {
    const withStream = [...samples.page.valid, ...samples.app.valid]
      .filter((message) => JSON.stringify(message).includes('/USER/PASS/'))
      .map(({ type }) => type);
    expect([...new Set(withStream)]).toEqual(['player.load', 'app.openExternal']);
  });

  it('each question is the page’s, and its answer the app’s', () => {
    for (const [question, answer] of Object.entries(NATIVE_ANSWERS)) {
      expect(Object.keys(PAGE)).toContain(question);
      expect(Object.keys(APP)).toContain(answer);
    }
  });

  it('a name kept for later is no message yet', () => {
    for (const type of NATIVE_LATER_TYPES) {
      expect(Object.keys({ ...PAGE, ...APP })).not.toContain(type);
      for (const read of [readPageMessage, readAppMessage]) {
        expect(read(JSON.stringify({ type, id: 1 }))).toEqual({
          ok: false,
          error: { to: 1, code: 'unsupported' },
        });
      }
    }
    expect(NATIVE_ERROR_CODES).toContain('unsupported');
  });
});
