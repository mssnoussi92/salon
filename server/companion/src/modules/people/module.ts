// `GET /api/v1/people/<person>` (UI-23; US-75; ADR-0024 §9.2): who somebody is, by the ID that a title's
// cast gave (`POST /api/v1/index/<indexId>/cast`, search-index/module.ts). What they play in here is a
// question to each index (`where.person`).
import { parsePersonId } from '@salon/core/domain';
import type { Person } from '@salon/core/ports';
import type { FastifyReply } from 'fastify';
import { ApiError } from '../../errors.ts';
import type { CompanionModule } from '../module.ts';
import type { Silence } from './people.ts';

interface OfPerson {
  readonly Params: { readonly person: string };
}

/** 503, and never an empty answer: the film database is about everybody, not about this one. */
export function silence(reply: FastifyReply, { retryAfterMs }: Silence): ApiError {
  if (retryAfterMs !== undefined) reply.header('retry-after', Math.ceil(retryAfterMs / 1_000));
  return new ApiError(503, 'film-database');
}

export const people: CompanionModule = {
  name: 'people',
  features: ['people'],
  routes(app, { people: known, counts }) {
    counts.set('peopleKb', () => Math.round(known.bytes() / 1024));
    app.addHook('preClose', (done) => {
      known.close();
      done();
    });

    app.get<OfPerson>('/:person', async ({ params }, reply): Promise<Person> => {
      const person = parsePersonId(params.person);
      const somebody = person === null ? undefined : await known.personOf(person);
      if (somebody === undefined) throw new ApiError(404, 'not-found');
      if (somebody.ok) {
        const { name, photo } = somebody.value;
        return { name, hasPhoto: photo !== undefined };
      }
      const { error } = somebody;
      throw error.code === 'silent' ? silence(reply, error) : new ApiError(404, 'not-found');
    });
  },
};
