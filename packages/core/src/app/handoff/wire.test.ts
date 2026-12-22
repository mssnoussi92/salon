// The handoff's bytes on the device's side (CORE-01c; ADR-0012 §3): what a phone puts on the wire
// and what a TV reads from it, as text. The texts were recorded from the code of #46 and #49, so a
// phone, a TV and a companion of different builds understand each other for as long as this file
// passes unchanged. server/companion/src/modules/handoff-wire.test.ts holds the same two texts on
// the companion's side. A change here is a new version of the envelope. Placeholders only (rule 2).
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import type { HttpRequest, HttpResponse } from '../../ports/index.ts';
import { ACTIVE, OTHER_SERVER, form } from '../accounts/accounts.test-support.ts';
import { createHandoffCalls } from './calls.ts';
import { TOKEN, rowOf, setupHandoff, type TestHandoff } from './handoff.test-support.ts';
import { createHandoffService } from './index.ts';

const CODE = '482913';
const NICKNAME = 'Séjour "été" 1';

/** The phone's `PUT`: two saved accounts. */
const SENT =
  '{"v":2,"enc":"none","accounts":[' +
  '{"sourceType":"xtream","config":{"baseUrl":"http://provider.example:8080"},"secrets":{"username":"USER1","password":"PASS-USER1"},"nickname":"Séjour \\"été\\" 1"},' +
  '{"sourceType":"xtream","config":{"baseUrl":"http://other.provider.example:8080"},"secrets":{"username":"USER2","password":"PASS-USER2"},"nickname":"Backup"}]}';

/** The companion's answer to the TV once it has them. */
const ANSWERED =
  '{"v":2,"enc":"none","accounts":[' +
  '{"sourceType":"xtream","nickname":"Séjour \\"été\\" 1","config":{"baseUrl":"http://provider.example:8080"},"secrets":{"username":"USER1","password":"PASS-USER1"}},' +
  '{"sourceType":"xtream","nickname":"Backup","config":{"baseUrl":"http://other.provider.example:8080"},"secrets":{"username":"USER2","password":"PASS-USER2"}}]}';

/** Version 1, with its one `account`: designed, and never sent by anything (ADR-0012 §3). */
const VERSION_1 =
  '{"v":1,"enc":"none","account":{"sourceType":"xtream","config":{"baseUrl":"http://provider.example:8080"},"secrets":{"username":"USER1","password":"PASS-USER1"}}}';

/** The device's HandoffService through its real calls; `answers` are the companion's, in turn. */
function deviceOf(h: TestHandoff, ...answers: readonly (readonly [number, string])[]) {
  const requests: Pick<HttpRequest, 'url' | 'headers' | 'body'>[] = [];
  const left = [...answers];
  const http = {
    send({ method, url, headers, body }: HttpRequest): Promise<HttpResponse> {
      requests.push({ method, url, headers, body } as HttpRequest);
      const [status, text] = left.shift() ?? [204, ''];
      return Promise.resolve({ status, finalUrl: url, text: () => Promise.resolve(text) });
    },
  };
  const { t } = h;
  const service = createHandoffService({
    calls: createHandoffCalls({ http, baseUrl: '/api/v1' }),
    accounts: t.accounts,
    session: t.session,
    account: t.account,
    secrets: t.secretStore,
    clock: t.clock,
    log: t.log,
  });
  return { service, requests };
}

const putOf = (body: string) => ({
  method: 'PUT',
  url: `/api/v1/handoff/sessions/${CODE}`,
  headers: { 'Content-Type': 'application/json' },
  body,
});

/** A TV that has shown its code; its next poll is answered with `text`. */
async function tvReading(text: string) {
  const h = await setupHandoff();
  const session = `{"code":"${CODE}","pollToken":"${TOKEN}","expiresAt":1797000600000}`;
  const tv = deviceOf(h, [200, session], [200, text]);
  const receiver = tv.service.receive();
  await flush();
  await h.pass(2_000);
  return { ...tv, h, receiver };
}

describe('the phone', () => {
  it('sends its saved accounts in these bytes', async () => {
    const h = await setupHandoff();
    const ids = [await h.save(NICKNAME, 'USER1'), await h.save('Backup', 'USER2', OTHER_SERVER)];
    const phone = deviceOf(h);
    await expect(phone.service.send(CODE, ids)).resolves.toEqual({ kind: 'sent', count: 2 });
    expect(phone.requests).toEqual([putOf(SENT)]);
  });

  it('sends a new account the same way, one or several being a list', async () => {
    const h = await setupHandoff();
    h.answers = { USER: ACTIVE };
    const phone = deviceOf(h);
    const made = h.t.accounts.draft('xtream', form());
    if (!made.ok) throw new Error('bad placeholder form');
    const account = { draft: made.value, nickname: ' ', save: false };
    await expect(phone.service.sendNew(CODE, account)).resolves.toMatchObject({
      send: { kind: 'sent', count: 1 },
    });
    expect(phone.requests).toEqual([
      putOf(
        '{"v":2,"enc":"none","accounts":[{"sourceType":"xtream","config":{"baseUrl":"http://provider.example:8080"},"secrets":{"username":"USER","password":"PASS"}}]}',
      ),
    ]);
  });
});

describe('the TV', () => {
  it('asks for a code, then for what came, in these bytes', async () => {
    const { requests, receiver } = await tvReading(ANSWERED);
    receiver.dispose();
    expect(requests).toEqual([
      {
        method: 'POST',
        url: '/api/v1/handoff/sessions',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
      {
        method: 'GET',
        url: `/api/v1/handoff/sessions/${CODE}`,
        headers: { 'X-Poll-Token': TOKEN },
        body: undefined,
      },
    ]);
  });

  it('reads the accounts, whole: each one is checked and kept with what was sent', async () => {
    const { h, receiver } = await tvReading(ANSWERED);
    expect([rowOf(receiver, 0).nickname, rowOf(receiver, 1).nickname]).toEqual([
      NICKNAME,
      'Backup',
    ]);
    await expect(receiver.keep()).resolves.toMatchObject({ saved: 2, failed: 0 });
    const saved = h.t.session.accounts.get().map(({ id }) => id);
    expect(saved.map((id) => h.t.account(id)?.config)).toEqual([
      { baseUrl: 'http://provider.example:8080' },
      { baseUrl: 'http://other.provider.example:8080' },
    ]);
    expect(await Promise.all(saved.map((id) => h.t.secretStore.get(id)))).toEqual([
      { username: 'USER1', password: 'PASS-USER1' },
      { username: 'USER2', password: 'PASS-USER2' },
    ]);
    receiver.dispose();
  });

  it('refuses a version 1 envelope: “unreadable”, and nothing is kept', async () => {
    const { h, receiver } = await tvReading(VERSION_1);
    expect(receiver.state.get()).toEqual({ phase: 'unreadable' });
    expect(h.t.session.accounts.get()).toEqual([]);
    receiver.dispose();
  });

  it('names the version 1 fields it can’t read', async () => {
    const http = {
      send: ({ url }: HttpRequest): Promise<HttpResponse> =>
        Promise.resolve({ status: 200, finalUrl: url, text: () => Promise.resolve(VERSION_1) }),
    };
    const calls = createHandoffCalls({ http, baseUrl: '/api/v1' });
    await expect(calls.poll(CODE, TOKEN, new AbortController().signal)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'receive-handoff', details: 'v accounts' },
    });
  });
});
