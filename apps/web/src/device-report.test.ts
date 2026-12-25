// What Diagnostics asks the home server (CMP-06), through the app's own transport. The formats' half of
// the chunk is tested where they are asked (platform-web) and drawn (packages/ui).
import type {
  HttpRequest,
  HttpResponse,
  HttpTransport,
  ServerCapabilities,
} from '@salon/core/ports';
import { expect, it, vi } from 'vitest';
import { readHealth } from './device-report.ts';

function home(answer: Partial<HttpResponse> | Error) {
  const requests: HttpRequest[] = [];
  const http: HttpTransport = {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    send(request) {
      requests.push(request);
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve({
            finalUrl: request.url,
            status: 200,
            text: () => Promise.resolve(''),
            ...answer,
          });
    },
  };
  return { http, requests };
}

/** A companion whose capabilities are known once it was asked. */
function companionThatIs(there: boolean) {
  let known: ServerCapabilities | null = null;
  return {
    start: vi.fn(() => {
      if (there) known = { apiVersion: 1 } as ServerCapabilities;
      return Promise.resolve();
    }),
    capabilities: { get: () => known, subscribe: () => () => undefined },
  };
}

it('asks health once the companion is known, with nothing of an account', async () => {
  const body = '{"status":"ok","tmdbKey":"missing"}';
  const { http, requests } = home({ text: () => Promise.resolve(body) });
  expect(await readHealth(companionThatIs(true), http, '/api/v1')).toEqual(JSON.parse(body));
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ url: '/api/v1/health', timeoutMs: 2_000, retry: 'never' });
  expect(requests[0]).not.toHaveProperty('headers');
});

it('asks nothing without a companion', async () => {
  const { http, requests } = home({});
  expect(await readHealth(companionThatIs(false), http, '/api/v1')).toBeNull();
  expect(requests).toEqual([]);
});

it('null for a refusal; no answer and an unreadable one are the page\u2019s to pass over', async () => {
  const ask = (answer: Partial<HttpResponse> | Error) =>
    readHealth(companionThatIs(true), home(answer).http, '/api/v1');
  expect(await ask({ status: 502 })).toBeNull();
  await expect(ask(new Error('timeout'))).rejects.toThrow('timeout');
  await expect(ask({ text: () => Promise.resolve('<html>') })).rejects.toThrow();
});
