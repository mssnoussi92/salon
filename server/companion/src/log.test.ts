// What reaches the journal (US-05 AC6, 03 §6.7): one line per request with the route's template,
// and nothing the household sent, even when a module slips.
import { describe, expect, it } from 'vitest';
import { describeError } from './log.ts';
import type { CompanionModule } from './modules/module.ts';
import { LAN_CLIENT, OUTSIDER, ask, testApp } from './test-support.ts';

/** Invented values: every one must stay out of the log. */
const SECRETS = ['blue-heron-user', 'quiet-otter-pass', '735194', 'c0ffee-poll-token'];
const [USER = '', PASS = '', CODE = '', POLL_TOKEN = ''] = SECRETS;

const slips: CompanionModule = {
  name: 'handoff',
  routes(app) {
    app.put('/sessions/:code', (request) => {
      const { body } = request;
      // Everything a careless line could hold.
      request.log.info({ body }, 'layer 2: the name');
      request.log.info({ got: { body, pollToken: POLL_TOKEN } }, 'layer 2: one level down');
      request.log.info({ req: request }, 'layer 1: the request');
      request.log.info(`layer 3: http://provider.example/live/${USER}/${PASS}/1.ts`);
      request.log.info({ note: `{"username":"${USER}","password":"${PASS}"}` }, 'layer 3: JSON');
      request.log.error(new Error(`could not send ${PASS}`));
      request.log.error({ err: new Error(`could not send ${PASS}`) });
      throw new Error(`could not send ${PASS}`);
    });
  },
};

describe('the request line', () => {
  it('holds the closed fields of 03 §6.7', async () => {
    const { app, requests } = await testApp();
    await ask(app, { url: '/api/v1/health?username=USER' });
    await ask(app, { url: `/api/v1/health/${CODE}` });
    await ask(app, { url: '/api/v1/health', from: OUTSIDER });
    await ask(app, { url: '/api/v1/%E0%A4%A' });
    const common = { level: 'info', instance: 'staging', method: 'GET', msg: 'request' };
    const numbers = { time: expect.any(Number) as number, ms: expect.any(Number) as number };
    const health = { module: 'health', route: '/api/v1/health' };
    const none = { module: null, route: null };
    expect(requests().map((line) => ({ ...line, reqId: undefined }))).toEqual([
      { ...common, ...numbers, ...health, status: 200 },
      { ...common, ...numbers, ...none, status: 404, error: 'not-found' },
      { ...common, ...numbers, ...health, status: 403, error: 'address-not-allowed' },
      { ...common, ...numbers, ...none, status: 400, error: 'bad-request' },
    ]);
  });

  it('never holds what the household sent, whatever a module logs', async () => {
    const { app, lines, requests } = await testApp({ modules: [slips] });
    const answer = await ask(app, {
      method: 'PUT',
      url: `/api/v1/handoff/sessions/${CODE}?password=${PASS}`,
      headers: { 'content-type': 'application/json', 'x-poll-token': POLL_TOKEN },
      payload: { accounts: [{ secrets: { username: USER, password: PASS } }] },
    });
    expect(answer.statusCode).toBe(500);
    expect(lines).toHaveLength(9);
    const all = lines.join('') + answer.body;
    for (const secret of [...SECRETS, LAN_CLIENT]) expect(all).not.toContain(secret);
    expect(requests()[0]).toMatchObject({
      module: 'handoff',
      route: '/api/v1/handoff/sessions/:code',
      status: 500,
      error: 'internal',
    });
  });
});

describe('describeError', () => {
  it('keeps the type, the code and where it happened, not the message', () => {
    const error = Object.assign(new TypeError(`bad ${PASS}\n    at ${USER}`), { code: 'E_BAD' });
    const facts = describeError(error);
    expect(facts).toMatchObject({ type: 'TypeError', code: 'E_BAD' });
    expect(facts.stack).toContain('log.test.ts');
    expect(JSON.stringify(facts)).not.toContain(PASS);
    expect(JSON.stringify(facts)).not.toContain(USER);
    expect(describeError(PASS)).toEqual({ type: 'string', message: '•••', stack: '' });
  });
});
