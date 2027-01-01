import { describe, expect, it, vi } from 'vitest';
import {
  NATIVE_MAX_CHARS,
  NATIVE_PROTOCOL,
  type PageMessage,
  type SalonNativePort,
} from '@salon/core/ports';
import { readPageMessage } from '@salon/core/schemas';
import { FAKE_FACTS, createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import {
  SECRETS,
  SECRET_URL,
  flush,
  greeted,
  handClock,
  join,
  keptLog,
} from '../page.test-support.ts';
import { NATIVE_ANSWER_MS, NativeRefused, createNativeBridge } from './index.ts';

const POST = {
  type: 'http.send',
  request: 'r-1',
  method: 'POST',
  url: SECRET_URL,
  timeoutMs: 1000,
} as const;
const newer = { oldest: NATIVE_PROTOCOL.newest + 1, newest: NATIVE_PROTOCOL.newest + 2 };

/** An app that says only what the test makes it say. */
function silent() {
  const said: PageMessage[] = [];
  const port: SalonNativePort = {
    onmessage: null,
    postMessage(text) {
      const read = readPageMessage(text);
      if (!read.ok) throw new Error('the page broke the contract');
      said.push(read.value);
    },
  };
  const clock = handClock();
  const log = keptLog();
  const bridge = createNativeBridge({ port, clock, buildId: 'test' });
  bridge.logTo(log);
  const hear = (data: unknown): void => port.onmessage?.({ data: data as string });
  const tell = (message: object): void => hear(JSON.stringify(message));
  const greet = async (): Promise<void> => {
    const hello = bridge.hello();
    tell({ type: 'hello.ok', id: 1, to: 1, protocol: NATIVE_PROTOCOL, ...FAKE_FACTS.tv });
    await hello;
    said.length = 0;
  };
  return { said, port, clock, log, bridge, hear, tell, greet };
}

/** Why a question got no answer; undefined when it got one. */
const codeOf = (asked: Promise<unknown>): Promise<string | undefined> =>
  asked.then(
    () => undefined,
    (error: unknown) => (error instanceof NativeRefused ? error.code : String(error)),
  );
const load = (bridge: ReturnType<typeof silent>['bridge']) => bridge.ask({ type: 'library.load' });
const copy = (id: number, to: number, value: string | null) => ({
  type: 'library.copy',
  id,
  to,
  copy: value,
});

describe('hello', () => {
  it('gives the facts and the protocol that both speak', async () => {
    const { bridge } = join(createFakeSalonNative({ ui: 'touch' }));
    const { facts, protocol } = await bridge.hello();
    expect(facts.ui).toBe('touch');
    expect(protocol).toBe(NATIVE_PROTOCOL.newest);
  });

  it('with an app that shares no protocol, sends nothing but the way out', async () => {
    const { app, bridge } = join(createFakeSalonNative({ protocol: newer }));
    expect((await bridge.hello()).protocol).toBeNull();
    await expect(load(bridge)).rejects.toMatchObject({ code: 'unsupported' });
    expect(bridge.tell({ type: 'http.abort', request: 'r-1' })).toBe(false);
    expect(app.heard.map(({ type }) => type)).toEqual(['hello']);
    expect(bridge.tell({ type: 'app.exit' })).toBe(true);
    expect(app.left).toBe(true);
  });

  it('comes first: nothing goes before it', async () => {
    // The fake app refuses by itself: this one doesn't, so the bridge must.
    const { bridge, said } = silent();
    expect(bridge.tell({ type: 'http.abort', request: 'r-1' })).toBe(false);
    await expect(load(bridge)).rejects.toMatchObject({ code: 'not-ready' });
    expect(said).toEqual([]);
  });

  it('only leaving goes without its answer: the app, greeted, has left Back to the page', () => {
    const { bridge, said } = silent();
    void bridge.hello();
    expect(bridge.tell({ type: 'http.abort', request: 'r-1' })).toBe(false);
    expect(bridge.tell({ type: 'app.exit' })).toBe(true);
    expect(said.map(({ type }) => type)).toEqual(['hello', 'app.exit']);
  });

  it('gives up on an app that says nothing', async () => {
    const { bridge, clock } = silent();
    const hello = bridge.hello();
    const refused = codeOf(hello);
    await clock.advance(NATIVE_ANSWER_MS);
    expect(await refused).toBe('failed');
    expect(clock.pending).toBe(0);
  });
});

describe('answers', () => {
  it('finds each question whatever the order', async () => {
    const { bridge, tell, greet, clock } = silent();
    await greet();
    const [first, second] = [load(bridge), load(bridge)];
    tell(copy(2, 3, 'second'));
    tell(copy(3, 2, 'first'));
    expect((await first).copy).toBe('first');
    expect((await second).copy).toBe('second');
    expect(clock.pending).toBe(0);
  });

  it('takes the first of two, and none that nobody asked for', async () => {
    const { bridge, tell, greet, log } = silent();
    await greet();
    const heard = vi.fn();
    bridge.on('library.copy', heard);
    const asked = load(bridge);
    tell(copy(2, 2, 'one'));
    tell(copy(3, 2, 'two'));
    tell(copy(4, 99, 'three'));
    expect((await asked).copy).toBe('one');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(log.text()).toContain('an answer to nothing');
  });

  it('refuses an answer of the wrong type, or an unreadable one, and ends the question', async () => {
    const { bridge, tell, greet, said } = silent();
    await greet();
    const wrong = codeOf(load(bridge));
    tell({ type: 'ok', id: 2, to: 2 });
    expect(await wrong).toBe('invalid');
    const unreadable = codeOf(load(bridge));
    tell({ type: 'library.copy', id: 3, to: 3, copy: 7 });
    expect(await unreadable).toBe('invalid');
    expect(said[said.length - 1]).toMatchObject({ type: 'error', to: 3, code: 'invalid' });
  });

  it('says the code of the error that the app sends', async () => {
    const { bridge } = await greeted(createFakeSalonNative({ facts: { features: [] } }));
    const asked = bridge.ask({
      type: 'app.saveFile',
      name: 'salon.json',
      mimeType: 'application/json',
      text: '{}',
    });
    await expect(asked).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('comes to nothing when the app goes away in the middle, and a late answer changes nothing', async () => {
    const { bridge, tell, greet, clock, port } = silent();
    await greet();
    const asked = codeOf(load(bridge));
    await clock.advance(NATIVE_ANSWER_MS);
    expect(await asked).toBe('failed');
    expect(() => tell(copy(2, 2, 'late'))).not.toThrow();
    // A port that is dead.
    port.postMessage = () => {
      throw new Error(SECRET_URL);
    };
    await expect(bridge.ask(POST)).rejects.toMatchObject({ message: 'SalonNative: failed' });
    expect(bridge.tell({ type: 'app.exit' })).toBe(false);
    expect(clock.pending).toBe(0);
  });

  it('waits for a person as long as they take', async () => {
    const { bridge, greet, clock } = silent();
    await greet();
    void bridge.ask({ type: 'library.load' }, { timeoutMs: Infinity });
    expect(clock.pending).toBe(0);
  });
});

describe('what cannot be read', () => {
  it.each([
    ['not text', 7],
    ['not JSON', '{'],
    ['not an object', 'null'],
    ['a type of a newer app', JSON.stringify({ type: 'cast.found', id: 9 })],
    ['a field that is wrong', JSON.stringify({ type: 'key', id: 9, action: 'fly', phase: 'down' })],
    ['too long', JSON.stringify({ type: 'back', id: 9, pad: 'x'.repeat(NATIVE_MAX_CHARS.long) })],
  ])('answers %s with an error, and goes on', async (_what, data) => {
    const { bridge, hear, tell, greet, said } = silent();
    await greet();
    const back = vi.fn();
    bridge.on('back', back);
    hear(data);
    expect(said.map(({ type }) => type)).toEqual(['error']);
    tell({ type: 'back', id: 10 });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('never answers an error, so that two ends cannot go on for ever', async () => {
    const { hear, greet, said } = silent();
    await greet();
    hear(JSON.stringify({ type: 'error', id: 9, code: 'no such code' }));
    hear(JSON.stringify({ type: 'error', id: 10, to: 99, code: 'invalid' }));
    expect(said).toEqual([]);
  });

  it('sends no message that is too long', async () => {
    const { app, bridge } = await greeted(createFakeSalonNative());
    const url = `http://provider.example:8080/${'x'.repeat(NATIVE_MAX_CHARS.usual)}`;
    expect(bridge.tell({ type: 'http.abort', request: url })).toBe(false);
    expect(app.heard.map(({ type }) => type)).toEqual(['hello']);
  });
});

describe('listeners', () => {
  it('hear the last state at once, whenever they come', async () => {
    const insets = { top: 24, right: 0, bottom: 16, left: 0 };
    const { app, bridge } = await greeted(createFakeSalonNative({ insets }));
    const heard = vi.fn();
    bridge.on('insets', heard);
    expect(heard).toHaveBeenCalledWith(expect.objectContaining(insets));
    app.home();
    await flush();
    const state = vi.fn();
    bridge.on('lifecycle', state);
    expect(state).toHaveBeenCalledWith(expect.objectContaining({ state: 'hidden' }));
    app.dispose();
  });

  it('are each called, though one throws, until they leave', async () => {
    const { app, bridge, log } = await greeted(createFakeSalonNative());
    const second = vi.fn();
    bridge.on('back', () => {
      throw new Error(SECRET_URL);
    });
    const leave = bridge.on('back', second);
    app.back();
    await flush();
    leave();
    app.back();
    await flush();
    expect(second).toHaveBeenCalledTimes(1);
    expect(log.text()).toContain('a listener failed');
    expect(log.text()).not.toMatch(SECRETS);
  });

  it('leaves the app when Back finds nobody', async () => {
    const { app } = await greeted(createFakeSalonNative());
    app.back();
    await flush();
    expect(app.left).toBe(true);
  });
});

it('logs a type, a number and a code: never a login or an address', async () => {
  const { app, bridge, log, port } = await greeted(createFakeSalonNative());
  await bridge.ask(POST);
  const account = '00112233445566778899aabbccddeeff' as never;
  const secrets = { username: 'USER', password: 'PASS' };
  await bridge.ask({ type: 'secrets.set', account, secrets });
  port.onmessage?.({
    data: JSON.stringify({ type: 'secrets.value', id: 900, to: 900, secrets: { x: SECRET_URL } }),
  });
  app.loseRenderer();
  port.postMessage = () => {
    throw new Error(SECRET_URL);
  };
  const error = await bridge.ask(POST).catch((caught: unknown) => caught);
  expect(String(error)).not.toMatch(SECRETS);
  expect(log.text()).toContain('http.send');
  expect(log.text()).not.toMatch(SECRETS);
});
