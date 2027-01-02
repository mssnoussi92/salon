// Who plays in a title, and what stays in the app's memory of it (US-75, UI-23's B7; 05 §4.9.1), over
// ./people.test-support.ts. Every title and every person is invented.
import { afterEach, describe, expect, it } from 'vitest';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { librarySnapshotOf } from '../library/snapshot.ts';
import { personOf } from '../salon/indexes.test-support.ts';
import type { Db } from '../../ports/index.ts';
import { closeTitles, passing, type Panel } from '../salon/titles.test-support.ts';
import {
  closePeople,
  filmsIn,
  filmWith,
  MARCHELIN,
  PEOPLE,
  rowsOf,
  SAMIR,
  setupPeople,
  WITH_PEOPLE,
} from './people.test-support.ts';
import type { CastVisit } from './types.ts';

afterEach(() => {
  closePeople();
  closeTitles();
});

const ONE: Panel = {
  'FR | Films': [
    { id: '1', name: 'Lantern (2019)', cast: [[MARCHELIN, 'Le capitaine Brenn'], [SAMIR]] },
    { id: '2', name: 'Kettle (2025)' },
    { id: '3', name: 'Harbour (2026)', cast: [[MARCHELIN]] },
  ],
};
const CAST = [
  { person: personOf(MARCHELIN), ...PEOPLE[MARCHELIN], role: 'Le capitaine Brenn' },
  { person: personOf(SAMIR), ...PEOPLE[SAMIR] },
];
const namesOf = (visit: CastVisit): string[] => {
  const state = visit.state.get();
  return state.s === 'ready' ? state.people.map(({ name }) => name) : [state.s];
};

describe('who plays in a title', () => {
  it('is asked once its page has stood for half a second', async () => {
    const s = await setupPeople({ 1: ONE });
    const passed = await s.film(1, '1', 400);
    expect(passed.state.get()).toEqual({ s: 'waiting' });
    passed.close();
    await passing(s.t, 1_000);
    expect(s.asked).toEqual([]);
    const stayed = await s.film(1, '1', 600);
    expect(stayed.state.get()).toEqual({ s: 'ready', people: CAST });
    expect(s.asked).toEqual(['cast 1 1']);
  });

  it('is asked of the first copy whose account can tell', async () => {
    const s = await setupPeople({ 1: ONE, 2: ONE, 3: ONE }, { indexed: [2, 3], sorted: [1, 3] });
    const visit = s.service.castOf('movie', s.copies('movie', [1, '1'], [2, '1'], [3, '1']));
    await passing(s.t, 1_000);
    expect(namesOf(visit)).toEqual(['Théo Marchelin', 'سمير الورداني']);
    expect(s.asked).toEqual(['cast 2 1', 'cast 3 1']);
  });

  it('nobody: the film database has none for it, and the next account isn’t asked', async () => {
    const s = await setupPeople({ 1: ONE, 2: ONE });
    const visit = s.service.castOf('movie', s.copies('movie', [1, '2'], [2, '2']));
    await passing(s.t, 1_000);
    expect(visit.state.get()).toEqual({ s: 'none' });
    expect(s.asked).toEqual(['cast 1 2']);
  });

  it.each([
    ['an index that the film database hasn’t been through', 'unsorted', { sorted: [] }],
    ['no index', 'no-index', { indexed: [] }],
  ] as const)('nobody can tell, which is no "none": %s', async (_, why, options) => {
    const s = await setupPeople({ 1: ONE }, options);
    const visit = await s.film(1, '1');
    expect(visit.state.get()).toEqual({ s: 'untold', why });
    // The next opening asks again.
    visit.close();
    s.have.add(1);
    s.sorted.push(1);
    expect(namesOf(await s.film(1, '1'))).toHaveLength(2);
  });

  it.each([
    ['an index that the home server has no more', 404, 'no-index', 2],
    ['the home server is silent', 502, 'home-server-silent', 1],
  ] as const)('nobody can tell: %s', async (_, status, why, asks) => {
    const s = await setupPeople({ 1: ONE, 2: ONE });
    s.answer.status = () => status;
    const visit = s.service.castOf('movie', s.copies('movie', [1, '1'], [2, '1']));
    await passing(s.t, 1_000);
    expect(visit.state.get()).toEqual({ s: 'untold', why });
    expect(s.asked).toHaveLength(asks);
  });

  it('nobody can tell: the film database is silent, and no other account is asked', async () => {
    const s = await setupPeople({ 1: ONE, 2: ONE });
    s.answer.isDatabaseSilent = true;
    const visit = s.service.castOf('movie', s.copies('movie', [1, '1'], [2, '1']));
    await passing(s.t, 1_000);
    expect(visit.state.get()).toEqual({ s: 'untold', why: 'film-database-silent' });
    expect(s.asked).toEqual(['cast 1 1']);
  });

  it('a home server without actors isn’t asked; one that nobody has heard is asked what it has', async () => {
    const older = { ...WITH_PEOPLE, features: { ...WITH_PEOPLE.features, people: false } };
    const s = await setupPeople({ 1: ONE }, { capabilities: older });
    expect((await s.film(1, '1')).state.get()).toEqual({ s: 'untold', why: 'off' });
    expect(s.asked).toEqual([]);
    s.said.set(null);
    s.home.says = null;
    expect((await s.film(1, '1')).state.get()).toEqual({ s: 'untold', why: 'home-server-silent' });
    s.home.says = WITH_PEOPLE;
    expect(namesOf(await s.film(1, '1'))).toHaveLength(2);
    expect(s.home.asks).toBe(2);
  });
});

