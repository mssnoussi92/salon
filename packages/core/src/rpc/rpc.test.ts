import { describe, expect, it, vi } from 'vitest';
import { AppFailure, appError, fail } from '../domain/index.ts';
import type { AppError } from '../domain/index.ts';
import type { LogFields, Logger } from '../ports/index.ts';
import { createRpcClient } from './client.ts';
import { createInProcessChannel } from './in-process.ts';
import { RPC_VERSION } from './protocol.ts';
import type { RpcMessageEvent, RpcMethods, RpcPort } from './protocol.ts';
import { createRpcServer } from './server.ts';

// Placeholders only (AGENTS.md rule 2): a stream URL with credentials in its path.
const STREAM_URL = 'http://provider.example:8080/live/USER/PASS/1.m3u8';

/** Lets every pending promise chain run: the in-process channel delivers in microtasks. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Line {
  readonly level: string;
  readonly message: string;
  readonly fields?: LogFields;
}

function recordingLogger(): { readonly log: Logger; readonly lines: Line[] } {
  const lines: Line[] = [];
  const write =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      lines.push(fields === undefined ? { level, message } : { level, message, fields });
    };
  return {
    lines,
    log: { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') },
  };
}

interface Options {
  readonly signal?: AbortSignal;
  readonly priority?: string;
}

/** What the server serves. */
interface Served {
  echo(value: unknown): Promise<unknown>;
  add(a: number, b: number): Promise<number>;
  /** Settles when the test says so; the signal is an argument. */
  wait(label: string, signal?: AbortSignal): Promise<string>;
  /** The signal is in an options object. */
  load(id: string, o?: Options): Promise<string>;
  fails(how: string): Promise<never>;
}

/** What the client calls: one method more than the server serves (two builds out of step). */
interface Called extends Served {
  missing(): Promise<void>;
}

const SERVED: RpcMethods<Served> = {
  echo: { op: 'load-detail' },
  add: { op: 'load-detail' },
  wait: { op: 'check-account', signal: { at: 1, kind: 'arg' } },
  load: { op: 'load-category', signal: { at: 1, kind: 'options' } },
  fails: { op: 'play' },
};
const CALLED: RpcMethods<Called> = { ...SERVED, missing: { op: 'search' } };

interface Seen {
  readonly method: string;
  readonly args: readonly unknown[];
}

/** Wraps a port to record what crosses it, and to post raw messages through it. */
function spied(port: RpcPort): RpcPort & { readonly sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    postMessage(message) {
      port.postMessage(message);
      sent.push(message);
    },
    addEventListener: (type, listener) => port.addEventListener(type, listener),
    removeEventListener: (type, listener) => port.removeEventListener(type, listener),
  };
}

/** The served implementation, recording what reaches it. `wait` and `load` settle when told. */
function makeImpl() {
  const seen: Seen[] = [];
  const gates = new Map<string, Deferred<string>>();
  const signals = new Map<string, AbortSignal>();
  const gate = (label: string, signal: AbortSignal | undefined): Promise<string> => {
    const d = deferred<string>();
    gates.set(label, d);
    if (signal !== undefined) signals.set(label, signal);
    return d.promise;
  };
  const impl: Served = {
    echo: (value) => {
      seen.push({ method: 'echo', args: [value] });
      return Promise.resolve(value);
    },
    add: (a, b) => Promise.resolve(a + b),
    wait: (label, signal) => {
      seen.push({ method: 'wait', args: [label, signal] });
      return gate(label, signal);
    },
    load: (id, o) => {
      seen.push({ method: 'load', args: [id, o] });
      return gate(id, o?.signal);
    },
    fails: (how) => {
      if (how === 'app-failure') {
        throw fail('CATEGORY_TOO_LARGE', 'load-category', {
          httpStatus: 200,
          approxBytes: 2_000_000,
          details: 'redacted',
        });
      }
      const foreign = new Error(`fetch failed: ${STREAM_URL}`);
      if (how === 'app-error') {
        const error = { ...appError('PROVIDER_DOWN', 'load-categories', { httpStatus: 503 }) };
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- an AppError as plain data, with a stray field
        return Promise.reject({ ...error, url: STREAM_URL });
      }
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a foreign rejection that is not an Error
      if (how === 'string') return Promise.reject(foreign.message);
      return Promise.reject(foreign);
    },
  };
  return { impl, seen, gates, signals };
}

