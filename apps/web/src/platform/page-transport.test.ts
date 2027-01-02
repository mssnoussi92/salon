// The page's own transport, whose code loads with the first request (CHORE-BUDGET-3). What it does with
// a request is platform-web's http/fetch-transport.test.ts. Placeholders only (rule 2).
import type { HttpRequest, HttpResponse } from '@salon/core/ports';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetchTransport } from './page-transport.ts';

const part = vi.hoisted(() => ({ gone: false, made: 0, sent: [] as unknown[] }));
const ANSWER: HttpResponse = { status: 404, finalUrl: '', text: () => Promise.resolve('') };
vi.mock('@salon/platform-web/fetch-transport', () => ({
  createFetchTransport: () => {
    part.made += 1;
    if (part.gone) throw new TypeError('Failed to fetch dynamically imported module');
    return {
      send: (request: unknown) => {
        part.sent.push(request);
        return Promise.resolve(ANSWER);
      },
    };
  },
}));

const REQUEST: HttpRequest = {
  url: '/api/v1/capabilities',
  timeoutMs: 2_000,
  endpoint: 'capabilities',
  op: 'probe-companion',
};
const clock = { now: () => 0, after: () => () => undefined };

beforeEach(() => {
  Object.assign(part, { gone: false, made: 0, sent: [] });
});

describe('the page’s own transport', () => {
  it('loads with the first request, once, and passes each on as it is', async () => {
    const transport = createFetchTransport({ clock });
    expect(transport).toMatchObject({ kind: 'fetch', canSetRestrictedHeaders: false });
    expect(part.made).toBe(0);
    await expect(Promise.all([transport.send(REQUEST), transport.send(REQUEST)])).resolves.toEqual([
      ANSWER,
      ANSWER,
    ]);
    expect(part.made).toBe(1);
    expect(part.sent[0]).toBe(REQUEST);
  });

  it('a code that doesn’t load is a server that doesn’t answer, and the next request asks again', async () => {
    const transport = createFetchTransport({ clock });
    part.gone = true;
    await expect(transport.send(REQUEST)).rejects.toMatchObject({
      error: { code: 'PROVIDER_UNREACHABLE', op: 'probe-companion' },
    });
    expect(part.sent).toEqual([]);
    part.gone = false;
    await expect(transport.send(REQUEST)).resolves.toBe(ANSWER);
  });
});
