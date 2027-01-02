// What the guard's tests connect to (CMP-03a): loopback servers that count their connections, names
// that answer as the test says, and a certificate made on the spot (no key is committed).
import { generateKeyPairSync, sign } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { isIPv6, type AddressInfo, type Socket } from 'node:net';
import type { AddressesOf } from './outbound.ts';

export interface Panel {
  readonly port: number;
  /** `METHOD path?query` of each request. */
  readonly asked: readonly string[];
  readonly connections: () => { readonly open: number; readonly all: number };
  readonly close: () => Promise<void>;
}

export interface PanelOptions {
  readonly host?: string;
  readonly port?: number;
  readonly tls?: { readonly key: string; readonly cert: string };
}

/** A server that would keep every connection open for a minute if it were left to it. */
export async function startPanel(
  answer: RequestListener,
  { host = '127.0.0.1', port = 0, tls }: PanelOptions = {},
): Promise<Panel> {
  const asked: string[] = [];
  const open = new Set<Socket>();
  let all = 0;
  const server = tls === undefined ? createServer() : createTlsServer(tls);
  server.keepAliveTimeout = 60_000;
  server.on('connection', (socket: Socket) => {
    all += 1;
    open.add(socket);
    socket.once('close', () => open.delete(socket)).on('error', () => undefined);
  });
  server.on('request', (req, res) => {
    asked.push(`${req.method ?? ''} ${req.url ?? ''}`);
    answer(req, res);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(port, host, resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    asked,
    connections: () => ({ open: open.size, all }),
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        for (const socket of open) socket.destroy();
      }),
  };
}

export interface Names {
  readonly addressesOf: AddressesOf;
  /** Each name asked for, in order. */
  readonly asked: readonly string[];
}

/**
 * A resolver that knows these names. It answers as `dns.lookup` does: the first address unless it is
 * asked for `all`, both families unless it is asked for one. A list of lists is one answer after
 * another; the last one stays.
 */
export function namesOf(
  records: Readonly<Record<string, readonly string[] | readonly (readonly string[])[]>>,
): Names {
  const asked: string[] = [];
  const resolve = (name: string, options: { family?: number; all?: boolean }): LookupAddress[] => {
    const before = asked.filter((one) => one === name).length;
    asked.push(name);
    const record = records[name] ?? [];
    const answers = record.every((one) => typeof one === 'string') ? [record] : record;
    const found = (answers[Math.min(before, answers.length - 1)] ?? [])
      .map((address) => ({ address, family: isIPv6(address) ? 6 : 4 }))
      .filter(({ family }) => (options.family ?? 0) === 0 || family === options.family);
    // Node's own words, with the name in them.
    if (found.length === 0) throw new Error(`getaddrinfo ENOTFOUND ${name}`);
    return options.all === true ? found : found.slice(0, 1);
  };
  return {
    asked,
    addressesOf: (name, options) =>
      new Promise((done) => {
        done(resolve(name, options));
      }),
  };
}

/** One DER value (X.690): its tag, its length, its content. */
function der(tag: number, ...parts: readonly Buffer[]): Buffer {
  const content = Buffer.concat(parts);
  const size = content.length;
  const length = size < 0x80 ? [size] : size < 0x100 ? [0x81, size] : [0x82, size >> 8, size % 256];
  return Buffer.concat([Buffer.from([tag, ...length]), content]);
}

const SEQUENCE = 0x30;
const oid = (hex: string): Buffer => der(0x06, Buffer.from(hex, 'hex'));
const time = (at: number): Buffer =>
  der(0x18, Buffer.from(`${new Date(at).toISOString().replace(/[-:T]|\.\d+Z/g, '')}Z`));
const pem = (label: string, content: Buffer): string =>
  `-----BEGIN ${label}-----\n${content.toString('base64')}\n-----END ${label}-----\n`;

/** A key and a certificate that signs itself, for these names, good for an hour (RFC 5280 §4.1). */
export function certificateFor(...names: readonly [string, ...string[]]): {
  readonly key: string;
  readonly cert: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = der(SEQUENCE, oid('2a8648ce3d040302'));
  const commonName = der(SEQUENCE, oid('550403'), der(0x0c, Buffer.from(names[0])));
  const subject = der(SEQUENCE, der(0x31, commonName));
  const alternativeName = der(
    SEQUENCE,
    oid('551d11'),
    der(0x04, der(SEQUENCE, ...names.map((name) => der(0x82, Buffer.from(name))))),
  );
  const content = der(
    SEQUENCE,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1])),
    ecdsaWithSha256,
    subject,
    der(SEQUENCE, time(Date.now() - 1_800_000), time(Date.now() + 1_800_000)),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, der(SEQUENCE, alternativeName)),
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', content, privateKey));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: pem('CERTIFICATE', der(SEQUENCE, content, ecdsaWithSha256, signature)),
  };
}
