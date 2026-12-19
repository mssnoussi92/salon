// A raw Chrome DevTools Protocol client over Node's built-in WebSocket (docs/04 §6.6).
// No Playwright or Puppeteer here: their protocol versions don't promise to support a 2019
// browser. Flat sessions (`Target.attachToTarget` with `flatten: true`) carry page commands.

/** Where the client's messages go. `connectCdp` wires a WebSocket; tests use a fake. */
export interface CdpTransport {
  send(message: string): void;
  close(): void;
}

/** A protocol event, such as `Runtime.consoleAPICalled`. */
export interface CdpEvent {
  readonly method: string;
  readonly params: Record<string, unknown>;
  readonly sessionId?: string;
}

interface Pending {
  readonly method: string;
  readonly resolve: (result: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

type Message = {
  id?: unknown;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: { message?: unknown };
  sessionId?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class CdpClient {
  private readonly transport: CdpTransport;
  private readonly timeoutMs: number;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private nextId = 1;
  private closedReason: string | undefined;

  constructor(transport: CdpTransport, timeoutMs = 10_000) {
    this.transport = transport;
    this.timeoutMs = timeoutMs;
  }

  /** Sends one command; resolves with its result, rejects with the protocol's error message. */
  send(method: string, params: object = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.closedReason !== undefined) {
      return Promise.reject(new Error(`CDP ${method}: ${this.closedReason}`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method}: no answer within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.pending.set(id, { method, resolve, reject, timer });
      const message =
        sessionId === undefined ? { id, method, params } : { id, method, params, sessionId };
      this.transport.send(JSON.stringify(message));
    });
  }

  /** Calls `listener` for every event; returns the function that stops it. */
  on(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Feeds one message from the transport. Anything that isn't protocol JSON is ignored. */
  receive(raw: string): void {
    let message: Message;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return;
      message = parsed;
    } catch {
      return;
    }
    if (typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (pending === undefined) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error !== undefined) {
        const text = typeof message.error.message === 'string' ? message.error.message : 'error';
        pending.reject(new Error(`CDP ${pending.method}: ${text}`));
      } else {
        pending.resolve(isRecord(message.result) ? message.result : {});
      }
      return;
    }
    if (typeof message.method === 'string') {
      const event: CdpEvent = {
        method: message.method,
        params: isRecord(message.params) ? message.params : {},
        ...(typeof message.sessionId === 'string' ? { sessionId: message.sessionId } : {}),
      };
      for (const listener of this.listeners) listener(event);
    }
  }

  /** The transport is gone: every pending and later command fails with `reason`. */
  disconnected(reason: string): void {
    this.closedReason ??= reason;
    for (const [id, pending] of this.pending) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(new Error(`CDP ${pending.method}: ${reason}`));
    }
  }

  close(): void {
    this.disconnected('client closed');
    this.transport.close();
  }
}

/** Evaluates `expression` in a page session and returns its value (`returnByValue`). */
export async function evaluate(
  client: CdpClient,
  sessionId: string,
  expression: string,
): Promise<unknown> {
  const answer = await client.send(
    'Runtime.evaluate',
    { expression, returnByValue: true },
    sessionId,
  );
  if (isRecord(answer.exceptionDetails)) {
    const text = answer.exceptionDetails.text;
    throw new Error(`page threw while evaluating ${expression}: ${String(text)}`);
  }
  return isRecord(answer.result) ? answer.result.value : undefined;
}

/** Opens a WebSocket to a DevTools endpoint (`ws://127.0.0.1:<port>/devtools/…`). */
export function connectCdp(url: string, timeoutMs = 10_000): Promise<CdpClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`CDP: no connection to ${url} within ${timeoutMs} ms`));
    }, timeoutMs);
    const client = new CdpClient(
      { send: (message) => socket.send(message), close: () => socket.close() },
      timeoutMs,
    );
    socket.addEventListener('message', (event) => client.receive(String(event.data)));
    socket.addEventListener('close', () => client.disconnected('connection closed'));
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`CDP: cannot connect to ${url}`));
    });
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(client);
    });
  });
}
