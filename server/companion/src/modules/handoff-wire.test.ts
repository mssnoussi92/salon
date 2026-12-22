// The handoff's bytes on the companion's side (CORE-01c; ADR-0012 §3): what it takes from a phone,
// what it hands to a TV, and how it refuses version 1, as text. The texts were recorded from the
// code of #46 and #49; packages/core/src/app/handoff/wire.test.ts holds the same two on the
// device's side. A change here is a new version of the envelope. Placeholders only (rule 2).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TAILNET_CLIENT, ask, testApp, type TestApp } from '../test-support.ts';

const SESSIONS = '/api/v1/handoff/sessions';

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

let test: TestApp;
beforeEach(async () => {
  test = await testApp();
});
afterEach(() => test.app.close());

const open = async () =>
  (
    await ask(test.app, {
      method: 'POST',
      url: SESSIONS,
      payload: '{}',
      headers: { 'content-type': 'application/json' },
    })
  ).json<{ code: string; pollToken: string }>();
const put = (code: string, payload: string) =>
  ask(test.app, {
    method: 'PUT',
    url: `${SESSIONS}/${code}`,
    from: TAILNET_CLIENT,
    headers: { 'content-type': 'application/json' },
    payload,
  });
const poll = ({ code, pollToken }: { readonly code: string; readonly pollToken: string }) =>
  ask(test.app, { url: `${SESSIONS}/${code}`, headers: { 'x-poll-token': pollToken } });

describe('the companion', () => {
  it('takes a phone’s bytes and hands these to the TV', async () => {
    const session = await open();
    const sent = await put(session.code, SENT);
    expect([sent.statusCode, sent.body]).toEqual([204, '']);
    const received = await poll(session);
    expect(received.statusCode).toBe(200);
    expect(received.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(received.body).toBe(ANSWERED);
  });

  it('refuses version 1 in these bytes, and keeps nothing of it', async () => {
    const session = await open();
    const refused = await put(session.code, VERSION_1);
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toBe('{"error":"invalid-body","fields":["v","accounts"]}');
    expect((await poll(session)).statusCode).toBe(204);
  });
});