describe('B7: what stays in memory', () => {
  it('Back from an actor, and from a film of theirs: the people are there at once, and so are their films', async () => {
    const s = await setupPeople({ 1: ONE });
    const film = await s.film(1, '1');
    film.close();
    const actor = await s.actor(MARCHELIN);
    expect(filmsIn(actor)).toEqual(['Harbour (2026)', 'Lantern (2019)']);
    actor.close();
    (await s.film(1, '3')).close();
    s.asked.length = 0;
    s.askedTitles();

    // Every page was thrown away. Nothing has passed since each opening.
    const back = s.service.actor(personOf(MARCHELIN));
    expect(back.state.get().who).toEqual(PEOPLE[MARCHELIN]);
    expect(filmsIn(back)).toEqual(['Harbour (2026)', 'Lantern (2019)']);
    expect(rowsOf(back).movie.number).toBe(2);
    back.close();
    const again = s.service.castOf('movie', s.copies('movie', [1, '1']));
    expect(again.state.get()).toEqual({ s: 'ready', people: CAST });
    await passing(s.t, 2_000);
    expect([s.asked, s.askedTitles()]).toEqual([[], []]);
  });

  it('an actor whose films were still on their way goes on', async () => {
    const s = await setupPeople({ 1: ONE });
    s.answer.ms = () => 300;
    (await s.actor(MARCHELIN, 400)).close();
    await passing(s.t, 2_000);
    const back = await s.actor(MARCHELIN);
    expect(rowsOf(back).movie.number).toBe(2);
  });

  it('an actor opened from a row has the name of the row, and nobody is asked who it is', async () => {
    const s = await setupPeople({ 1: ONE });
    (await s.film(1, '1')).close();
    const visit = s.service.actor(personOf(SAMIR));
    expect(visit.state.get().who).toEqual(PEOPLE[SAMIR]);
    await passing(s.t, 1_000);
    expect(s.asked).toEqual(['cast 1 1']);
  });

  it('the 30 titles and actors seen last, and no others', async () => {
    const count = 31;
    const films = Array.from({ length: count }, (_, at) => filmWith(MARCHELIN, at + 1, 2_026 - at));
    const s = await setupPeople({ 1: { 'FR | Films': films } });
    for (let id = 1; id < count; id += 1) (await s.film(1, String(id))).close();
    // The first is seen again, so the second is the oldest.
    (await s.film(1, '1')).close();
    (await s.actor(MARCHELIN)).close();
    s.asked.length = 0;
    (await s.film(1, '1')).close();
    expect(s.asked).toEqual([]);
    (await s.film(1, '2')).close();
    expect(s.asked).toEqual(['cast 1 2']);
  });

  it('the cards of the actors in memory stay under the device’s bound: the oldest goes first', async () => {
    const films = [1, 2, 3].flatMap((who) => [
      filmWith(who, who * 10, 2020),
      filmWith(who, who * 10 + 1, 2021),
    ]);
    const s = await setupPeople({ 1: { 'FR | Films': films } }, { limits: { maxCopies: 8 } });
    for (const who of [1, 2, 3]) (await s.actor(who)).close();
    s.askedTitles();
    // Each has two films and, in this panel, the same two as series.
    for (const who of [3, 2]) (await s.actor(who)).close();
    expect(s.askedTitles()).toEqual([]);
    (await s.actor(1)).close();
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0']);
  });

  it('a page that is open goes on, whatever else is opened; left, it goes with the next one', async () => {
    const films = Array.from({ length: 60 }, (_, at) => filmWith(MARCHELIN, at + 1, 2_026 - at));
    const s = await setupPeople(
      { 1: { 'FR | Films': films } },
      { limits: { kept: 1, maxCopies: 1 } },
    );
    const open = await s.actor(MARCHELIN);
    await s.film(1, '1');
    await s.actor(SAMIR);
    expect(rowsOf(open).movie.cards).toHaveLength(40);
    open.need('movie', 60);
    await passing(s.t, 500);
    expect(rowsOf(open).movie).toMatchObject({ number: 60 });
    open.close();
    await s.film(1, '3');
    s.askedTitles();
    (await s.actor(MARCHELIN)).close();
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0']);
  });

  it('nothing in the stores of the device, in an export, in a favourite or in a log', async () => {
    const s = await setupPeople({ 1: ONE });
    (await s.film(1, '1')).close();
    const actor = await s.actor(MARCHELIN);
    const [card] = rowsOf(actor).movie.cards;
    // A film of theirs is starred: what the library keeps is the title's alone.
    if (card === undefined) throw new Error('no film');
    const [{ libraryKey, item }] = card.sources;
    await s.t.app.toggleFavourite(librarySnapshotOf(libraryKey, item));
    s.answer.isDatabaseSilent = true;
    (await s.film(1, '3')).close();
    (await s.actor(SAMIR)).close();
    await passing(s.t, 2_000);

    const stored = await dumpOf(s.t.library.db);
    expect(stored).toContain('Harbour');
    const logs = JSON.stringify([s.t.log.lines, s.t.library.log.lines]);
    for (const text of [stored, logs]) {
      for (const secret of [
        ...['Théo', 'Marchelin', 'سمير', 'الورداني', 'Brenn'],
        ...[personOf(MARCHELIN), personOf(SAMIR)],
      ]) {
        expect(text).not.toContain(secret);
      }
    }
    expect(logs).not.toContain('Lantern');
  });
});

/** Everything that `salon-library` holds, in every store. An export is made from it alone (US-41). */
async function dumpOf(db: Pick<Db, 'query'>): Promise<string> {
  const all = await Promise.all(Object.values(LIBRARY_STORES).map((store) => db.query(store)));
  return JSON.stringify(all);
}
