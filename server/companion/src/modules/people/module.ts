// `GET /api/v1/people/<person>` and its `/photo` (UI-23; US-75; ADR-0024 §9.2): who somebody is, by the ID
// that a title's cast gave (`POST /api/v1/index/<indexId>/cast`, search-index/module.ts). What they play
// in here is a question to each index (`where.person`).
import { parsePersonId, type PersonId, type Result } from '@salon/core/domain';
import type { Person, PersonPhoto, PhotoSize } from '@salon/core/ports';
import { PhotoQuerySchema } from '@salon/core/schemas';
import type { FastifyReply } from 'fastify';
import { ApiError } from '../../errors.ts';
import type { CompanionModule } from '../module.ts';
import type { Nobody, Silence } from './people.ts';

interface OfPerson {
  readonly Params: { readonly person: string };
}

interface OfPhoto extends OfPerson {
  readonly Querystring: { readonly size: PhotoSize };
}

/** From one device: thirty pages a minute, each with its twenty photos. */
export const PHOTOS_PER_MINUTE = 600;

/** 503, and never an empty answer: the film database is about everybody, not about this one. */
export function silence(reply: FastifyReply, { retryAfterMs }: Silence): ApiError {
  if (retryAfterMs !== undefined) reply.header('retry-after', Math.ceil(retryAfterMs / 1_000));
  return new ApiError(503, 'film-database');
}

/** 404 for nobody of that ID, and for what isn't there of them. */
async function answerAbout<T>(
  { person: given }: OfPerson['Params'],
  reply: FastifyReply,
  ask: (person: PersonId) => Promise<Result<T, Silence | Nobody>>,
): Promise<T> {
  const person = parsePersonId(given);
  if (person === null) throw new ApiError(404, 'not-found');
  const answer = await ask(person);
  if (answer.ok) return answer.value;
  const { error } = answer;
  throw error.code === 'silent' ? silence(reply, error) : new ApiError(404, 'not-found');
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
      const { name, photo } = await answerAbout(params, reply, (one) => known.personOf(one));
      return { name, hasPhoto: photo !== undefined };
    });

    // `no-store`, as every answer: no browser keeps a photo.
    app.get<OfPhoto>(
      '/:person/photo',
      {
        config: { rateLimit: { max: PHOTOS_PER_MINUTE, timeWindow: 60_000 } },
        schema: { querystring: PhotoQuerySchema },
      },
      async ({ params, query: { size } }, reply): Promise<PersonPhoto> => {
        const photo = await answerAbout(params, reply, (one) => known.photoOf(one, size));
        return { type: 'image/jpeg', data: photo.toString('base64') };
      },
    );
  },
};
