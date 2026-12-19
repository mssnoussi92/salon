import { afterEach, describe, expect, it, vi } from 'vitest';
import { CdpClient, connectCdp, evaluate, type CdpEvent } from './cdp.ts';

/** A transport that records what the client sends. */
function fakeTransport() {
  const sent: Record<string, unknown>[] = [];
  let closed = false;
  return {
    sent,
    isClosed: () => closed,
    transport: {
      send: (message: string) => {
        sent.push(JSON.parse(message) as Record<string, unknown>);
      },
      close: () => {
        closed = true;
      },
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('CdpClient', () => {
  it('numbers commands and resolves each with its own result', async () => {
    const { sent, transport } = fakeTransport();
    const client = new CdpClient(transport);
    const first = client.send('Browser.getVersion');
    const second = client.send('Runtime.evaluate', { expression: '1' }, 'S1');
    expect(sent).toEqual([
      { id: 1, method: 'Browser.getVersion', params: {} },
      { id: 2, method: 'Runtime.evaluate', params: { expression: '1' }, sessionId: 'S1' },
    ]);
    client.receive(JSON.stringify({ id: 2, result: { result: { value: 1 } } }));
    client.receive(JSON.stringify({ id: 1, result: { product: 'HeadlessChrome/79.0.3945.0' } }));
    await expect(first).resolves.toEqual({ product: 'HeadlessChrome/79.0.3945.0' });
    await expect(second).resolves.toEqual({ result: { value: 1 } });
  });

  it('resolves a result-less answer with an empty object', async () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const pending = client.send('Input.dispatchKeyEvent', { type: 'keyUp' });
    client.receive(JSON.stringify({ id: 1 }));
    await expect(pending).resolves.toEqual({});
  });

  it('rejects with the protocol error message', async () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const pending = client.send('Target.attachToTarget');
    const other = client.send('Nope.nope');
    client.receive(JSON.stringify({ id: 1, error: { code: -32602, message: 'Invalid params' } }));
    client.receive(JSON.stringify({ id: 2, error: {} }));
    await expect(pending).rejects.toThrow('CDP Target.attachToTarget: Invalid params');
    await expect(other).rejects.toThrow('CDP Nope.nope: error');
  });

  it('passes events to listeners until they unsubscribe', () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const events: CdpEvent[] = [];
    const stop = client.on((event) => events.push(event));
    client.receive(JSON.stringify({ method: 'Page.loadEventFired', params: { timestamp: 1 } }));
    client.receive(JSON.stringify({ method: 'Runtime.consoleAPICalled', sessionId: 'S1' }));
    stop();
    client.receive(JSON.stringify({ method: 'Page.frameNavigated', params: {} }));
    expect(events).toEqual([
      { method: 'Page.loadEventFired', params: { timestamp: 1 } },
      { method: 'Runtime.consoleAPICalled', params: {}, sessionId: 'S1' },
    ]);
  });

  it('ignores what is not protocol JSON, and answers to unknown ids', () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const events: CdpEvent[] = [];
    client.on((event) => events.push(event));
    for (const raw of ['not json', '[]', 'null', '{"id":99,"result":{}}', '{"params":{}}']) {
      expect(() => client.receive(raw)).not.toThrow();
    }
    expect(events).toEqual([]);
  });

  it('times out a command that gets no answer', async () => {
    vi.useFakeTimers();
    const { transport } = fakeTransport();
    const client = new CdpClient(transport, 500);
    const pending = client.send('Browser.getVersion');
    vi.advanceTimersByTime(500);
    await expect(pending).rejects.toThrow('CDP Browser.getVersion: no answer within 500 ms');
    client.receive(JSON.stringify({ id: 1, result: {} }));
  });

  it('fails pending and later commands once the transport is gone', async () => {
    const { transport, isClosed } = fakeTransport();
    const client = new CdpClient(transport);
    const pending = client.send('Browser.getVersion');
    client.close();
    await expect(pending).rejects.toThrow('CDP Browser.getVersion: client closed');
    await expect(client.send('Browser.close')).rejects.toThrow('CDP Browser.close: client closed');
    expect(isClosed()).toBe(true);
    client.disconnected('connection closed');
    await expect(client.send('Browser.close')).rejects.toThrow('client closed');
  });
});

describe('evaluate', () => {
  it('returns the value of the expression', async () => {
    const { sent, transport } = fakeTransport();
    const client = new CdpClient(transport);
    const value = evaluate(client, 'S1', 'navigator.userAgent');
    client.receive(JSON.stringify({ id: 1, result: { result: { type: 'string', value: 'UA' } } }));
    await expect(value).resolves.toBe('UA');
    expect(sent[0]).toEqual({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression: 'navigator.userAgent', returnByValue: true },
      sessionId: 'S1',
    });
  });

  it('returns undefined when there is no result object', async () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const value = evaluate(client, 'S1', 'void 0');
    client.receive(JSON.stringify({ id: 1, result: {} }));
    await expect(value).resolves.toBeUndefined();
  });

  it('throws when the page threw', async () => {
    const { transport } = fakeTransport();
    const client = new CdpClient(transport);
    const value = evaluate(client, 'S1', 'nope()');
    client.receive(
      JSON.stringify({ id: 1, result: { result: {}, exceptionDetails: { text: 'Uncaught' } } }),
    );
    await expect(value).rejects.toThrow('page threw while evaluating nope(): Uncaught');
  });
});

describe('connectCdp', () => {
  it('rejects when nothing listens at the endpoint', async () => {
    await expect(connectCdp('ws://127.0.0.1:9/devtools/browser/x', 5_000)).rejects.toThrow(
      /CDP: (cannot connect to|no connection to) ws:\/\/127\.0\.0\.1:9\//,
    );
  });
});
