// The two readers of the `SalonNative` bridge (AND-01, ADR-0021 §5): their order, their sizes, and
// their types against the port's. A sample of every message, valid and refused, is read in packages/
// test-fixtures/salon-native, where the Kotlin tests find it too.
import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  NATIVE_LONG_TYPES,
  NATIVE_MAX_CHARS,
  NATIVE_MAX_FIELDS,
  NATIVE_PROTOCOL,
  commonProtocol,
  type AppMessage,
  type NativeRefusal,
  type PageMessage,
  type PlayerEngineFactory,
} from '../ports/index.ts';
import { BACKUP_MAX_BYTES, readAppMessage, readPageMessage } from './index.ts';
import type { AppSchemas, PageSchemas } from './native.ts';

/** The same shape without what tells the two apart: `readonly`, and how the type was put together. */
type Plain<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer One)[]
    ? readonly Plain<One>[]
    : { readonly [Key in keyof T]: Plain<T[Key]> };
type OutputOf<Schemas extends Readonly<Record<string, v.GenericSchema>>> = {
  readonly [Type in keyof Schemas]: v.InferOutput<Schemas[Type]>;
}[keyof Schemas];

const refused = (error: NativeRefusal) => ({ ok: false, error });
const json = (message: PageMessage | AppMessage): string => JSON.stringify(message);

describe('commonProtocol: the lower of the two newest, when both still speak it', () => {
  it.each([
    [{ oldest: 1, newest: 1 }, { oldest: 1, newest: 1 }, 1],
    [{ oldest: 1, newest: 1 }, { oldest: 1, newest: 4 }, 1],
    [{ oldest: 2, newest: 5 }, { oldest: 1, newest: 3 }, 3],
    [{ oldest: 1, newest: 2 }, { oldest: 3, newest: 4 }, null],
    [{ oldest: 3, newest: 4 }, { oldest: 1, newest: 2 }, null],
  ])('%j and %j → %s', (ours, theirs, common) => {
    expect(commonProtocol(ours, theirs)).toBe(common);
    expect(commonProtocol(theirs, ours)).toBe(common);
  });

  it('this build speaks protocols 1 and 2', () => {
    expect(NATIVE_PROTOCOL).toEqual({ oldest: 1, newest: 2 });
  });
});

describe('the readers', () => {
  it('give the port’s messages, each field of them, and the engine can be under the page', () => {
    expectTypeOf<Plain<OutputOf<PageSchemas>>>().toEqualTypeOf<Plain<PageMessage>>();
    expectTypeOf<Plain<OutputOf<AppSchemas>>>().toEqualTypeOf<Plain<AppMessage>>();
    expectTypeOf<PlayerEngineFactory['presentation']>().toEqualTypeOf<
      'embedded' | 'underlay' | 'native-fullscreen'
    >();
  });

  it('refuse what isn’t a text: a listener may be given bytes', () => {
    for (const data of [undefined, null, 7, new Uint8Array(3), { type: 'back', id: 1 }]) {
      expect(readAppMessage(data)).toEqual(refused({ code: 'malformed' }));
    }
  });

  it('refuse a usual message over 64 Ki characters, by its number', () => {
    const { usual } = NATIVE_MAX_CHARS;
    const empty = json({ type: 'session.meta', id: 5, title: '', live: true });
    const just = json({
      type: 'session.meta',
      id: 5,
      title: 'x'.repeat(usual - empty.length),
      live: true,
    });
    expect(just).toHaveLength(usual);
    // Its length is right, its title isn't.
    expect(readPageMessage(just)).toEqual(refused({ to: 5, code: 'invalid', fields: ['title'] }));
    expect(readPageMessage(`${just} `)).toEqual(refused({ to: 5, code: 'too-large' }));
  });

  it('take the largest export file in one message, and read nothing longer', () => {
    const { long } = NATIVE_MAX_CHARS;
    // Its every character a quote: twice as long inside a message.
    const copy = '"'.repeat(BACKUP_MAX_BYTES);
    const message: PageMessage = { type: 'library.save', id: 6, copy };
    const text = json(message);
    expect(text.length).toBeLessThanOrEqual(long);
    expect(readPageMessage(text).ok).toBe(true);
    expect(readPageMessage(text + ' '.repeat(long - text.length + 1))).toEqual(
      refused({ code: 'too-large' }),
    );
    expect(NATIVE_LONG_TYPES).toContain('library.save');
  });

  it('name each wrong field once, ten at most', () => {
    const tracks = Array.from({ length: 30 }, () => ({ id: '' }));
    const read = readAppMessage(
      JSON.stringify({ type: 'player.tracks', id: 7, seq: 1, audio: tracks, text: [] }),
    );
    if (read.ok) throw new Error('taken');
    expect(read.error).toMatchObject({ to: 7, code: 'invalid' });
    expect(read.error.fields).toHaveLength(NATIVE_MAX_FIELDS);
    expect(read.error.fields?.[0]).toBe('audio.0.id');
  });

  it('take an app that has more than this page knows', () => {
    const hello = {
      type: 'hello.ok',
      id: 1,
      to: 1,
      protocol: { oldest: 1, newest: 2 },
      app: { versionName: '2.0.0', versionCode: 900_000 },
      sdkInt: 37,
      ui: 'touch',
      memory: { totalMb: 8000, lowRam: false },
      features: ['save-file', 'holograms'],
      decoders: { video: [{ codec: 'av2', maxHeight: 4320 }], audio: ['ac4'] },
      outputs: { audio: ['ac4'] },
    };
    expect(readAppMessage(JSON.stringify(hello))).toEqual({
      ok: true,
      value: { ...hello, features: ['save-file'] },
    });
  });
});
