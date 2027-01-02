// The actors' chunk over stand-ins (UI-23; ./people-parts.ts): the service is core's (its specs are in
// core/app/people); here, that it asks this home server, by the one way there is, and only when a page
// asks. Invented people and placeholders only.
import { accountIdFromBytes, parsePersonId, type PersonId } from '@salon/core/domain';
import { writable, type Clock, type HttpRequest } from '@salon/core/ports';
import { expect, it, vi } from 'vitest';
import { createPeoplePart, type PeopleHome, type PeoplePartDeps } from './people-parts.ts';

const A = accountIdFromBytes(new Array<number>(16).fill(1));
const PERSON = parsePersonId('fedcba9876543210fedcba9876543210') as PersonId;
const CAST = { people: [{ person: PERSON, name: 'Théo Marchelin', hasPhoto: true }] };
/** Everything is due at once. */
const clock: Clock = {
  now: () => 0,
  monotonic: () => 0,
  after(_ms, due) {
    const timer = setTimeout(due, 0);
    return () => {
      clearTimeout(timer);
    };
  },
};
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

it('asks the home server when a page does, by its one address, and keeps a title’s people for the next', async () => {
  const send = vi.fn((request: HttpRequest) =>
    Promise.resolve({
      status: 200,
      text: () =>
        Promise.resolve(JSON.stringify(request.url.endsWith('/cast') ? CAST : { error: 'x' })),
    }),
  );
  const people = createPeoplePart(
    {
      ...{ clock, log, maxCategoryBytes: 1 },
      accounts: writable([]),
      view: { together: writable(false), takingPart: writable([]) },
    } as unknown as PeoplePartDeps,
    { languages: { onChanged: () => () => undefined }, turns: {} } as unknown as Parameters<
      typeof createPeoplePart
    >[1],
    {
      indexes: { refOf: () => ({ indexId: 'INDEX', builtAt: 1 }), plan: writable([]) },
      capabilities: writable({ features: { people: true } }),
      companion: { http: { send }, baseUrl: '/api/v1' },
    } as unknown as PeopleHome,
  );
  expect(send).not.toHaveBeenCalled();
  const copies = [{ accountId: A, itemKey: 'KEY', item: { id: '7' } }] as unknown as Parameters<
    typeof people.castOf
  >[1];
  const visit = people.castOf('movie', copies);
  await vi.waitFor(() => {
    expect(visit.state.get()).toEqual({ s: 'ready', people: CAST.people });
  });
  expect(send.mock.calls.map(([{ url }]) => url)).toEqual(['/api/v1/index/INDEX/cast']);
  expect(people.actor(PERSON).state.get().who).toEqual({ name: 'Théo Marchelin', hasPhoto: true });
  expect(people.castOf('movie', copies).state.get().s).toBe('ready');
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.stringify(Object.values(log).map((one) => one.mock.calls))).not.toMatch(/Théo|INDEX/);
  people.dispose();
});