function setup() {
  const { port1, port2 } = createInProcessChannel();
  const clientPort = spied(port1);
  const serverPort = spied(port2);
  const clientLog = recordingLogger();
  const serverLog = recordingLogger();
  const served = makeImpl();
  const server = createRpcServer<Served>(serverPort, SERVED, served.impl, { log: serverLog.log });
  const client = createRpcClient<Called>(clientPort, CALLED, { log: clientLog.log });
  return { ...served, client, server, clientPort, serverPort, clientLog, serverLog };
}

/** The rejection of `promise`, which must be an AppFailure. */
async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(caught).toBeInstanceOf(AppFailure);
  return (caught as AppFailure).error;
}

/**
 * True when `promise` has rejected already: its handler runs before one more microtask does, so
 * before the other end of the in-process channel could have delivered anything.
 */
async function rejectedAlready(promise: Promise<unknown>): Promise<boolean> {
  let rejected = false;
  void promise.catch(() => {
    rejected = true;
  });
  await Promise.resolve();
  return rejected;
}

describe('createRpcClient and createRpcServer: calls', () => {
  it('resolves a call with the value the server returned', async () => {
    const { client } = setup();
    await expect(client.call('add', 2, 3)).resolves.toBe(5);
    await expect(client.call('echo', { a: [1, 'b'], n: null })).resolves.toEqual({
      a: [1, 'b'],
      n: null,
    });
  });

  it('copies data across: the server never holds the caller’s objects', async () => {
    const { client, seen } = setup();
    const sent = { list: [1, 2] };
    const back = await client.call('echo', sent);
    expect(back).toEqual(sent);
    expect(back).not.toBe(sent);
    expect(seen[0]?.args[0]).not.toBe(sent);
  });

  it('carries a Map and a Set, as a now/next answer does', async () => {
    const { client } = setup();
    const map = new Map([['42', [{ title: 'News' }]]]);
    await expect(client.call('echo', map)).resolves.toEqual(map);
    await expect(client.call('echo', new Set(['a']))).resolves.toEqual(new Set(['a']));
  });

  it('answers calls in any order, each by its own id', async () => {
    const { client, gates } = setup();
    const first = client.call('wait', 'first');
    const second = client.call('wait', 'second');
    await flush();
    gates.get('second')?.resolve('two');
    gates.get('first')?.resolve('one');
    await expect(Promise.all([first, second])).resolves.toEqual(['one', 'two']);
  });

  it('starts a port that needs starting (a MessagePort)', () => {
    const { port1, port2 } = createInProcessChannel();
    const start = vi.fn();
    createRpcClient<Called>({ ...port1, start }, CALLED);
    createRpcServer<Served>({ ...port2, start }, SERVED, makeImpl().impl);
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe('AppError serialisation', () => {
  it('keeps an AppFailure’s code, op and known fields', async () => {
    const { client } = setup();
    const error = await failureOf(client.call('fails', 'app-failure'));
    expect(error).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      httpStatus: 200,
      approxBytes: 2_000_000,
      details: 'redacted',
    });
  });

  it('keeps a well-formed AppError and drops its other fields', async () => {
    const { client, serverPort } = setup();
    const error = await failureOf(client.call('fails', 'app-error'));
    const kept = { code: 'PROVIDER_DOWN', op: 'load-categories', httpStatus: 503 };
    expect(error).toEqual(kept);
    // Dropped by the server, before it crossed: the client's own clean-up can't hide a leak.
    expect(serverPort.sent).toEqual([{ rpc: RPC_VERSION, kind: 'error', id: 1, error: kept }]);
    expect(JSON.stringify(serverPort.sent)).not.toContain('provider.example');
  });

  it.each(['error', 'string'])(
    'turns a foreign %s into UNKNOWN with the method’s op, without its message',
    async (how) => {
      const { client, serverPort, clientLog, serverLog } = setup();
      const promise = client.call('fails', how);
      const caught = await promise.catch((reason: unknown) => reason);
      expect(caught).toBeInstanceOf(AppFailure);
      expect((caught as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'play' });
      expect((caught as AppFailure).message).toBe('UNKNOWN during play');
      // The server's answer, as it crossed: `null`, never the message or any other field.
      expect(serverPort.sent).toEqual([{ rpc: RPC_VERSION, kind: 'error', id: 1, error: null }]);
      const crossed = JSON.stringify(serverPort.sent);
      expect(crossed).not.toContain('PASS');
      expect(crossed).not.toContain('provider.example');
      expect(clientLog.lines).toEqual([]);
      expect(serverLog.lines).toEqual([]);
    },
  );

  it('turns a garbled error answer into UNKNOWN with the method’s op', async () => {
    const { port1, port2 } = createInProcessChannel();
    const client = createRpcClient<Called>(port1, CALLED);
    const calls: unknown[] = [];
    port2.addEventListener('message', (event) => calls.push(event.data));
    const promise = client.call('fails', 'x');
    await flush();
    const id = (calls[0] as { id: number }).id;
    port2.postMessage({ rpc: RPC_VERSION, kind: 'error', id, error: { code: 'NOPE', op: 'play' } });
    expect(await failureOf(promise)).toEqual({ code: 'UNKNOWN', op: 'play' });
  });
});

describe('aborts', () => {
  it('rejects at once and sends nothing when the signal is already aborted', async () => {
    const { client, clientPort, seen } = setup();
    const controller = new AbortController();
    controller.abort();
    expect(await failureOf(client.call('wait', 'late', controller.signal))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
    await flush();
    expect(clientPort.sent).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('rejects at once in flight, without waiting for the server, and aborts the handler', async () => {
    const { client, signals, gates, clientLog, serverLog } = setup();
    const controller = new AbortController();
    const promise = client.call('wait', 'slow', controller.signal);
    await flush();
    const serverSignal = signals.get('slow');
    expect(serverSignal?.aborted).toBe(false);
    controller.abort();
    // The handler hasn't settled, and the abort hasn't even reached the server.
    expect(await rejectedAlready(promise)).toBe(true);
    expect(await failureOf(promise)).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    await flush();
    expect(serverSignal?.aborted).toBe(true);
    // The handler's late answer is dropped on both ends, and nothing is logged (03 §3.4.3).
    gates.get('slow')?.resolve('too late');
    await flush();
    expect(clientLog.lines).toEqual([]);
    expect(serverLog.lines).toEqual([]);
  });

  it('sends no answer for an aborted call', async () => {
    const { client, signals, gates, serverPort } = setup();
    const controller = new AbortController();
    const promise = client.call('wait', 'slow', controller.signal);
    await flush();
    controller.abort();
    await promise.catch(() => undefined);
    await flush();
    expect(signals.get('slow')?.aborted).toBe(true);
    gates.get('slow')?.reject(fail('UNKNOWN', 'check-account'));
    await flush();
    expect(serverPort.sent).toEqual([]);
  });

  it('gives the handler its own signal where the caller’s was, the other options kept', async () => {
    const { client, seen, signals } = setup();
    const controller = new AbortController();
    const promise = client.call('load', 'cat-1', { signal: controller.signal, priority: 'user' });
    await flush();
    const received = seen[0]?.args[1] as Options;
    expect(received.priority).toBe('user');
    expect(received.signal).not.toBe(controller.signal);
    controller.abort();
    expect(await failureOf(promise)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    await flush();
    expect(signals.get('cat-1')?.aborted).toBe(true);
  });

  it('gives the handler a signal even when the caller passed none', async () => {
    const { client, seen } = setup();
    void client.call('load', 'cat-2');
    void client.call('wait', 'w');
    await flush();
    expect((seen[0]?.args[1] as Options).signal?.aborted).toBe(false);
    expect((seen[1]?.args[1] as AbortSignal).aborted).toBe(false);
  });

  it('does nothing when the signal aborts after the answer', async () => {
    const { client, gates, clientPort } = setup();
    const controller = new AbortController();
    const promise = client.call('wait', 'quick', controller.signal);
    await flush();
    gates.get('quick')?.resolve('done');
    await expect(promise).resolves.toBe('done');
    controller.abort();
    await flush();
    expect(clientPort.sent).toHaveLength(1);
  });

  it('lets a shared signal abort several calls, each with its own op', async () => {
    const { client } = setup();
    const controller = new AbortController();
    const a = client.call('wait', 'a', controller.signal);
    const b = client.call('load', 'b', { signal: controller.signal });
    controller.abort();
    expect((await failureOf(a)).op).toBe('check-account');
    expect((await failureOf(b)).op).toBe('load-category');
  });
});

describe('events', () => {
  it('delivers a payload to the listeners of its channel only', async () => {
    const { client, server } = setup();
    const onA = vi.fn();
    const onB = vi.fn();
    client.on('a', onA);
    client.on('b', onB);
    server.emit('a', { n: 1 });
    await flush();
    expect(onA).toHaveBeenCalledWith({ n: 1 });
    expect(onB).not.toHaveBeenCalled();
  });

  it('stops delivering after unsubscribe; a listener added twice is called twice', async () => {
    const { client, server } = setup();
    const listener = vi.fn();
    const stop = client.on('a', listener);
    client.on('a', listener);
    server.emit('a', 1);
    await flush();
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    server.emit('a', 2);
    await flush();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('keeps calling the other listeners when one throws', async () => {
    const { client, server } = setup();
    const after = vi.fn();
    client.on('a', () => {
      throw new Error('listener bug');
    });
    client.on('a', after);
    server.emit('a', 1);
    await flush();
    expect(after).toHaveBeenCalledWith(1);
  });

  it('drops, silently, an event whose payload can’t be cloned', async () => {
    const { client, server, serverLog } = setup();
    const listener = vi.fn();
    client.on('a', listener);
    expect(() => server.emit('a', () => undefined)).not.toThrow();
    await flush();
    expect(listener).not.toHaveBeenCalled();
    expect(serverLog.lines).toEqual([]);
  });
});

describe('close', () => {
  it('client: rejects the calls still waiting, aborts them on the server, refuses new ones', async () => {
    const { client, server, signals } = setup();
    const listener = vi.fn();
    client.on('a', listener);
    const waiting = client.call('wait', 'w');
    const loading = client.call('load', 'l');
    await flush();
    client.close();
    client.close();
    expect(await failureOf(waiting)).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    expect(await failureOf(loading)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    await flush();
    expect(signals.get('w')?.aborted).toBe(true);
    expect(signals.get('l')?.aborted).toBe(true);
    expect(await failureOf(client.call('add', 1, 2))).toEqual({
      code: 'UNKNOWN',
      op: 'load-detail',
    });
    server.emit('a', 1);
    await flush();
    expect(listener).not.toHaveBeenCalled();
  });

  it('server: aborts the calls still running, answers them, and serves no new one', async () => {
    const { client, server, signals, gates, seen, serverPort } = setup();
    const listener = vi.fn();
    client.on('a', listener);
    const waiting = client.call('wait', 'w');
    await flush();
    server.close();
    server.close();
    expect(signals.get('w')?.aborted).toBe(true);
    // The client isn't left waiting: it rejects with the method's op.
    expect(await failureOf(waiting)).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    // The handler's late answer is dropped, and so is an event emitted after the close.
    gates.get('w')?.resolve('too late');
    server.emit('a', 1);
    void client.call('echo', 1).catch(() => undefined);
    await flush();
    expect(listener).not.toHaveBeenCalled();
    expect(seen.map((s) => s.method)).toEqual(['wait']);
    expect(serverPort.sent).toEqual([{ rpc: RPC_VERSION, kind: 'error', id: 1, error: null }]);
    client.close();
  });
});

describe('unknown methods and malformed messages', () => {
  it('rejects a method the server doesn’t serve with UNKNOWN and the method’s op', async () => {
    const { client, serverLog } = setup();
    expect(await failureOf(client.call('missing'))).toEqual({ code: 'UNKNOWN', op: 'search' });
    expect(serverLog.lines).toEqual([
      {
        level: 'warn',
        message: 'rpc: unknown method or malformed call',
        fields: { method: 'missing' },
      },
    ]);
  });

  function rawServer() {
    const { port1, port2 } = createInProcessChannel();
    const serverLog = recordingLogger();
    createRpcServer<Served>(port2, SERVED, makeImpl().impl, { log: serverLog.log });
    const answers: unknown[] = [];
    port1.addEventListener('message', (event: RpcMessageEvent) => answers.push(event.data));
    return { port: port1, answers, serverLog };
  }

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'never treats %s, inherited by every object, as a method',
    async (method) => {
      const { port, answers } = rawServer();
      port.postMessage({ rpc: RPC_VERSION, kind: 'call', id: 7, method, args: [] });
      await flush();
      expect(answers).toEqual([{ rpc: RPC_VERSION, kind: 'error', id: 7, error: null }]);
    },
  );

  it.each([
    ['arguments that are not a list', { method: 'echo', args: 'x' }, 'echo'],
    ['a method that is not a string', { method: 42, args: [] }, 'number'],
  ])('answers a call with %s by an error', async (_name, fields, named) => {
    const { port, answers, serverLog } = rawServer();
    port.postMessage({ rpc: RPC_VERSION, kind: 'call', id: 9, ...fields });
    await flush();
    expect(answers).toEqual([{ rpc: RPC_VERSION, kind: 'error', id: 9, error: null }]);
    expect(serverLog.lines[0]?.fields).toEqual({ method: named });
  });

  it.each([
    [{ kind: 'call', id: '9', method: 'echo', args: [] }, 'call'],
    [{ kind: 'call', id: 0, method: 'echo', args: [] }, 'call'],
    [{ kind: 'abort', id: 1.5 }, 'abort'],
    [{ kind: 'result', id: 1, value: 1 }, 'result'],
    [{ kind: 7 }, 'number'],
    [{}, 'undefined'],
  ])('server: drops %j with a warning that names only its kind', async (fields, kind) => {
    const { port, answers, serverLog } = rawServer();
    port.postMessage({ rpc: RPC_VERSION, ...fields });
    await flush();
    expect(answers).toEqual([]);
    expect(serverLog.lines).toEqual([
      { level: 'warn', message: 'rpc: malformed message', fields: { kind } },
    ]);
  });

  it.each([
    [{ rpc: RPC_VERSION, kind: 'result', id: -1, value: 1 }, 'result'],
    [{ rpc: RPC_VERSION, kind: 'event', channel: 3, payload: 1 }, 'event'],
    [{ rpc: RPC_VERSION, kind: 'call', id: 1, method: 'echo', args: [] }, 'call'],
  ])('client: drops %j with a warning that names only its kind', async (message, kind) => {
    const { port1, port2 } = createInProcessChannel();
    const { log, lines } = recordingLogger();
    createRpcClient<Called>(port1, CALLED, { log });
    port2.postMessage(message);
    await flush();
    expect(lines).toEqual([{ level: 'warn', message: 'rpc: malformed message', fields: { kind } }]);
  });

  it('ignores, without a word, foreign messages and answers to calls it no longer waits for', async () => {
    const { port1, port2 } = createInProcessChannel();
    const clientLog = recordingLogger();
    const serverLog = recordingLogger();
    createRpcClient<Called>(port1, CALLED, { log: clientLog.log });
    createRpcServer<Served>(port2, SERVED, makeImpl().impl, { log: serverLog.log });
    for (const message of ['hello', null, 3, { type: 'other' }, { rpc: 2, kind: 'call', id: 1 }]) {
      port1.postMessage(message);
      port2.postMessage(message);
    }
    port2.postMessage({ rpc: RPC_VERSION, kind: 'result', id: 999, value: 1 });
    port1.postMessage({ rpc: RPC_VERSION, kind: 'abort', id: 999 });
    await flush();
    expect(clientLog.lines).toEqual([]);
    expect(serverLog.lines).toEqual([]);
  });
});

describe('values that can’t cross', () => {
  it('rejects a call whose arguments can’t be cloned, naming only the method', async () => {
    const { client, clientLog } = setup();
    const error = await failureOf(client.call('echo', () => STREAM_URL));
    expect(error).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
    expect(clientLog.lines).toEqual([
      { level: 'warn', message: 'rpc: call not sent', fields: { method: 'echo' } },
    ]);
  });

  it('answers UNKNOWN when the result can’t be cloned', async () => {
    const { port1, port2 } = createInProcessChannel();
    createRpcServer<Served>(port2, SERVED, {
      ...makeImpl().impl,
      echo: () => Promise.resolve(new AbortController().signal),
    });
    const client = createRpcClient<Called>(port1, CALLED);
    expect(await failureOf(client.call('echo', 1))).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
  });

  it('never logs an argument, a result or an error message', async () => {
    const { client, clientLog, serverLog } = setup();
    await client.call('echo', STREAM_URL);
    await client.call('fails', 'error').catch(() => undefined);
    await client.call('missing').catch(() => undefined);
    await client.call('echo', [() => STREAM_URL]).catch(() => undefined);
    const logged = JSON.stringify([clientLog.lines, serverLog.lines]);
    expect(logged).not.toContain('PASS');
    expect(logged).not.toContain('provider.example');
  });
});
